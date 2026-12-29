// Finding jobs: the words a scan looks for, the companies and job sites a person
// follows (their portals.yml), a scan over that list, and reading a job description
// file. All of it runs career-ops' own code; this file only connects the pieces.
//
// portals.yml is edited as text, so its comments and commented-out examples stay.
// Every edit is checked by reading the file back: if anything other than the one
// intended change would happen, nothing is written.
import fs from "node:fs";
import path from "node:path";
import { spawn } from "node:child_process";
import { createRequire } from "node:module";
import { isDeepStrictEqual } from "node:util";
import { fileURLToPath, pathToFileURL } from "node:url";

const codeRoot = () => process.env.CAREER_OPS_CODE_ROOT;
const dataRoot = () => process.env.CAREER_OPS_ROOT;
const here = path.dirname(fileURLToPath(import.meta.url));
const load = (rel) => import(pathToFileURL(path.join(codeRoot(), rel)).href);
const yaml = () => createRequire(path.join(codeRoot(), "package.json"))("js-yaml");

export async function act(a, emit, signal) {
  switch (a.action) {
    case "find-search": return search();
    case "find-list": return list(!!a.check);
    case "find-directory": return directory(a);
    case "find-map": return setMap(a.on);
    case "find-lookup": return lookup(a);
    case "find-add": return addCompany(a);
    case "find-toggle": return toggle(a);
    case "find-remove": return remove(a);
    case "find-board": return board(a);
    case "find-scan":
      if (scanning) throw new Error("A company scan is already running for this profile, maybe from another device. Its new jobs will appear in your inbox.");
      scanning = true;
      try { return await scan(a, emit, signal); } finally { scanning = false; }
    case "find-read-jd": return readJd(a);
    // What postings say about who can apply (requirements.mjs).
    case "find-requirements": return (await import("./requirements.mjs")).inboxRequirements();
    case "find-report-requirements": return (await import("./requirements.mjs")).reportRequirements(a);
    case "find-read-postings": return (await import("./requirements.mjs")).readPostings(a, emit, signal);
    default: throw new Error("unknown find action");
  }
}

/* ── What a scan looks for ─────────────────────────────────────────────── */

// The same first-search defaults the career-ops web UI uses: portals.yml's title and
// location filters, or the target roles in config/profile.yml when portals has none.
async function search() {
  const { seedExploreFilters } = await load("web/src/lib/core/portals.ts");
  return seedExploreFilters();
}

/* ── portals.yml as text ───────────────────────────────────────────────── */

const LISTS = ["tracked_companies", "job_boards"];
const TOP_KEY = /^[A-Za-z_][\w-]*\s*:/;

async function portalsFile() {
  const { portalsConfigPath } = await load("web/src/lib/portals-config.mjs");
  return portalsConfigPath(dataRoot());
}

async function readPortals() {
  const file = await portalsFile();
  if (!fs.existsSync(file)) return { file, text: "", doc: {}, missing: true };
  const text = fs.readFileSync(file, "utf8");
  let doc;
  try { doc = yaml().load(text) ?? {}; } catch (e) {
    throw new Error(`Your company list (portals.yml) has a mistake in it, so Job Desk can't change it: ${String(e?.message ?? e).split("\n")[0]}`);
  }
  if (typeof doc !== "object" || Array.isArray(doc)) throw new Error("Your company list (portals.yml) isn't in the expected shape.");
  return { file, text, doc };
}

// Where a list sits in the file and where each of its items starts.
function locate(lines, key) {
  const start = lines.findIndex((l) => new RegExp(`^${key}\\s*:`).test(l));
  if (start < 0) return null;
  let end = lines.length;
  for (let i = start + 1; i < lines.length; i++) if (TOP_KEY.test(lines[i])) { end = i; break; }
  let indent = null;
  const starts = [];
  for (let i = start + 1; i < end; i++) {
    const m = /^(\s*)-(\s|$)/.exec(lines[i]);
    if (!m) continue;
    if (indent == null) indent = m[1].length;
    if (m[1].length === indent) starts.push(i);
  }
  return { start, end, indent: indent ?? 2, starts };
}

// The lines of item i, without the blank lines and group comments that follow it.
function itemSpan(lines, loc, i) {
  const s = loc.starts[i];
  let e = i + 1 < loc.starts.length ? loc.starts[i + 1] : loc.end;
  while (e > s + 1) {
    const l = lines[e - 1];
    const m = /^(\s*)(#|$)/.exec(l);
    if (m && (l.trim() === "" || m[1].length <= loc.indent)) e--;
    else break;
  }
  return [s, e];
}

const clone = (v) => JSON.parse(JSON.stringify(v ?? null));

// Writes the new text only when it reads back as exactly the expected document.
let backedUp = false;
async function commit(file, text, expected) {
  let after;
  try { after = yaml().load(text) ?? {}; } catch { after = null; }
  if (!after || !isDeepStrictEqual(clone(after), clone(expected))) {
    throw new Error("Job Desk couldn't make that change safely, so your company list was left as it was. You can edit portals.yml by hand.");
  }
  const { atomicWrite, atomicWriteWithBackup } = await load("web/src/lib/core/safe-write.ts");
  // One backup per engine start is enough; switching companies on and off shouldn't fill the folder.
  if (backedUp) atomicWrite(file, text); else { atomicWriteWithBackup(file, text); backedUp = true; }
}

function splitText(text) {
  const eol = text.includes("\r\n") ? "\r\n" : "\n";
  return { lines: text.split(/\r?\n/), eol };
}

// Finds the item the screen means, and refuses if the file changed since it was listed.
function pick(doc, lines, key, index, name) {
  const arr = Array.isArray(doc[key]) ? doc[key] : [];
  const loc = locate(lines, key);
  if (!loc || loc.starts.length !== arr.length) throw new Error("Job Desk couldn't read your company list safely. You can edit portals.yml by hand.");
  const item = arr[index];
  if (!item || String(item.name ?? "") !== String(name ?? "")) throw new Error("Your company list changed. Close this and open it again.");
  return { arr, loc, item };
}

const entryOf = (c, i) => ({
  index: i, name: String(c?.name ?? ""), url: String(c?.careers_url ?? c?.api ?? ""),
  provider: c?.provider ? String(c.provider) : "", on: c?.enabled !== false,
});

// The India job sites Job Desk can switch on, and the career-ops scanner each one uses.
const BOARDS = {
  internshala: { name: "Internshala", provider: "internshala", lines: [] },
  instahyre: { name: "Instahyre", provider: "instahyre", lines: [] },
  wellfound: { name: "Wellfound (India)", provider: "wellfound", lines: ["wellfound:", "  locations:", "    - india"] },
};
const boardIndex = (arr, id) => arr.findIndex((b) => b && String(b.provider ?? "").toLowerCase() === BOARDS[id].provider);

// Can a scan read this entry? The same rule as scan.mjs. undefined: not known, so nothing is said.
const canScan = new Map();
function scannable(c) {
  if (!registry || !c || typeof c !== "object") return undefined;
  const key = JSON.stringify(c);
  if (!canScan.has(key)) {
    try {
      const hit = registry.resolveProvider(c, providers);
      canScan.set(key, !!hit && "provider" in hit);
    } catch { return undefined; }
  }
  return canScan.get(key);
}

// Reading the scanners' code takes seconds the first time, so only `check` waits for it.
// Once it has been read, every list says which entries can be scanned.
async function list(check = false) {
  const { file, doc, missing } = await readPortals();
  if (check) await loadScanners().catch(() => {});
  const listed = (c, i) => ({ ...entryOf(c, i), scannable: scannable(c) });
  const companies = (Array.isArray(doc.tracked_companies) ? doc.tracked_companies : []).map(listed);
  const boardsArr = Array.isArray(doc.job_boards) ? doc.job_boards : [];
  const boards = boardsArr.map(listed);
  const india = Object.fromEntries(Object.keys(BOARDS).map((id) => {
    const i = boardIndex(boardsArr, id);
    return [id, { name: BOARDS[id].name, present: i >= 0, on: i >= 0 && boardsArr[i].enabled !== false }];
  }));
  const map = await load("lib/career-ops-index.mjs");
  const { setting } = map.resolveIndexSetting(doc);
  const stored = map.readIndexState(dataRoot()).consent;
  const mapOn = map.decideIndexUse({ setting, stored, interactive: false }).use;
  return { file, missing: !!missing, companies, boards, india, mapOn };
}

let scanning = false;
async function setMap(on) {
  if (typeof on !== "boolean") throw new Error("Choose whether to search the hiring map.");
  const { file, text, doc, missing } = await readPortals();
  if (missing) throw new Error("Save your search words first.");
  const map = await load("lib/career-ops-index.mjs");
  if (map.resolveIndexSetting(doc).setting === "ask") {
    map.writeIndexState(dataRoot(), { consent: on ? "yes" : "no", consentAt: new Date().toISOString() });
  } else {
    const value = on ? "on" : "off";
    const updated = text.replace(/^index[ \t]*:[ \t]*[^#\r\n]*/m, `index: ${value} `);
    await commit(file, updated, { ...doc, index: value });
  }
  return list();
}

// Never offered: the platforms career-ops' own pick rule leaves out (EXCLUDED_ATS in
// employers-pick.mjs; Rippling's terms don't allow automated access). A copy, because that
// file loads the whole scanner. scripts/test-directory.mjs checks that the two agree.
export const LEFT_OUT = ["rippling", "icims", "ukg", "ultipro", "bamboohr"];

// The finished list, kept beside the app's other caches. Reading hundreds of files takes many
// seconds on a busy computer, and the engine leaves after a few idle minutes. The key changes
// with the engine's version and with the folders; a kept list that can't be used is made again.
const LIST_FORMAT = 1;
const keptList = () => (process.env.NODE_COMPILE_CACHE ? path.join(path.dirname(process.env.NODE_COMPILE_CACHE), "employers.json") : null);
function directoryKey(root, platforms) {
  let engine = "";
  try { engine = fs.readFileSync(path.join(codeRoot(), "ENGINE.json"), "utf8"); } catch { /* run from source */ }
  return JSON.stringify([LIST_FORMAT, codeRoot(), engine, LEFT_OUT, platforms.map(({ name, files }) => [name, files.length, Math.round(fs.statSync(path.join(root, name)).mtimeMs)])]);
}
async function readKept(key) {
  try { const j = JSON.parse(await fs.promises.readFile(keptList(), "utf8")); return j.key === key && Array.isArray(j.entries) && j.entries.length ? j.entries : null; } catch { return null; }
}
async function keepList(key, entries) {
  const file = keptList();
  if (!file) return;
  // Another person's engine may be writing it too: each writes its own file and puts it in place.
  const mine = `${file}.${process.pid}`;
  try { await fs.promises.mkdir(path.dirname(file), { recursive: true }); await fs.promises.writeFile(mine, JSON.stringify({ key, entries })); await fs.promises.rename(mine, file); }
  catch { await fs.promises.rm(mine, { force: true }).catch(() => {}); }
}
// Some employers have several boards, so employers are counted by name.
const withCounts = (entries) => ({ entries, employers: new Set(entries.map((e) => e.name.toLowerCase())).size, picks: readPicks(entries) });

let catalog;
async function readDirectory() {
  // Some platforms run on the employer's own address, so a scan has to be told which one it is.
  const { OWN_DOMAIN_ATS, buildBoardUrl } = await load("lib/ats-board-url.mjs");
  const root = path.join(codeRoot(), "employers", "boards");
  // The upstream directory doesn't ship Eightfold boards yet.
  const entries = ["NetApp", "Bayer"].map(name => ({
    name, url: `https://${name.toLowerCase()}.eightfold.ai/careers`, ats: "eightfold", jobs: null,
  }));
  const seen = new Set(entries.map((e) => e.url));
  const files = [], platforms = [];
  for (const platform of await fs.promises.readdir(root, { withFileTypes: true })) {
    if (!platform.isDirectory() || LEFT_OUT.includes(platform.name)) continue;
    const folder = path.join(root, platform.name);
    const own = (await fs.promises.readdir(folder)).filter((f) => f.endsWith(".ndjson"));
    platforms.push({ name: platform.name, files: own });
    files.push(...own.map((f) => path.join(folder, f)));
  }
  const key = directoryKey(root, platforms), before = keptList() && await readKept(key);
  if (before) return withCounts(before);
  // Hundreds of small files: one after another takes long while the disk is busy.
  let next = 0;
  const some = async () => {
    while (next < files.length) {
      const lines = await fs.promises.readFile(files[next++], "utf8");
      for (const line of lines.split(/\r?\n/)) {
        if (!line.trim()) continue;
        let row;
        try { row = JSON.parse(line); } catch { continue; } // one bad line must not cost the whole list
        const { name, careers_url: url, ats } = row ?? {};
        if (!name || typeof name !== "string" || typeof url !== "string" || !url.startsWith("https://")) continue;
        if (row.retired || LEFT_OUT.includes(ats) || seen.has(url)) continue;
        const own = OWN_DOMAIN_ATS.includes(ats);
        if (own && buildBoardUrl(row) !== url) continue;
        seen.add(url);
        entries.push({ name, url, ats, jobs: null, ...(own ? { provider: ats } : {}) });
      }
    }
  };
  await Promise.all(Array.from({ length: 16 }, some));
  // One collator: comparing with localeCompare builds the rules again for each pair.
  const { compare } = new Intl.Collator();
  entries.sort((a, b) => compare(a.name, b.name) || compare(a.url, b.url));
  await keepList(key, entries);
  return withCounts(entries);
}

// "Good places to start" (employer-picks.json). One the directory no longer has is left out.
function readPicks(entries) {
  try {
    const { picks } = JSON.parse(fs.readFileSync(path.join(here, "employer-picks.json"), "utf8"));
    const byUrl = new Map(entries.map((e) => [e.url, e]));
    const groups = new Map();
    for (const p of picks) {
      const hit = byUrl.get(p.url);
      if (hit) groups.set(p.group, [...(groups.get(p.group) ?? []), hit]);
    }
    return [...groups].map(([group, hits]) => ({ group, hits }));
  } catch { return []; }
}

const readCatalog = () => catalog ??= readDirectory().catch((error) => { catalog = null; throw error; });

async function directory(a) {
  const { employers, picks } = await readCatalog();
  const start = !String(a.query || "").trim() && !a.offset;
  return { ...(await matching(a)), employers, picks: start ? picks : [] };
}

async function matching({ query, companies = [], offset = 0 }) {
  const { entries } = await readCatalog();
  const term = String(query || "").trim().toLowerCase();
  const preferred = new Set(companies.map((name) => name.toLowerCase()));
  const rank = (entry) => {
    const name = entry.name.toLowerCase();
    if (term) return name === term ? 0 : name.startsWith(term) ? 1 : 2;
    if (preferred.has(name)) return 0;
    return /^(netapp|stripe|airbnb|adobe|nvidia|salesforce|uber|atlassian|paypal|databricks|cloudflare|figma|netflix|spotify|canva|reddit|coinbase)$/i.test(name) ? 1 : 3;
  };
  const groups = [[], [], [], []];
  const featured = new Set();
  for (const entry of entries) {
    const name = entry.name.toLowerCase();
    if (term && !name.includes(term) && entry.ats !== term) continue;
    const group = rank(entry);
    // Show one board per suggested company before its alternate locations.
    groups[!term && group < 2 && featured.has(name) ? 2 : group].push(entry);
    if (!term && group < 2) featured.add(name);
  }
  const matches = groups.flat();
  if (!term && groups[2].length) {
    // Keep the first page varied even when a company has many regional boards.
    const unique = new Set();
    const first = [], rest = [];
    for (const entry of matches) {
      const name = entry.name.toLowerCase();
      if (first.length < 30 && !unique.has(name)) {
        first.push(entry);
        unique.add(name);
      } else rest.push(entry);
    }
    return { total: matches.length, hits: first.concat(rest).slice(offset, offset + 30) };
  }
  return { total: matches.length, hits: matches.slice(offset, offset + 30) };
}

async function eightfoldLookup(name, slug) {
  if (!/^[a-z0-9-]+$/.test(slug)) return null;
  const url = `https://${slug}.eightfold.ai/careers`;
  const provider = await load("providers/eightfold.mjs");
  const tenant = provider.resolveTenant({ name, careers_url: url });
  const signal = AbortSignal.timeout(7000);
  const request = (endpoint) => fetch(endpoint, { signal, redirect: "error" });
  let response = await request(provider.buildApiUrl(tenant, 0, 10));
  const migrated = response.status === 403;
  if (migrated) response = await request(provider.buildPcsxUrl(tenant, 0));
  if (!response.ok) return null;
  const body = await response.json();
  const result = migrated ? provider.normalizePcsxPage(body) : body;
  if (!Array.isArray(result?.positions)) return null;
  return { name, url, ats: "Eightfold", jobs: result.count ?? null };
}

function itemLines(indent, fields, extra = []) {
  const pad = " ".repeat(indent), kpad = " ".repeat(indent + 2);
  const out = [];
  Object.entries(fields).forEach(([k, v], i) => out.push(`${i ? kpad : pad + "- "}${k}: ${typeof v === "string" ? JSON.stringify(v) : v}`));
  for (const l of extra) out.push(kpad + l);
  return out;
}

// Adds an item at the end of a list (after its last item, before any trailing comments).
async function append(key, fields, extra, parsedExtra) {
  const { file, text, doc, missing } = await readPortals();
  if (missing) throw new Error("This person has no company list yet (portals.yml). Finish setting up first.");
  const { lines, eol } = splitText(text);
  const arr = Array.isArray(doc[key]) ? doc[key] : [];
  let loc = locate(lines, key);
  if (loc && loc.starts.length !== arr.length) throw new Error("Job Desk couldn't read your company list safely. You can edit portals.yml by hand.");
  if (!loc) {
    if (lines.length && lines[lines.length - 1] === "") lines.pop();
    lines.push("", `${key}:`, "");
    loc = locate(lines, key);
  } else if (!/^\S+\s*:\s*(#.*)?$/.test(lines[loc.start])) {
    // "tracked_companies: []" or similar: make it a block list.
    if (!/:\s*(\[\s*\]|~|null)?\s*(#.*)?$/.test(lines[loc.start])) throw new Error("Job Desk couldn't read your company list safely. You can edit portals.yml by hand.");
    lines[loc.start] = `${key}:`;
  }
  const at = loc.starts.length ? itemSpan(lines, loc, loc.starts.length - 1)[1] : loc.start + 1;
  lines.splice(at, 0, "", ...itemLines(loc.indent, fields, extra));
  const expected = clone(doc);
  expected[key] = [...arr, { ...fields, ...parsedExtra }].map(clone);
  // enabled must come out as a boolean, the way YAML reads "true".
  await commit(file, lines.join(eol), expected);
  return list();
}

async function setEnabled(key, index, name, on) {
  const { file, text, doc } = await readPortals();
  const { lines, eol } = splitText(text);
  const { loc } = pick(doc, lines, key, index, name);
  const [s, e] = itemSpan(lines, loc, index);
  const head = /^(\s*)-(\s+)/.exec(lines[s]);
  const kind = head ? head[1].length + 1 + head[2].length : loc.indent + 2;
  let done = false;
  for (let i = s; i < e; i++) {
    const m = /^(\s*)(?:-\s+)?enabled\s*:\s*([A-Za-z]+)/.exec(lines[i]);
    const ind = i === s && head ? kind : m?.[1].length;
    if (m && ind === kind) { lines[i] = lines[i].replace(/(enabled\s*:\s*)[A-Za-z]+/, `$1${on}`); done = true; break; }
  }
  if (!done) lines.splice(e, 0, `${" ".repeat(kind)}enabled: ${on}`);
  const expected = clone(doc);
  expected[key][index].enabled = on;
  await commit(file, lines.join(eol), expected);
  return list();
}

async function toggle(a) {
  if (!LISTS.includes(a.list)) throw new Error("unknown list");
  return setEnabled(a.list, Number(a.index), a.name, !!a.on);
}

async function remove(a) {
  if (!LISTS.includes(a.list)) throw new Error("unknown list");
  const { file, text, doc } = await readPortals();
  const { lines, eol } = splitText(text);
  const index = Number(a.index);
  const { loc } = pick(doc, lines, a.list, index, a.name);
  const [s, e] = itemSpan(lines, loc, index);
  // Take the blank line above with it, so removed entries leave no gaps behind.
  const from = s > 0 && lines[s - 1].trim() === "" && (index > 0 || s - 1 > loc.start) ? s - 1 : s;
  lines.splice(from, e - from);
  const expected = clone(doc);
  expected[a.list].splice(index, 1);
  if (!expected[a.list].length) lines[loc.start] = lines[loc.start].replace(":", ": []");
  await commit(file, lines.join(eol), expected);
  return list();
}

async function board(a) {
  const id = String(a.id);
  if (!BOARDS[id]) throw new Error("unknown job site");
  const { doc } = await readPortals();
  const arr = Array.isArray(doc.job_boards) ? doc.job_boards : [];
  const i = boardIndex(arr, id);
  if (i >= 0) return setEnabled("job_boards", i, arr[i].name, !!a.on);
  if (!a.on) return list();
  const b = BOARDS[id];
  const parsed = id === "wellfound" ? { wellfound: { locations: ["india"] } } : {};
  // enabled goes last, after any settings block, like the examples in portals.yml.
  return append("job_boards", { name: b.name, provider: b.provider }, [...b.lines, "enabled: true"], { ...parsed, enabled: true });
}

/* ── Adding a company ──────────────────────────────────────────────────── */

const BOARD_URL = {
  greenhouse: (s) => `https://job-boards.greenhouse.io/${s}`,
  ashby: (s) => `https://jobs.ashbyhq.com/${s}`,
  lever: (s) => `https://jobs.lever.co/${s}`,
};
const ATS_NAME = { greenhouse: "Greenhouse", ashby: "Ashby", lever: "Lever" };

let providers = null, registry = null;
async function loadScanners() {
  const reg = await load("providers/_registry.mjs");
  providers ??= await reg.loadProviders(path.join(codeRoot(), "providers"));
  registry = reg;
}
async function scannerFor(name, url, provider) {
  await loadScanners();
  const hit = registry.resolveProvider({ name, careers_url: url, ...(provider ? { provider } : {}) }, providers, { skipIds: ["local-parser"] });
  return hit && "provider" in hit ? hit.provider.id : null;
}

// A company name: try the job sites most companies use (Greenhouse, Lever, Ashby),
// the same way career-ops' verify-portals.mjs --add does. A link: check a scanner can read it.
async function lookup(a) {
  const q = String(a.query ?? "").trim();
  if (!q) throw new Error("Type a company name or paste its careers page link.");
  const { doc } = await readPortals();
  const match = Array.isArray(doc.tracked_companies) && doc.tracked_companies.find(
    (c) => String(c?.name ?? "").trim().toLowerCase() === q.toLowerCase());
  if (match?.careers_url) {
    return { kind: "name", name: match.name, hits: [{ name: match.name, url: match.careers_url, ats: match.provider || "Saved company", jobs: null }] };
  }
  if (/^https?:\/\//i.test(q)) {
    let u;
    try { u = new URL(q); } catch { throw new Error("That link doesn't look right. Copy it again from the address bar."); }
    if (u.protocol !== "https:") throw new Error("Use the https:// link of the careers page.");
    const name = String(a.name ?? "").trim() || guessName(u);
    const provider = await scannerFor(name, q);
    return { kind: "link", hits: provider ? [{ name, url: q, ats: provider, jobs: null }] : [], name };
  }
  const vp = await load("verify-portals.mjs");
  const slugs = vp.deriveSlugCandidates(q).slice(0, 6);
  if (!slugs.length) throw new Error("Write the company's name in English letters, or paste its careers page link.");
  const tries = slugs.flatMap((slug) => Object.keys(BOARD_URL).map((ats) => ({ slug, ats })));
  const eightfold = eightfoldLookup(q, slugs[0]).catch(() => null);
  const hits = [];
  const probe = (t) => vp.probeSlug(t.ats, t.slug).then(
    (r) => (r && r.status !== "missing" ? { name: q, url: BOARD_URL[t.ats](r.slug ?? t.slug), ats: ATS_NAME[t.ats], jobs: r.jobCount ?? 0 } : null),
    () => null);
  // A few at a time: the job sites slow down anyone who asks too fast. Some answer
  // slowly, so once one board with jobs is found, the rest get a moment, not the full wait.
  for (let i = 0; i < tries.length; i += 6) {
    const batch = tries.slice(i, i + 6).map(probe);
    await new Promise((resolve) => {
      let left = batch.length, timer = null;
      for (const p of batch) p.then((h) => {
        if (h) { hits.push(h); if (h.jobs > 0 && !timer) timer = setTimeout(resolve, 1500); }
        if (--left === 0) resolve();
      });
    });
    if (hits.some((h) => h.jobs > 0)) break;
  }
  const board = await eightfold;
  if (board) hits.unshift(board);
  return { kind: "name", name: q, hits: hits.sort((x, y) => (y.jobs ?? 0) - (x.jobs ?? 0)) };
}

function guessName(u) {
  const host = u.hostname.replace(/^(www|careers|jobs|job-boards|boards)\./, "");
  const seg = u.pathname.split("/").filter(Boolean)[0];
  const base = /greenhouse|lever|ashby|workday|smartrecruiters|workable|recruitee/.test(host) && seg ? seg : host.split(".")[0];
  return base.replace(/[-_]+/g, " ").replace(/\b\w/g, (c) => c.toUpperCase());
}

async function addCompany(a) {
  const name = String(a.name ?? "").trim().slice(0, 120);
  const url = String(a.url ?? "").trim();
  if (!name) throw new Error("Type the company's name.");
  if (!/^https:\/\/[^\s]+$/i.test(url)) throw new Error("Use the https:// link of the careers page.");
  const { doc } = await readPortals();
  const arr = Array.isArray(doc.tracked_companies) ? doc.tracked_companies : [];
  const norm = (s) => String(s ?? "").trim().toLowerCase().replace(/\/+$/, "");
  const same = arr.findIndex((c) => norm(c?.careers_url) === norm(url));
  if (same >= 0) {
    // Already in the list: just make sure it is switched on.
    if (arr[same].enabled === false) return { ...(await setEnabled("tracked_companies", same, arr[same].name, true)), already: true };
    return { ...(await list()), already: true };
  }
  let provider = "";
  if (!(await scannerFor(name, url))) {
    // Only a row of the directory may name its scanner, never a link someone typed.
    const row = a.provider ? (await readCatalog()).entries.find((e) => e.url === url && e.provider === a.provider) : null;
    if (!row || !(await scannerFor(name, url, row.provider))) throw new Error("Job Desk can't read jobs from that page by itself. Try the company's name instead, or a link to its jobs on Greenhouse, Lever, Ashby, Workday or a similar site.");
    provider = row.provider;
  }
  return append("tracked_companies", { name, careers_url: url, ...(provider ? { provider } : {}), enabled: true }, [], {});
}

/* ── Scanning the list ─────────────────────────────────────────────────── */

// career-ops' scan.mjs over portals.yml: free, no AI. New jobs go straight to the inbox
// (data/pipeline.md); jobs seen before are skipped by its scan history.
// The JSON receipt combines all filters. Only use a new history row matching this run.
function scanBreakdown(file, previousSize, receipt) {
  try {
    if (fs.statSync(file).size <= previousSize) return;
    const lines = fs.readFileSync(file, "utf8").trimEnd().split(/\r?\n/);
    const values = lines.at(-1).split("\t");
    const row = Object.fromEntries(lines[0].split("\t").map((key, i) => [key, Number(values[i])]));
    if (row.found !== receipt.found || row.new_added !== receipt.added) return;
    return { title: row.filtered_title || 0, location: row.filtered_location || 0,
      date: (row.filtered_posted_date || 0) + (row.filtered_posting_age || 0) };
  } catch { return; }
}

function scan(a, emit, signal) {
  const history = path.join(dataRoot(), "data", "scan-runs.tsv");
  const previousSize = fs.statSync(history, { throwIfNoEntry: false })?.size ?? 0;
  const since = Math.min(60, Math.max(1, Math.round(Number(a.since) || 7)));
  const args = [path.join(codeRoot(), "scan.mjs"), "--json", "--quiet"];
  if (a.since !== 0) args.push("--since", String(since));
  if (a.company) args.push("--company", String(a.company));
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, args, { cwd: codeRoot(), env: process.env, windowsHide: true, stdio: ["ignore", "pipe", "pipe"] });
    let out = "", err = "", buf = "", stopped = false;
    const stop = () => { stopped = true; child.kill(); };
    if (signal.aborted) stop(); else signal.addEventListener("abort", stop, { once: true });
    child.stdout.on("data", (d) => { out += d; });
    child.stderr.on("data", (d) => {
      err = (err + d).slice(-20_000);
      buf += d;
      let nl;
      while ((nl = buf.indexOf("\n")) !== -1) {
        const line = buf.slice(0, nl).trim(); buf = buf.slice(nl + 1);
        let m;
        if ((m = /^Scanning (\d+) companies(?:; (\d+) job boards)?/.exec(line))) emit({ kind: "start", total: Number(m[1]) + Number(m[2] ?? 0) });
        else if ((m = /scan: (\d+)\/(\d+) sources done/.exec(line))) emit({ kind: "progress", done: Number(m[1]), total: Number(m[2]) });
        else if ((m = /^\[[\w-]+\] ([^:]{1,80}):/.exec(line))) emit({ kind: "company", name: m[1] });
        else if (/^scan: retrying/.test(line)) emit({ kind: "step", label: "Trying a few sites again…" });
      }
    });
    child.on("error", (e) => reject(e));
    child.on("close", (code) => {
      if (stopped) return resolve({ stopped: true });
      let r = null;
      try { r = JSON.parse(out.trim().split("\n").pop() || ""); } catch { /* no receipt */ }
      if (!r) {
        const why = err.split("\n").map((l) => l.trim()).filter(Boolean).reverse().find((l) => /^(Error|Fatal)/.test(l));
        return reject(new Error(why ? why.replace(/^(Error|Fatal):\s*/, "") : `The scan stopped (code ${code}).`));
      }
      resolve({
        scanned: r.scanned ?? 0, found: r.found ?? 0, filtered: r.filtered ?? 0, duplicates: r.duplicates ?? 0,
        added: r.added ?? 0, addedUrls: r.added_urls ?? [], failed: (r.failed_boards ?? []).map((b) => b.company),
        skipped: r.skipped ?? 0, breakdown: scanBreakdown(history, previousSize, r),
        partial: (r.partial ?? []).map((b) => b.company), map: r.index,
      });
    });
  });
}

/* ── A job description file ────────────────────────────────────────────── */

// The text of a .pdf, .docx, .md or .txt job description, read by career-ops' own
// reader. Nothing is saved; the text goes back to the screen for the person to check.
async function readJd(a) {
  const name = String(a.name ?? "");
  const bytes = new Uint8Array(Buffer.from(String(a.base64 ?? ""), "base64"));
  const { extractJdFile } = await load("web/src/lib/jd-extract.mjs");
  return extractJdFile(bytes, name, { pdf: { script: path.join(here, "jd-pdf-text.mjs") } });
}
