// My profile: job preferences, adding a project or internship, and importing a resume file.
//
// Everything goes through career-ops' own code, run inside this person's engine:
//   prefs        reads config/profile.yml and portals.yml
//   save-prefs   writes them with career-ops' comment-keeping YAML edits and backups
//   entry        formats a project or role the way cv.md writes them and shows where it goes
//                (add-entry.mjs finds the section and spots duplicates)
//   file         reads a resume file (PDF text through career-ops; Word goes back for mammoth)
//   convert      career-ops' cv/ingest route turns resume text into cv.md (one AI run)
// Nothing here writes cv.md: the app saves it through the cv route, after the person
// has seen the change.
import fs from "node:fs";
import path from "node:path";
import { createHash } from "node:crypto";
import { createRequire } from "node:module";
import { pathToFileURL } from "node:url";
import { isDeepStrictEqual } from "node:util";

const codeRoot = () => process.env.CAREER_OPS_CODE_ROOT;
const dataRoot = () => process.env.CAREER_OPS_ROOT;
const url = (file) => pathToFileURL(file).href;
const web = (f) => import(url(path.join(codeRoot(), "web", "src", ...f.split("/"))));
const root = (f) => import(url(path.join(codeRoot(), f)));
const yaml = () => createRequire(path.join(codeRoot(), "package.json"))("js-yaml");

export async function run(a, send, signal) {
  if (a.op === "prefs") return readPrefs();
  if (a.op === "save-prefs") return savePrefs(a.prefs ?? {});
  if (a.op === "entry") return entryPreview(a.entry ?? {});
  if (a.op === "file") return readFile(a.path);
  if (a.op === "convert") return convert(a, send, signal);
  throw new Error("unknown profile step");
}

// ---------- reading the two config files ----------

const isMap = (v) => !!v && typeof v === "object" && !Array.isArray(v);
const strList = (v) => (Array.isArray(v) ? v.filter((x) => typeof x === "string" && x.trim()).map((x) => x.trim()) : []);

async function files() {
  const [{ getProfilePath }, { portalsConfigPath }] = await Promise.all([web("lib/core/profile-path.mjs"), web("lib/portals-config.mjs")]);
  return { profile: getProfilePath(dataRoot()), portals: portalsConfigPath(dataRoot()) };
}

// The profile text, or career-ops' starting profile (the example without its person) when there is none.
async function loadProfile(file) {
  const { loadYaml } = await web("lib/core/yaml-document.mjs");
  if (!fs.existsSync(file)) {
    const { firstProfileText } = await web("lib/profile-yaml-edit.mjs");
    let source = "";
    try { source = firstProfileText(fs.readFileSync(path.join(codeRoot(), "config", "profile.example.yml"), "utf8")); } catch { /* no example */ }
    const doc = source ? loadYaml(source) : {};
    return { source, doc: isMap(doc) ? doc : {}, exists: false };
  }
  const source = fs.readFileSync(file, "utf8");
  let doc;
  try { doc = loadYaml(source); } catch { throw new Error("Your profile file (config/profile.yml) has a mistake in it, so Job Desk won't change it. Fix it in My files first."); }
  if (!isMap(doc)) throw new Error("Your profile file (config/profile.yml) isn't in the expected shape, so Job Desk won't change it.");
  return { source, doc, exists: true };
}

async function loadPortals(file) {
  const { loadPortalsDocument } = await web("lib/portals-config.mjs");
  try {
    return loadPortalsDocument(file, path.join(codeRoot(), "templates", "portals.example.yml"));
  } catch (e) {
    if (e?.kind === "invalid-user-config") throw new Error("Your job search file (portals.yml) has a mistake in it, so Job Desk won't change it. Fix it in My files first.");
    throw e;
  }
}

// "600000-1200000 INR a year (6-12 LPA)" -> { min, max, month }. Amounts are yearly.
async function readPay(text) {
  if (text == null || text === "") return { min: null, max: null, month: false, text: "" };
  const { parseProfileAmount } = await root("lib/comp-fields.mjs");
  const s = String(text);
  const p = parseProfileAmount(s);
  const month = /\b(a|per)\s+month\b|\/\s*month/i.test(s);
  const from = /^\s*from\b/i.test(s);
  return { min: p?.min ?? null, max: p && !from ? p.max : null, month, text: s };
}

const INDIA = "modes/in";
const marketsOf = (v) => (typeof v === "string" ? [v] : strList(v)).map((m) => m.replace(/[\\/]+$/, ""));

async function readPrefs() {
  const f = await files();
  const { doc: p } = await loadProfile(f.profile);
  const { doc: q } = await loadPortals(f.portals);
  const comp = isMap(p.compensation) ? p.compensation : {};
  const pay = await readPay(comp.target_range);
  const minimum = await readPay(comp.minimum);
  const currency = typeof comp.currency === "string" && comp.currency.trim() ? comp.currency.trim().toUpperCase() : "";
  const sal = isMap(q.salary_filter) ? q.salary_filter : null;
  const salMin = sal ? (isMap(sal.min_by_currency) ? Number(sal.min_by_currency[currency]) : sal.currency === currency ? Number(sal.min) : NaN) : NaN;
  const markets = marketsOf(isMap(p.language) ? p.language.modes_dir : undefined);
  const notice = isMap(p.cover_letter) && p.cover_letter.notice_period_days != null ? Number(p.cover_letter.notice_period_days) : NaN;
  return {
    roles: strList(isMap(p.target_roles) ? p.target_roles.primary : []),
    titleWords: strList(isMap(q.title_filter) ? q.title_filter.positive : []),
    places: strList(isMap(q.location_filter) ? q.location_filter.allow : []),
    workplace: strList(isMap(q.workplace_filter) ? q.workplace_filter.allow : []),
    jobTypes: strList(isMap(q.employment_type_filter) ? q.employment_type_filter.allow : []),
    currency,
    payMin: pay.min, payMax: pay.max, payMonth: pay.month, payText: pay.text,
    minimum: minimum.min, minimumText: minimum.text,
    skipLowPay: Number.isFinite(salMin) && salMin > 0,
    flexibility: typeof comp.location_flexibility === "string" ? comp.location_flexibility : "",
    noticeDays: Number.isFinite(notice) ? notice : null,
    markets,
    india: markets.includes(INDIA),
    indiaAvailable: fs.existsSync(path.join(codeRoot(), INDIA, "_shared.md")),
  };
}

// ---------- writing ----------

const lakh = (n) => +(n / 100000).toFixed(2);
// The pay as profile.yml keeps it: yearly figures first (what career-ops reads), the person's own unit after.
function payText(min, max, currency, month) {
  const cur = currency || "INR";
  const yr = (n) => Math.round(month ? n * 12 : n);
  const lo = yr(min), hi = max ? yr(max) : null;
  const range = hi && hi !== lo ? `${lo}-${hi}` : `${lo}`;
  const note = month
    ? ` (stipend ${hi && hi !== lo ? `${min}-${max}` : min} a month)`
    : cur === "INR" ? ` (${hi && hi !== lo ? `${lakh(lo)}-${lakh(hi)}` : lakh(lo)} LPA)` : "";
  return `${hi ? "" : "from "}${range} ${cur} a year${note}`;
}

const cleanList = (v, max) => [...new Set(strList(v).map((x) => x.replace(/\s+/g, " ")))].slice(0, max);
const WORKPLACE = ["remote", "hybrid", "onsite"];
const TYPES = ["full_time", "part_time", "contract", "temporary", "internship"];

async function savePrefs(n) {
  const cur = await readPrefs();
  const f = await files();
  const written = [];

  // config/profile.yml: section -> key -> value, only what changed.
  const patch = {};
  const put = (section, key, value) => { (patch[section] ??= {})[key] = value; };
  if (n.roles !== undefined) {
    const roles = cleanList(n.roles, 12);
    if (!roles.length) throw new Error("Name at least one kind of job you want.");
    if (!isDeepStrictEqual(roles, cur.roles)) put("target_roles", "primary", roles);
  }
  const currency = n.currency !== undefined ? String(n.currency).trim().toUpperCase() : cur.currency;
  if (currency && !/^[A-Z]{3}$/.test(currency)) throw new Error("Use a 3-letter currency code, like INR or USD.");
  if (n.currency !== undefined && currency !== cur.currency && currency) put("compensation", "currency", currency);
  const month = n.payMonth ?? cur.payMonth;
  const num = (v) => (v == null || v === "" ? null : Number(v));
  if (n.payMin !== undefined || n.payMax !== undefined) {
    const lo = num(n.payMin), hi = num(n.payMax);
    if (lo != null || hi != null) {
      if (lo == null || !(lo > 0)) throw new Error("Write the lowest pay you're looking for.");
      if (hi != null && !(hi >= lo)) throw new Error("The top of the pay range should be at least the bottom.");
      const text = payText(lo, hi, currency, month);
      if (text !== cur.payText) put("compensation", "target_range", text);
    }
  }
  if (n.minimum !== undefined) {
    const m = num(n.minimum);
    if (m != null) {
      if (!(m > 0)) throw new Error("The lowest pay you'd accept should be a number above 0.");
      const text = payText(m, m, currency, month).replace(/^from /, "");
      if (text !== cur.minimumText) put("compensation", "minimum", text);
    }
  }
  if (n.flexibility !== undefined) {
    const t = String(n.flexibility).trim().replace(/\s+/g, " ").slice(0, 200);
    if (t !== cur.flexibility) put("compensation", "location_flexibility", t);
  }
  if (n.noticeDays !== undefined && n.noticeDays !== null && n.noticeDays !== "") {
    const d = Number(n.noticeDays);
    if (!Number.isInteger(d) || d < 0 || d > 365) throw new Error("Write your notice period as a number of days, 0 to 365.");
    if (d !== cur.noticeDays) put("cover_letter", "notice_period_days", d);
  }
  if (n.india !== undefined && !!n.india !== cur.india) {
    if (n.india && !cur.indiaAvailable) throw new Error("This version of the engine has no India job market rules.");
    // On: India first, keeping any other market. Off: the other markets, or career-ops' default.
    const rest = cur.markets.filter((m) => m !== INDIA && m !== "modes");
    const next = n.india ? [INDIA, ...rest] : rest;
    put("language", "modes_dir", next.length > 1 ? next : next[0] ?? "modes");
  }
  if (Object.keys(patch).length) {
    const { source, doc, exists } = await loadProfile(f.profile);
    const expected = { ...doc };
    for (const [section, values] of Object.entries(patch)) expected[section] = { ...(isMap(doc[section]) ? doc[section] : {}), ...values };
    const { patchProfileText } = await web("lib/profile-yaml-edit.mjs");
    const text = patchProfileText(source, patch, expected) ?? yaml().dump(expected, { lineWidth: 100, noRefs: true });
    await writeUserFile(f.profile, text);
    written.push(exists ? "config/profile.yml" : "config/profile.yml (new)");
  }

  // portals.yml: the search filters, only what changed.
  const portals = await loadPortals(f.portals);
  let { source: ptext, doc: pdoc } = portals;
  const pBefore = ptext;
  const titleWords = n.titleWords !== undefined ? cleanList(n.titleWords, 80) : cur.titleWords;
  const places = n.places !== undefined ? cleanList(n.places, 40) : cur.places;
  const titleChanged = !isDeepStrictEqual(titleWords, cur.titleWords);
  const placesChanged = !isDeepStrictEqual(places, cur.places);
  if (titleChanged && !titleWords.length) throw new Error("Keep at least one word to look for in job titles.");
  if (titleChanged || (placesChanged && places.length)) {
    if (titleWords.length) {
      // career-ops' own writer for these two lists (the same one its onboarding uses).
      const { patchPortalFiltersText, mergePortalFilters } = await web("lib/portals-config.mjs");
      const t = patchPortalFiltersText(ptext, titleWords, places.length ? places : undefined);
      if (t == null) throw new Error("Job Desk couldn't place the change in portals.yml without losing your notes, so nothing was changed.");
      ptext = t; pdoc = mergePortalFilters(pdoc, titleWords, places.length ? places : undefined);
    } else {
      ({ text: ptext, doc: pdoc } = await setBlock(ptext, pdoc, "location_filter", { ...(isMap(pdoc.location_filter) ? pdoc.location_filter : {}), allow: places }));
    }
  }
  if (placesChanged && !places.length && isMap(pdoc.location_filter)) {
    const { allow, ...rest } = pdoc.location_filter;
    ({ text: ptext, doc: pdoc } = await setBlock(ptext, pdoc, "location_filter", Object.keys(rest).length ? rest : undefined));
  }
  if (n.workplace !== undefined) {
    const allow = WORKPLACE.filter((w) => strList(n.workplace).includes(w));
    if (!isDeepStrictEqual(allow, WORKPLACE.filter((w) => cur.workplace.includes(w)))) {
      const old = isMap(pdoc.workplace_filter) ? pdoc.workplace_filter : {};
      // None or all three ticked: no workplace filter at all.
      const value = allow.length && allow.length < WORKPLACE.length ? { ...old, allow, include_unknown: old.include_unknown ?? true } : undefined;
      ({ text: ptext, doc: pdoc } = await setBlock(ptext, pdoc, "workplace_filter", value));
    }
  }
  if (n.jobTypes !== undefined) {
    const picked = strList(n.jobTypes).filter((t) => TYPES.includes(t));
    const allow = TYPES.filter((t) => picked.includes(t));
    if (!isDeepStrictEqual(allow, TYPES.filter((t) => cur.jobTypes.includes(t)))) {
      const old = isMap(pdoc.employment_type_filter) ? pdoc.employment_type_filter : {};
      const value = allow.length ? { ...old, allow, include_unknown: old.include_unknown ?? true } : undefined;
      ({ text: ptext, doc: pdoc } = await setBlock(ptext, pdoc, "employment_type_filter", value));
    }
  }
  // A new minimum comes in the person's unit; the saved one is already yearly.
  const typed = num(n.minimum);
  const yearly = typed != null ? (month ? typed * 12 : typed) : cur.minimum;
  const skip = n.skipLowPay !== undefined ? !!n.skipLowPay : cur.skipLowPay;
  // The filter follows the minimum while it is on.
  if (skip !== cur.skipLowPay || (skip && yearly !== cur.minimum)) {
    if (skip) {
      if (!yearly || !currency) throw new Error("Write the lowest pay you'd accept and its currency first.");
      const old = isMap(pdoc.salary_filter) && isMap(pdoc.salary_filter.min_by_currency) ? pdoc.salary_filter.min_by_currency : {};
      ({ text: ptext, doc: pdoc } = await setBlock(ptext, pdoc, "salary_filter", { min_by_currency: { ...old, [currency]: Math.round(yearly) } }));
    } else {
      ({ text: ptext, doc: pdoc } = await setBlock(ptext, pdoc, "salary_filter", undefined));
    }
  }
  if (ptext !== pBefore) {
    await writeUserFile(f.portals, ptext);
    written.push("portals.yml");
  }
  await (await import("./targets.mjs")).matchTargets();
  return { written, prefs: await readPrefs() };
}

// career-ops' atomic write, with a backup of the old file next to it.
async function writeUserFile(file, text) {
  const { atomicWriteWithBackup, resolveUserFileWriteTarget } = await web("lib/core/safe-write.ts");
  fs.mkdirSync(path.dirname(file), { recursive: true });
  atomicWriteWithBackup(resolveUserFileWriteTarget(file), text);
}

const topKey = (line) => /^[^\s#-]/.test(line);
const note = (line) => line.trim() === "" || line.trim().startsWith("#");

/**
 * Set (or remove, with value undefined) one top-level block of portals.yml as text, so
 * every other line and comment stays as it is. The result must read back as exactly the
 * old document with that one key changed, or nothing is written.
 */
async function setBlock(source, doc, key, value) {
  const { loadYaml } = await web("lib/core/yaml-document.mjs");
  const eol = source.includes("\r\n") ? "\r\n" : "\n";
  const lines = source.split(/\r?\n/);
  const block = value === undefined ? [] : yaml().dump({ [key]: value }, { flowLevel: 2, lineWidth: 200 }).trimEnd().split("\n");
  const head = lines.findIndex((l) => new RegExp(`^${key}:\\s*(#.*)?$`).test(l));
  if (head < 0 && lines.some((l) => l.startsWith(`${key}:`))) throw new Error(`Job Desk can't edit ${key} in portals.yml as it is written. Nothing was changed.`);
  if (head >= 0) {
    let end = head + 1;
    while (end < lines.length && !topKey(lines[end])) end++;
    // Notes at the left edge just before the next key belong to that key.
    while (end > head + 1 && (lines[end - 1].trim() === "" || /^#/.test(lines[end - 1]))) end--;
    lines.splice(head, end - head, ...block);
  } else if (block.length) {
    // A new filter goes after the location filter, or before the title filter, or at the end.
    const after = (k) => {
      const h = lines.findIndex((l) => new RegExp(`^${k}:\\s*(#.*)?$`).test(l));
      if (h < 0) return -1;
      let e = h + 1;
      while (e < lines.length && !topKey(lines[e])) e++;
      while (e > h + 1 && note(lines[e - 1])) e--;
      return e;
    };
    let at = after("location_filter");
    if (at < 0) at = lines.findIndex((l) => /^title_filter:/.test(l));
    if (at < 0) { while (lines.length && lines[lines.length - 1].trim() === "") lines.pop(); at = lines.length; }
    const pre = at > 0 && lines[at - 1].trim() !== "" ? [""] : [];
    const post = at < lines.length && lines[at].trim() !== "" ? [""] : [];
    lines.splice(at, 0, ...pre, ...block, ...post);
  }
  const text = lines.join(eol);
  const expected = { ...doc };
  if (value === undefined) delete expected[key]; else expected[key] = value;
  let parsed;
  try { parsed = loadYaml(text); } catch { parsed = null; }
  if (!isDeepStrictEqual(parsed, expected)) throw new Error("Job Desk couldn't place the change in portals.yml without losing your notes, so nothing was changed.");
  return { text, doc: expected };
}

// ---------- adding a project or a role ----------

const clean = (s, max = 300) => String(s ?? "").replace(/\s*—\s*/g, " -- ").replace(/\s+/g, " ").trim().slice(0, max);
const points = (s) => String(s ?? "").split(/\r?\n/).map((l) => clean(l.replace(/^\s*(?:[-*•·]|\d+[.)])\s*/, ""), 400)).filter(Boolean).slice(0, 8);
const sentence = (s) => (/[.!?]$/.test(s) ? s : s + ".");
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
// "2025-05" -> "May 2025"; anything else as written.
const month = (s) => { const m = /^(\d{4})-(\d{2})$/.exec(String(s ?? "").trim()); return m ? `${MONTHS[+m[2] - 1]} ${m[1]}` : clean(s, 40); };

export function formatEntry(e) {
  const kind = e.kind === "project" ? "project" : "role";
  if (kind === "project") {
    const name = clean(e.name, 120);
    if (!name) throw new Error("Give the project a name.");
    const what = points(e.points);
    if (!what.length) throw new Error("Write at least one line about what you did.");
    const title = clean(e.tagline, 120) ? `${name}: ${clean(e.tagline, 120)}` : name;
    const when = clean(e.dates, 40);
    const tech = clean(e.tech, 200);
    const link = clean(e.link, 300).replace(/^https?:\/\//i, "");
    const rest = [tech && sentence(tech), what.map(sentence).join(" "), link].filter(Boolean).join(" ");
    return { kind, section: clean(e.section, 80) || "Projects", key: name, title, markdown: `- **${title}**${when ? ` (${when})` : ""} -- ${rest}` };
  }
  const org = clean(e.org, 120), role = clean(e.title, 120);
  if (!org) throw new Error("Write where you worked.");
  if (!role) throw new Error("Write your role, for example Machine Learning Intern.");
  const start = month(e.start);
  if (!start) throw new Error("Write when you started.");
  const end = e.current ? "Present" : month(e.end);
  const what = points(e.points);
  if (!what.length) throw new Error("Write at least one line about what you did.");
  const tech = clean(e.tech, 200);
  const where = clean(e.location, 80);
  const lines = [`### ${org}${where ? ` -- ${where}` : ""}`, "", `**${role}**`, end ? `${start} - ${end}` : start, "", ...what.map((p) => `- ${sentence(p)}`)];
  if (tech) lines.push(`- Tools: ${tech.replace(/\.$/, "")}.`);
  return { kind, section: clean(e.section, 80) || "Work Experience", key: `${org} ${role}`, title: `${role}, ${org}`, start, markdown: lines.join("\n") };
}

async function entryPreview(e) {
  const f = formatEntry(e);
  const file = path.join(dataRoot(), "cv.md");
  const exists = fs.existsSync(file);
  const before = exists ? fs.readFileSync(file, "utf8") : "";
  const add = await root("add-entry.mjs");
  const md = before.replace(/\r\n/g, "\n");
  const ids = add.extractIdentifiers(md).map((id) => add.normalizeKey(id.split(/:| -- /)[0]));
  const duplicate = add.cvHasEntry(md, f.section, f.key, f.markdown)
    || (f.kind === "project" && ids.includes(add.normalizeKey(f.key)));
  let after = f.kind === "role" ? await placeRole(add, md, f) : placeProject(add, md, f, e.place === "last");
  if (before.includes("\r\n")) after = after.replace(/\n/g, "\r\n");
  const sections = [...md.matchAll(/^##\s+(.+?)\s*$/gm)].map((m) => m[1].replace(/\*\*/g, "").trim());
  // The fingerprint the save has to name, the same as career-ops' cv route gives.
  return { ...f, duplicate, before, after, exists, hash: exists ? createHash("sha256").update(before, "utf8").digest("hex") : "", sections };
}

// Projects go first in their section unless asked for last (add-entry's own placement).
function placeProject(add, md, f, last) {
  const loc = add.locateSection(md, f.section);
  if (!loc || last || !md.trim()) return add.insertIntoCvSection(md, f.section, f.markdown);
  const body = loc.body.replace(/^\s+/, "");
  return join(loc, body ? `${f.markdown}\n${body}` : f.markdown);
}

// Roles go in date order, newest first, the way a resume lists them.
async function placeRole(add, md, f) {
  const loc = add.locateSection(md, f.section);
  if (!loc) return add.insertIntoCvSection(md, f.section, f.markdown);
  const { parseExperienceStart } = await root("cv-experience-order.mjs");
  const when = (p) => (p ? p.year * 12 + (p.month ?? 0) : null);
  const mine = when(parseExperienceStart(f.start));
  const lines = loc.body.replace(/\s+$/, "").split("\n");
  const starts = lines.flatMap((l, i) => (/^###\s/.test(l) ? [i] : []));
  if (!starts.length) return add.insertIntoCvSection(md, f.section, f.markdown);
  let at = lines.length;
  if (mine != null) {
    for (let k = 0; k < starts.length; k++) {
      const block = lines.slice(starts[k] + 1, starts[k + 1] ?? lines.length);
      const t = block.map((l) => when(parseExperienceStart(l.replace(/<!--.*?-->/g, "")))).find((x) => x != null);
      if (t != null && t < mine) { at = starts[k]; break; }
    }
  } else at = starts[0];
  const head = lines.slice(0, at).join("\n").replace(/\s+$/, "");
  const tail = lines.slice(at).join("\n").replace(/^\s+/, "");
  return join(loc, [head, f.markdown, tail].filter(Boolean).join("\n\n"));
}

function join(loc, body) {
  const after = loc.after.replace(/^\n+/, "");
  return ([loc.before, loc.heading, "", body, ""].join("\n") + (after ? `\n${after}` : "")).replace(/\n{3,}/g, "\n\n");
}

// ---------- importing a resume file ----------

const MAX_BYTES = 10 * 1024 * 1024;

async function readFile(p) {
  const file = String(p ?? "");
  if (!file || !path.isAbsolute(file)) throw new Error("Choose a file.");
  const name = path.basename(file);
  const ext = path.extname(name).toLowerCase();
  if (![".pdf", ".docx", ".tex", ".md", ".markdown", ".txt"].includes(ext)) throw new Error("Choose a PDF, Word (.docx), LaTeX, Markdown or text file.");
  const st = fs.statSync(file);
  if (!st.size) throw new Error("That file is empty.");
  if (st.size > MAX_BYTES) throw new Error("That file is too large. Choose a resume under 10 MB.");
  const bytes = fs.readFileSync(file);
  // Word files go back to the app, which reads them with mammoth.
  if (ext === ".docx") return { name, kind: "docx", base64: bytes.toString("base64") };
  if (ext === ".pdf") {
    const { pdfText } = await web("lib/cv/pdf-text.mjs");
    const ab = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength);
    return { name, kind: "pdf", text: await pdfText(ab) };
  }
  let text;
  try { text = new TextDecoder("utf-8", { fatal: true }).decode(bytes); } catch { throw new Error("That file isn't plain text. Choose a PDF or Word file instead."); }
  if (text.includes("\0")) throw new Error("That file has no readable text.");
  if (ext === ".tex") return { name, kind: "latex", text, words: plainTex(text) };
  return { name, kind: ext === ".txt" ? "text" : "markdown", text };
}

// Commands that only place things on the page: they go, with what they are given.
const LAYOUT = /\\(?:vspace|hspace|vskip|hskip|setlength|addtolength|setcounter|fontsize|selectfont|color|definecolor|input|include|includegraphics|pagestyle|thispagestyle|rule|raisebox|label)\*?(?:\s*\[[^\]]*\])*(?:\s*\{[^{}]*\})*/g;
/**
 * The words of a LaTeX resume, for reading before an AI is there to lay them out: sections
 * become "## ", items "- ", and what a command is given stays. It isn't a full reading of LaTeX.
 */
export function plainTex(tex) {
  const all = String(tex).replace(/\r\n?/g, "\n").replace(/(^|[^\\])%.*$/gm, "$1");
  let t = /\\begin\{document\}([\s\S]*?)(?:\\end\{document\}|$)/.exec(all)?.[1] ?? all;
  // \phone and the like: short commands of the person's own, with nothing to fill in.
  const own = [...all.matchAll(/\\(?:re)?newcommand\*?\s*\{?\\([A-Za-z]+)\}?\s*\{([^{}\n]*)\}/g)].sort((a, b) => b[1].length - a[1].length);
  // Right after another command, a space keeps the two apart.
  const said = (v) => (_, at, all) => (/[A-Za-z]/.test(all[at - 1] ?? "") ? " " : "") + v.replace(/\\textbar(?![A-Za-z])/g, "|").replace(/\\[A-Za-z]+/g, " ");
  for (const [, name, value] of own) t = t.replace(new RegExp(`\\\\${name}(?![A-Za-z])(?:\\{\\})?`, "g"), said(value));
  t = t.replace(/\\section\*?\s*\{([^{}]*)\}/g, "\n\n## $1\n").replace(/\\(?:sub)+section\*?\s*\{([^{}]*)\}/g, "\n\n### $1\n")
    .replace(/\\item\b\s*(?:\[[^\]]*\])?/g, "\n- ").replace(/\\begin\s*\{[^{}]*\}(?:\s*\[[^\]]*\])?|\\end\s*\{[^{}]*\}/g, "\n").replace(LAYOUT, " ").replace(/\\\\(?:\[[^\]]*\])?|\\(?:par|newline)\b/g, "\n");
  t = t.replace(/\\href\s*\{([^{}]*)\}\s*\{((?:[^{}]|\{[^{}]*\})*)\}/g, (_, url, shown) => {
    const text = shown.replace(/\\[A-Za-z]+\*?/g, " ").replace(/[{}~]/g, " ").trim();
    return /^mailto:/i.test(url) ? text || url.slice(7) : text && !url.includes(text) ? `${text} (${url})` : url;
  });
  t = t.replace(/\}\s*\{/g, " | ").replace(/\\[A-Za-z@]+\*?/g, " ").replace(/\\([&%$#_{}])/g, (_, c) => (c === "{" || c === "}" ? " " : c)).replace(/\\[,;:! ]/g, " ").replace(/[{}]/g, " ").replace(/(^|[^\\])[$]/g, "$1").replace(/~/g, " ").replace(/---?/g, "-").replace(/&/g, (c, i, s) => (/\s/.test(s[i - 1] ?? " ") ? "&" : c));
  return t.split("\n").map((l) => l.replace(/[ \t]+/g, " ").replace(/(?:\|\s*){2,}/g, "| ").replace(/^\s*\|\s*|\s*\|\s*$/g, "").replace(/^-\s*$/, "").trim()).join("\n").replace(/\n{2,}(?=- )/g, "\n").replace(/\n{3,}/g, "\n\n").trim();
}

const WHY = {
  unreadable: "The AI couldn't read a resume in that file.",
  "launch-failed": "The AI assistant couldn't start. Check it in Settings.",
  timeout: "The AI took too long. Try again.",
  "cli-failed": "The AI assistant stopped with an error. Try again.",
  "no-output": "The AI didn't reply. Try again.",
};

// career-ops' cv/ingest route, called in this process so its reply arrives whole
// (the markdown keeps its blank lines). It only proposes; nothing is written.
async function convert(a, send, signal) {
  const text = String(a.text ?? "").trim();
  if (text.length < 40) throw new Error("That file has too little text to be a resume.");
  const [{ POST }, { NextRequest }] = await Promise.all([
    web("app/api/cv/ingest/route.ts"), import("./next-server-shim.mjs"),
  ]);
  send({ type: "status", label: "Reading your resume…" });
  const req = new NextRequest("http://job-desk.local/api/cv/ingest", {
    method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ text, cliId: a.cli || "claude" }),
  });
  const res = await POST(req);
  if (res.status >= 400) {
    const j = await res.json().catch(() => null);
    throw new Error(j?.error ?? `The engine said no (${res.status}).`);
  }
  const reader = res.body.getReader();
  const stop = () => reader.cancel().catch(() => {});
  signal?.addEventListener("abort", stop, { once: true });
  const dec = new TextDecoder();
  let raw = "", writing = false;
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    raw += dec.decode(value, { stream: true });
    if (!writing && raw.includes("<<cv:start>>")) { writing = true; send({ type: "status", label: "Writing it in the resume format…" }); }
  }
  raw += dec.decode();
  if (signal?.aborted) throw new Error("Stopped.");
  return parseIngest(raw);
}

export function parseIngest(raw) {
  const s = raw.indexOf("<<cv:start>>"), e = raw.indexOf("<<cv:end>>", s + 1);
  if (s < 0 || e < 0) {
    const err = /<<cv:error>>(\{.*?\})/.exec(raw);
    let reason = "";
    try { reason = err ? JSON.parse(err[1]).reason : ""; } catch { /* plain */ }
    throw new Error(WHY[reason] ?? "The AI didn't send back a resume. Try again.");
  }
  const markdown = raw.slice(s + 12, e).replace(/^\s*```(?:markdown|md)?\s*\n/, "").replace(/\n```\s*$/, "").trim();
  if (markdown.length < 40) throw new Error("The AI sent back an empty resume. Try again.");
  let seed = null;
  const m = /<<cv:seed>>\s*(\{.*\})/.exec(raw.slice(e));
  if (m) { try { seed = JSON.parse(m[1]); } catch { /* optional */ } }
  const notices = [...raw.slice(0, s).matchAll(/⚠️\s*(.+)/g)].map((x) => x[1].trim());
  return { markdown: markdown + "\n", seed, notices };
}
