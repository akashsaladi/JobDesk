// Every resume a person has: the templates they can be made with, which resume each job
// uses, and which one an application went out with.
//
//  templates   the templates to choose from, the default first
//  resumes     every resume in output/ and output/latex/, and what each job uses
//  use         a job takes a resume that is there already
//  copy        a job gets its own copy of one, to change without touching the first
//  archive     put resumes out of the way, or take them back. Their files stay where they are
//  label       the word on a resume's card, in place of the one the shelf picks
//  noteStatus  after a status change: which resume the application went out with
//  settle      after a resume was made: write down its template and its job
//  afterCheck  a job that was checked again has a new report number: its notes go along
//
// Kept in {data}/data/resumes.json, written in one step. A missing or broken file counts as empty.
// One that can't be read just now is never written over:
//  { version: 1, template: "one-page",
//    made: { "<resume>": { template, type, at } },
//    jobs: { "<report>": { resume: "<resume>", sent: { resume: "<resume>", at } } },
//    archived: { "<resume>": { at } },
//    labels: { "<resume>": "Research" } }
// Reports are plain numbers as text ("1", never "001"). A resume is named by its file:
// output/<resume>.pdf, output/latex/<resume>.tex. The screens decide which resume a job
// uses by the same rules (src/resumes.ts). An application whose resume is gone has a name in
// `sent` that no file has, such as "(deleted)", and "" when nobody knows what went out.
import fs from "node:fs";
import path from "node:path";
import { AsyncLocalStorage } from "node:async_hooks";
import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { pathToFileURL } from "node:url";
import { keepPayload, keptReports, padded, patient, readPayload, writeWhole } from "./cv-draft-keep.mjs";
import { keepVersion, pdfPath, pickEngine, profile, safeName, texPath } from "./latex.mjs";

const codeRoot = () => process.env.CAREER_OPS_CODE_ROOT;
const dataRoot = () => process.env.CAREER_OPS_ROOT;
const outDir = () => path.join(dataRoot(), "output");
const core = (file) => import(pathToFileURL(path.join(codeRoot(), ...file.split("/"))).href);
const plain = (report) => String(Number(padded(report)));
const isMap = (v) => !!v && typeof v === "object" && !Array.isArray(v);

/* ===== The file ===== */

const DEFAULT = "one-page";
const storePath = () => path.join(dataRoot(), "data", "resumes.json");

function load() {
  let text = null, raw = null, error = null;
  try { text = patient(() => fs.readFileSync(storePath(), "utf8")); } catch (e) { if (e?.code !== "ENOENT") error = e; }
  try { raw = JSON.parse((text ?? "").replace(/^\uFEFF/, "")); } catch { /* none yet, or broken */ }
  const s = isMap(raw) ? raw : {};
  const maps = (v) => Object.fromEntries(Object.entries(isMap(v) ? v : {}).filter(([, x]) => isMap(x)));
  const jobs = {};
  for (const [k, v] of Object.entries(maps(s.jobs))) if (/^\d+$/.test(k)) jobs[plain(k)] = v;
  return {
    error, broken: text !== null && !isMap(raw),
    store: { ...s, version: 1, template: typeof s.template === "string" ? s.template : DEFAULT, made: maps(s.made), jobs, archived: maps(s.archived),
      labels: Object.fromEntries(Object.entries(isMap(s.labels) ? s.labels : {}).filter(([, x]) => typeof x === "string" && x)) },
  };
}

/** The same, for work that would do harm on an empty list: a file that is there and can't be read stops it. */
function sure() {
  const l = load();
  if (l.error) throw new Error(`Job Desk could not read its list of resumes just now, so nothing was changed. Try again in a moment. (${l.error.code ?? l.error.message})`);
  return l;
}

/** Change the file. Read, changed and written without a pause, so two changes never cross. */
function change(edit) {
  const { store, broken } = sure();
  // Something else damaged it: keep that copy aside before a new file takes its place.
  if (broken) { try { fs.copyFileSync(storePath(), storePath().replace(/\.json$/, ".broken.json")); } catch { /* nothing to save */ } }
  edit(store);
  writeWhole(storePath(), JSON.stringify(store, null, 1) + "\n");
}

/* ===== Templates ===== */

const LATEX = [
  { id: "one-page", name: "Simple", type: "LaTeX", about: "Small headings and thin lines, as long as your resume needs. It has no summary.", own: false },
  { id: "classic", name: "Classic", type: "LaTeX", about: "The well-known LaTeX resume, with roomy headings.", own: false },
];
const ABOUT = {
  ats: "Very plain, for hiring systems that read resumes by machine.",
  compact: "Small type and little space, to fit a lot on a page.",
  executive: "Quiet and formal, with a serif font.",
  jake: "The look of a popular software engineer resume.",
  leadership: "A summary and key skills first, for senior roles.",
  modern: "A large name and some colour.",
  standard: "Clean, with a little colour in the headings.",
  "zh-minimal": "Simple, with fonts for Chinese text.",
};

/** Every template, with the file of the web page ones. */
async function allTemplates() {
  const m = await core("cv-templates.mjs");
  let web = [];
  // A person's own file named like a built-in one makes the whole list fail: then only the built-in ones.
  try { web = m.listTemplates("cv"); } catch { try { web = m.listTemplates("cv", { userDir: null }); } catch { /* LaTeX only */ } }
  const list = web.map((t) => {
    const own = t.layer !== "system";
    return { id: `web-${t.name}`, name: t.displayName, type: "Web page", about: own ? "Your own template." : ABOUT[t.name] ?? "A web page template.", own, file: t.path };
  });
  return [...LATEX, ...list.filter((t, i) => list.findIndex((x) => x.id === t.id) === i)];
}

/** One template by id, or the person's default without one. */
export async function templateOf(id) {
  const all = await allTemplates();
  if (id == null || id === "") return all.find((t) => t.id === load().store.template) ?? all[0];
  const hit = all.find((t) => t.id === id);
  if (!hit) throw new Error("That template isn't there any more. Pick another one.");
  return hit;
}

export async function templates() {
  const all = await allTemplates();
  const first = await templateOf();
  return {
    default: first.id, latex: !!pickEngine().name,
    templates: [first, ...all.filter((t) => t.id !== first.id)].map(({ file, ...t }) => t),
  };
}

export async function setDefault(id) {
  const { id: known } = await templateOf(String(id ?? "none"));
  change((s) => { s.template = known; });
  return templates();
}

/* ===== Names ===== */

// The same rules as src/resumes.ts.
const fileSafe = (s) => s.normalize("NFKD").replace(/[^\w\s-]/g, "").trim().replace(/\s+/g, "_");
const resumeName = (person, company, role) => fileSafe(`${person} ${company} ${role} Resume`).slice(0, 110);

/** What the app calls this person, which is also the main resume's name. The likeliest first. */
function personNames() {
  const full = String(profile().candidate?.full_name ?? "").trim();
  const id = path.basename(path.dirname(dataRoot())) === "people" ? path.basename(dataRoot()) : "Me";
  // As the file is called: a quote or a slash in the name is not in it.
  const asFile = (n) => { try { return safeName(n); } catch { return ""; } };
  return [...new Set([full === "Jane Smith" ? "" : full, id].map(asFile).filter(Boolean))];
}
export const isMain = (name) => personNames().some((p) => p.toLowerCase() === name.toLowerCase());

const readRows = async () => (await core("web/src/lib/career-ops.ts")).readApplications();
const reportOf = (row) => { const n = /\[(\d+)\]/.exec(row?.report ?? "")?.[1]; return n ? plain(n) : null; };
const rowFor = async (report) => (await readRows()).find((a) => reportOf(a) === plain(report));

/** The file name for a job's new resume: the given one, or the one the screens would choose. */
export async function nameFor(report, given) {
  if (given != null && given !== "") {
    const name = safeName(given);
    if (isMain(name)) throw new Error("That is the name of your main resume. A job's resume needs its own name.");
    return name;
  }
  const row = await rowFor(report).catch(() => null);
  return safeName(resumeName(personNames()[0], row?.company ?? `Job ${plain(report)}`, row?.role ?? ""));
}

/**
 * The template and name picked for a tailoring run. career-ops' run route has no place for
 * them, so the bridge runs it inside this and tailored-run.mjs looks here.
 */
export const choice = new AsyncLocalStorage();
export async function choose({ template, name }) {
  return { template: (await templateOf(template)).id, name: name == null || name === "" ? null : await nameFor(null, name) };
}

/* ===== What there is ===== */

/** The CV lines of career-ops' list of PDFs (data/pdf-index.tsv), and which files are cover letters. */
async function indexRows() {
  const [{ file, root }, { parsePdfManifestRows }] = await Promise.all([indexPlace(), core("web/src/lib/apply/cv-selection.mjs")]);
  let text = "";
  try { text = fs.readFileSync(file, "utf8"); } catch { /* none yet */ }
  const rows = parsePdfManifestRows(text).map((r) => ({ ...r, at: path.resolve(root, r.pdf) }));
  return { rows, kindOf: (pdf) => rows.findLast((r) => r.at === pdf)?.kind ?? parsePdfManifestRows(`0\t${path.basename(pdf)}`)[0].kind };
}

const names = (dir, ext) => {
  try { return fs.readdirSync(dir, { withFileTypes: true }).filter((e) => e.isFile() && !e.name.startsWith(".") && e.name.toLowerCase().endsWith(ext)).map((e) => e.name.slice(0, -ext.length)); } catch { return []; }
};
const mtime = (file) => { try { return fs.statSync(file).mtimeMs; } catch { return 0; } };

const sha = (v) => createHash("sha1").update(v).digest("hex");
const SAYS = {
  // Comments, spacing and the font line compiling adds say nothing about the resume.
  tex: (b) => b.toString("utf8").replace(/(?<!\\)((?:\\\\)*)%.*$/gm, "$1").replace("\\pdfmapfile{+fontawesome.map}", "").replace(/\s+/g, ""),
  html: (b) => b.toString("utf8").replace(/<(style|script|title)\b[\s\S]*?<\/\1>|<!--[\s\S]*?-->|<[^>]*>/gi, "").replace(/\s+/g, ""),
  pdf: (b) => b,
};
const prints = new Map(); // file -> { mark, same }, so a file is only read again when it changed
/** A fingerprint of what a file says. */
function printOf(kind, file) {
  try {
    const { mtimeMs, size } = fs.statSync(file);
    const mark = `${mtimeMs}:${size}`;
    if (prints.get(file)?.mark !== mark) prints.set(file, { mark, same: `${kind}:${sha(SAYS[kind](fs.readFileSync(file)))}` });
    return prints.get(file).same;
  } catch { return `${kind}:${file}`; }
}

/** For each file name a job's resume can get, the jobs that would get it. Usually one. */
async function jobsByName() {
  const people = personNames(), by = new Map();
  for (const a of await readRows().catch(() => [])) {
    const report = reportOf(a);
    for (const p of report ? people : []) { const n = resumeName(p, a.company ?? "", a.role ?? ""); by.set(n, [...(by.get(n) ?? []), report]); }
  }
  return by;
}

/**
 * Every resume: the CVs in output/ and the .tex files in output/latex/. `notFor` are jobs that
 * would give their own resume this very name ("C++ Developer" and "C Developer" at one
 * company), while this one was made for another of them.
 */
async function items(store) {
  const [{ rows, kindOf }, namedFor] = await Promise.all([indexRows(), jobsByName()]);
  const pdfs = names(outDir(), ".pdf").filter((n) => !/\.(?:overflow(?:-\d+)?|ats)$/i.test(n) && kindOf(path.join(outDir(), `${n}.pdf`)) !== "cover");
  const texs = names(path.join(outDir(), "latex"), ".tex");
  const have = { pdf: new Set(pdfs), tex: new Set(texs), html: new Set(names(outDir(), ".html")) };
  return [...new Set([...pdfs, ...texs])].map((name) => {
    const at = (kind, dir) => (have[kind].has(name) ? path.join(dir, `${name}.${kind}`) : null);
    const pdf = at("pdf", outDir()), tex = at("tex", path.join(outDir(), "latex")), html = at("html", outDir());
    const type = tex ? "LaTeX" : "Web page";
    const made = Object.hasOwn(store.made, name) ? store.made[name] : null;
    const reports = new Set(rows.filter((r) => pdf && r.at === pdf && r.kind !== "cover" && /^\d+$/.test(r.reportId)).map((r) => plain(r.reportId)));
    for (const [report, job] of Object.entries(store.jobs)) if (job.resume === name) reports.add(report);
    const alike = namedFor.get(name) ?? [];
    return {
      name, pdf, tex, html, type, template: made?.type === type && typeof made.template === "string" ? made.template : null,
      mtime: Math.max(pdf ? mtime(pdf) : 0, tex ? mtime(tex) : 0),
      get same() { return made?.own ? `own:${name}` : tex ? printOf("tex", tex) : html ? printOf("html", html) : printOf("pdf", pdf); },
      reports: [...reports].sort((a, b) => a - b),
      notFor: alike.some((r) => reports.has(r)) ? alike.filter((r) => !reports.has(r)) : [],
      archived: Object.hasOwn(store.archived, name) && !isMain(name),
      ...(made?.own ? { own: true } : {}),
      ...(Object.hasOwn(store.labels, name) ? { label: store.labels[name] } : {}),
    };
  }).sort((a, b) => b.mtime - a.mtime);
}

export async function resumes() {
  const { store } = load();
  const jobs = {};
  const kept = keptReports(dataRoot());
  for (const report of new Set([...Object.keys(store.jobs), ...kept])) {
    const { resume, sent } = store.jobs[report] ?? {};
    jobs[report] = {
      ...(typeof resume === "string" ? { resume } : {}),
      ...(typeof sent?.resume === "string" ? { sent: { resume: sent.resume, at: Number(sent.at) || 0 } } : {}),
      ...(kept.has(report) ? { content: true } : {}),
    };
  }
  return { items: (await items(store)).map(({ notFor, ...i }) => i), jobs };
}

/* ===== career-ops' own lists ===== */

async function indexPlace() {
  const t = await core("tracker-utils.mjs");
  return { file: t.resolvePdfIndexPath(t.resolveTrackerPath(dataRoot())), root: t.resolveWorkspaceRootFor(dataRoot()), writeFileAtomic: t.writeFileAtomic };
}

/**
 * Point career-ops' list of PDFs at this job's resume, so assisted apply attaches the right
 * file. It keeps one line per PDF; when jobs share a resume the others get their line back.
 * Nobody shares a new one (`isNew`).
 */
async function point(report, name, { html = "", sheet, isNew } = {}) {
  const [{ file, root, writeFileAtomic }, { applyManifestRow }, { withPipelineLock }, { localToday }] = await Promise.all([indexPlace(), core("generate-pdf.mjs"), core("pipeline-lock.mjs"), core("lib/local-today.mjs")]);
  const rel = (p) => path.relative(root, p).split(path.sep).join("/");
  await withPipelineLock(file, () => {
    const lines = fs.existsSync(file) ? fs.readFileSync(file, "utf8").split(/\r?\n/).filter((l) => l.trim()) : [];
    const head = lines.find((l) => l.startsWith("#")) ?? "# report\tpdf\thtml\tformat\tdate\tkind - written by generate-pdf.mjs, do not edit";
    const pdf = rel(pdfPath(name));
    const is = (l, r) => /^\d+$/.test(l.split("\t")[0]) && plain(l.split("\t")[0]) === r;
    const old = lines.find((l) => is(l, plain(report)) && l.split("\t")[1] === pdf)?.split("\t");
    const row = { reportNum: padded(report), pdf, html: html ? rel(html) : "", format: sheet ?? old?.[3] ?? "a4", date: localToday(), kind: "cv" };
    const shared = isNew ? [] : lines.filter((l) => !l.startsWith("#") && l.split("\t")[1] === pdf && !is(l, plain(report)));
    const rest = applyManifestRow(lines, row);
    const mine = rest.pop();
    for (const [r, job] of isNew ? [] : Object.entries(load().store.jobs)) {
      const has = [...shared, ...rest].some((l) => is(l, r) && l.split("\t")[5] !== "cover");
      if (r !== plain(report) && job.resume === name && !has) shared.push([padded(r), ...mine.split("\t").slice(1)].join("\t"));
    }
    fs.mkdirSync(path.dirname(file), { recursive: true });
    writeFileAtomic(file, [head, ...rest, ...shared, mine].join("\n") + "\n");
  });
}

/** Tick the job's PDF box in the tracker. Returns what to tell the person when that failed. */
async function markReady(report) {
  // Starting a program is slow here, and most of the time the box is ticked already.
  if (/✅/.test((await rowFor(report).catch(() => null))?.pdf ?? "")) return null;
  const { markTrackerReady } = await core("web/src/lib/pdf-render.mjs");
  const r = await markTrackerReady({ spawnFn: spawn, execPath: process.execPath, coreRoot: codeRoot(), reportNum: padded(report), dataRoot: dataRoot() });
  return r.ok ? null : `The resume is ready, but the job list still shows it as missing: ${r.data?.error || r.stderr || "the list could not be changed"}.`;
}

/** The two steps above. The resume itself is there either way, so a failure is only a warning. */
async function updateLists(report, name, more) {
  const problems = [];
  try { await point(report, name, more); } catch (e) { problems.push(`The resume is ready, but assisted apply may not find it: ${e.message}`); }
  const missed = await markReady(report).catch((e) => e.message);
  return missed ? [...problems, missed] : problems;
}

/* ===== What happens to them ===== */

export const exists = (name) => fs.existsSync(pdfPath(name)) || fs.existsSync(texPath(name));

/**
 * Write down a resume that was just made: its template, and the job it is for. `isNew` says no
 * resume had this name before. Then applications sent with a deleted one of the same name
 * don't count for it, and jobs that used that one don't get this one. Returns warnings: the
 * resume itself is there, whatever goes wrong here.
 */
export async function settle({ name, template, type, report, sheet, html, isNew }) {
  const problems = [];
  try {
    change((s) => {
      s.made[name] = { template, type, at: Date.now() };
      // Left from an archived one whose files were deleted outside the app.
      delete s.archived[name];
      for (const job of isNew ? Object.values(s.jobs) : []) {
        if (job.sent?.resume === name) job.sent = { ...job.sent, resume: `${name} ${GONE}` };
        if (job.resume === name) delete job.resume;
      }
      if (report) s.jobs[plain(report)] = { ...s.jobs[plain(report)], resume: name };
    });
  } catch { if (report) problems.push(`The resume is ready (${name}.pdf), but Job Desk could not note which job it is for. Choose it with "Use a different resume".`); }
  return report ? [...problems, ...await updateLists(report, name, { sheet, html, isNew })] : [];
}

/** A resume by its name, with a PDF to send. */
async function ready(name) {
  const hit = (await items(load().store)).find((i) => i.name === name);
  if (!hit) throw new Error("That resume isn't there any more.");
  if (!hit.pdf) throw new Error("That resume has no PDF yet. Open it in the editor and compile it first.");
  return hit;
}
async function known(report) {
  const row = await rowFor(report);
  if (!row) throw new Error("That job isn't in your list any more.");
  return plain(report);
}

export async function use({ report, resume }) {
  const job = await known(report);
  const hit = await ready(resume);
  await noteOld(job);
  change((s) => { s.jobs[job] = { ...s.jobs[job], resume: hit.name }; });
  const warnings = await updateLists(job, hit.name, { html: hit.html });
  return { ok: true, ...(warnings.length ? { warnings } : {}) };
}

export async function copy({ report, from, name }) {
  const job = await known(report);
  const hit = await ready(from);
  if (!hit.tex) throw new Error("Only a LaTeX resume can be copied. This one is a web page.");
  const to = freeOf(await nameFor(job, name));
  if (lower(to) === lower(hit.name)) throw new Error("The copy needs a name of its own.");
  await noteOld(job);
  const isNew = !exists(to);
  const { template = null } = load().store.made[hit.name] ?? {};
  keepVersion(to);
  writeWhole(pdfPath(to), fs.readFileSync(hit.pdf));
  writeWhole(texPath(to), fs.readFileSync(hit.tex));
  const warnings = await settle({ name: to, template, type: "LaTeX", report: job, isNew });
  return { name: to, pdf: pdfPath(to), tex: texPath(to), ...(warnings.length ? { warnings } : {}) };
}

/* ===== Ones a person writes themselves (own-resume.mjs) ===== */

export const isOwn = (name) => !!load().store.made[name]?.own;

/** A new one. A deleted resume of this name keeps its applications to itself, as in settle. */
export function noteOwn(name, template) {
  change((s) => {
    s.made[name] = { template, type: "LaTeX", at: Date.now(), own: true };
    delete s.archived[name];
    delete s.labels[name];
    for (const job of Object.values(s.jobs)) {
      if (job.sent?.resume === name) job.sent = { ...job.sent, resume: `${name} ${GONE}` };
      if (job.resume === name) delete job.resume;
    }
  });
}

/** The main resume is a LaTeX file of the person's own. Its jobs stay with it. */
export const noteOwnMain = (name) => change((s) => { s.made[name] = { template: null, type: "LaTeX", at: Date.now(), own: true }; });

/**
 * Before another resume takes the main one's place: applications that went out with the main
 * one are put down to `old`, the name its file has from now on. Jobs not sent yet use the new one.
 */
export async function settleMain(name, old) {
  const { store } = sure();
  for (const row of await readRows()) {
    const r = reportOf(row);
    if (!r || !SENT.has(row.status) || store.jobs[r]?.sent) continue;
    const now = await resumeOf(row, store);
    if (now?.name === name) await noteOld(r);
  }
  change((s) => { for (const job of Object.values(s.jobs)) if (job.sent?.resume === name) job.sent = { ...job.sent, resume: old }; });
}
/** The main one is a copy of `from` now. `kept`: the old one has a card of its own, called `old`. */
export const noteMain = (name, from, old, kept) => change((s) => {
  if (kept) {
    if (s.made[name]) s.made[old] = s.made[name];
    s.labels[old] = "Old main";
  }
  if (s.made[from]) s.made[name] = { ...s.made[from], at: Date.now() };
  else delete s.made[name];
});

/** After its files got a new name: every job that uses it or was sent with it follows. */
export async function moved(from, to) {
  // Jobs that only knew it by its file name need it written down now.
  const { store } = sure(), byName = [];
  const alike = (await jobsByName()).get(from) ?? [];
  const [{ file, root, writeFileAtomic }, { withPipelineLock }] = await Promise.all([indexPlace(), core("pipeline-lock.mjs")]);
  const rel = (p) => path.relative(root, p).split(path.sep).join("/");
  const old = rel(pdfPath(from)), lines = linesOf(file);
  const listed = lines.filter((l) => l.split("\t")[1] === old).map((l) => l.split("\t")[0]).filter((r) => /^\d+$/.test(r)).map(plain);
  const theirs = new Set([...listed, ...Object.entries(store.jobs).filter(([, j]) => j.resume === from).map(([r]) => r)]);
  for (const r of alike) if (!store.jobs[r]?.resume && (!theirs.size || theirs.has(r))) byName.push(r);
  for (const r of listed) if (!store.jobs[r]?.resume) byName.push(r);
  if (lines.some((l) => l.split("\t")[1] === old)) {
    const web = (p) => p.replace(/\.pdf$/, ".html");
    await withPipelineLock(file, () => writeFileAtomic(file, `${linesOf(file).map((l) => {
      const c = l.split("\t");
      if (c[1] !== old) return l;
      c[1] = rel(pdfPath(to));
      if (c[2] === web(old)) c[2] = web(c[1]);
      return c.join("\t");
    }).join("\n")}\n`));
  }
  change((s) => {
    if (s.made[from]) { s.made[to] = s.made[from]; delete s.made[from]; }
    if (s.archived[from]) { s.archived[to] = s.archived[from]; delete s.archived[from]; }
    if (s.labels[from]) { s.labels[to] = s.labels[from]; delete s.labels[from]; }
    for (const r of byName) s.jobs[r] = { ...s.jobs[r], resume: to };
    for (const job of Object.values(s.jobs)) {
      if (job.resume === from) job.resume = to;
      if (job.sent?.resume === from) job.sent = { ...job.sent, resume: to };
    }
  });
}

/* ===== The archive ===== */

const lower = (name) => name.toLowerCase(); // "A.pdf" and "a.pdf" are one file on Windows and macOS

const making = new Set(); // names of tailoring runs that are not finished yet
function nextOf(name) {
  const base = name.replace(/(_Resume)_\d+$/i, "$1").slice(0, 110);
  for (let n = 2; ; n++) if (!exists(`${base}_${n}`) && !making.has(lower(`${base}_${n}`))) return `${base}_${n}`;
}

/** `name`, or the next free one when an archived resume has it: that one is never written over. */
export function freeOf(name) {
  const away = new Set(Object.keys(sure().store.archived).map(lower));
  return away.has(lower(name)) && exists(name) ? nextOf(name) : name;
}

/**
 * The name for a tailoring run. The screen chose it minutes ago: a resume that was sent since,
 * or that another job has by now, stays as it is and this one gets the next free name.
 * Call `release` when the run is over.
 */
export async function takeName(name, report) {
  const me = plain(report), is = (x) => typeof x === "string" && lower(x) === lower(name);
  const theirs = (await items(sure().store)).some((i) => is(i.name) && i.notFor.includes(me));
  const used = Object.entries(sure().store.jobs).some(([r, job]) => is(job.sent?.resume) || (r !== me && is(job.resume)));
  const taken = making.has(lower(name)) || (exists(name) && (theirs || used));
  const got = taken ? nextOf(name) : freeOf(name);
  making.add(lower(got));
  return { name: got, taken, release: () => making.delete(lower(got)) };
}

/** Put resumes in the archive, or take them back (`archived: false`). All of them or none. */
export async function archive({ resumes: given, archived }) {
  const list = [...new Set(Array.isArray(given) ? given : [])];
  if (!list.length) throw new Error("No resume was given.");
  const there = new Set((await items(load().store)).map((i) => i.name));
  if (!list.every((n) => there.has(n))) throw new Error("That resume isn't there any more.");
  if (archived !== false && list.some(isMain)) throw new Error("Your main resume can't be archived.");
  change((s) => {
    for (const n of list) if (archived === false) delete s.archived[n]; else s.archived[n] ??= { at: Date.now() };
  });
  return { ok: true };
}

/** Write a word of the person's own on the cards of resumes. An empty one brings the shelf's own word back. */
export async function label({ resumes: given, label: text }) {
  const list = [...new Set(Array.isArray(given) ? given : [])];
  if (!list.length) throw new Error("No resume was given.");
  const there = new Set((await items(load().store)).map((i) => i.name));
  if (!list.every((n) => there.has(n))) throw new Error("That resume isn't there any more.");
  if (list.some(isMain)) throw new Error("The label of your main resume can't be changed.");
  const word = String(text ?? "").replace(/\s+/g, " ").trim();
  if ([...word].length > 24) throw new Error("Use 24 letters or fewer.");
  change((s) => { for (const n of list) if (word) s.labels[n] = word; else delete s.labels[n]; });
  return { ok: true };
}

/** After files went to the Recycle Bin: a resume with none left is not in the archive any more, and has no label. */
export function forgetGone(files) {
  const { archived: away, labels } = load().store;
  const gone = files.map((f) => path.basename(f, path.extname(f))).filter((n) => (Object.hasOwn(away, n) || Object.hasOwn(labels, n)) && !exists(n));
  if (gone.length) change((s) => { for (const n of gone) { delete s.archived[n]; delete s.labels[n]; } });
}

/* ===== What an application went out with ===== */

const GONE = "(deleted)"; // no resume has this name
const SENT = new Set(["Applied", "Responded", "Assessment", "Interview", "Offer", "Hired", "Rejected"]);

/** The resume a job uses now: picked for it, named for it, made for it, else the main one. */
async function resumeOf(row, store) {
  const report = reportOf(row);
  const all = await items(store); // newest first
  const by = (name) => all.find((i) => i.name === name);
  const people = personNames();
  return by(store.jobs[report]?.resume)
    ?? people.map((p) => by(resumeName(p, row.company ?? "", row.role ?? ""))).find((i) => i && !i.notFor.includes(report))
    ?? all.find((i) => i.reports.includes(report))
    ?? people.map(by).find(Boolean);
}

/** The list says the job had a resume of its own and only the main one is left: that one didn't go out. */
const lost = (row, now, store) => isMain(now.name) && /✅/.test(row.pdf ?? "") && store.jobs[reportOf(row)]?.resume !== now.name;

/** After a status change went through (career-ops' status route, `body` is what it was sent). */
export async function noteStatus(body) {
  const row = (await readRows()).find((a) => a.n === String(body.n));
  const report = reportOf(row);
  if (!report) return;
  const { store } = sure();
  const sent = store.jobs[report]?.sent;
  if (SENT.has(row.status)) {
    if (sent) return;
    const now = await resumeOf(row, store);
    if (!now) return;
    // An application that was out already, from before these notes.
    const gone = (SENT.has(body.expectStatus) || body.undo) && lost(row, now, store);
    change((s) => { s.jobs[report] = { ...s.jobs[report], sent: gone ? { resume: GONE, at: 0 } : { resume: now.name, at: Date.now() } }; });
  } else if (sent && (row.status === "Evaluated" || body.undo)) {
    change((s) => { delete s.jobs[report].sent; });
  }
}

/**
 * Before a job gets another resume. An application from before Job Desk wrote these down went
 * out with the one it has now. Nobody knows when, so `at` is 0. When that one is gone, or there
 * is none, that is written down too, or the next resume would count as the one that was sent.
 * `pdf` is the job's PDF box, when the list has changed it since.
 */
export async function noteOld(report, pdf) {
  try {
    const job = plain(report), row = await rowFor(job), { store } = sure();
    if (!SENT.has(row?.status) || store.jobs[job]?.sent) return;
    const now = await resumeOf(row, store);
    const was = { ...row, pdf: pdf ?? row.pdf };
    const resume = now && !lost(was, now, store) ? now.name : /✅/.test(was.pdf ?? "") ? GONE : "";
    change((s) => { s.jobs[job] = { ...s.jobs[job], sent: { resume, at: 0 } }; });
  } catch { /* a missing note never stops a resume */ }
}

/* ===== A job that is checked again ===== */

const linesOf = (file) => { try { return fs.readFileSync(file, "utf8").split(/\r?\n/).filter((l) => l.trim()); } catch { return []; } };

/** The list before a check, which can give a job that is in it already a new report number. */
export const beforeCheck = async () => ({ rows: await readRows(), lines: linesOf((await indexPlace()).file) });

/** After the check: what is kept under a job's old number goes to its new one. */
export async function afterCheck({ rows, lines }) {
  const now = await readRows();
  const has = (list, report) => list.some((a) => reportOf(a) === report);
  const moved = rows.flatMap((was) => {
    const row = now.find((a) => a.n === was.n), from = reportOf(was), to = reportOf(row);
    return from && to && from !== to && !has(rows, to) && !has(now, from) ? [{ was, row, from, to }] : [];
  });
  if (!moved.length) return;
  const { store } = load();
  if (moved.some(({ from, to }) => store.jobs[from] && !store.jobs[to])) change((s) => {
    for (const { from, to } of moved) if (s.jobs[from] && !s.jobs[to]) { s.jobs[to] = s.jobs[from]; delete s.jobs[from]; }
  });
  for (const { from, to } of moved) {
    const words = readPayload(dataRoot(), from);
    if (words && !readPayload(dataRoot(), to)) keepPayload(dataRoot(), to, words);
  }
  // career-ops gives the PDF's line to the new number, and drops those of other jobs that share it.
  const [{ file, writeFileAtomic }, { withPipelineLock }] = await Promise.all([indexPlace(), core("pipeline-lock.mjs")]);
  await withPipelineLock(file, () => {
    const all = linesOf(file);
    const cvs = (list) => list.filter((l) => !l.startsWith("#")).map((l) => ({ l, f: l.split("\t") })).filter(({ f }) => /^\d+$/.test(f[0]) && f[5] !== "cover");
    const there = cvs(all);
    const pdfs = there.filter(({ f }) => moved.some((m) => m.to === plain(f[0]))).map(({ f }) => f[1]);
    const back = cvs(lines).filter(({ f }) => pdfs.includes(f[1]) && !moved.some((m) => m.from === plain(f[0])) && !there.some((x) => plain(x.f[0]) === plain(f[0])));
    if (back.length) writeFileAtomic(file, [...all, ...back.map((x) => x.l)].join("\n") + "\n");
  });
  // The new number has no PDF box ticked, so an older application would lose that its resume is gone.
  for (const { was, row, to } of moved) if (/✅/.test(was.pdf ?? "") && !/✅/.test(row.pdf ?? "")) await noteOld(to, was.pdf);
}

/** Before a resume goes to the Recycle Bin: these jobs were applied to with it. */
export function rememberSent({ resume, reports }) {
  if (typeof resume !== "string" || !resume || !Array.isArray(reports)) return;
  const jobs = reports.filter((r) => /^\d+$/.test(String(r))).map(plain);
  if (jobs.length) change((s) => { for (const r of jobs) if (!s.jobs[r]?.sent) s.jobs[r] = { ...s.jobs[r], sent: { resume, at: Date.now() } }; });
}
