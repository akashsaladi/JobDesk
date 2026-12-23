// Every resume a person has: the templates they can be made with, which resume each job
// uses, and which one an application went out with.
//
//  templates   the templates to choose from, the default first
//  resumes     every resume in output/ and output/latex/, and what each job uses
//  use         a job takes a resume that is there already
//  copy        a job gets its own copy of one, to change without touching the first
//  archive     put resumes out of the way, or take them back. Their files stay where they are
//  noteStatus  after a status change: which resume the application went out with
//  settle      after a resume was made: write down its template and its job
//
// Kept in {data}/data/resumes.json, written in one step. A missing or broken file counts as empty:
//  { version: 1, template: "one-page",
//    made: { "<resume>": { template, type, at } },
//    jobs: { "<report>": { resume: "<resume>", sent: { resume: "<resume>", at } } },
//    archived: { "<resume>": { at } } }
// Reports are plain numbers as text ("1", never "001"). A resume is named by its file:
// output/<resume>.pdf, output/latex/<resume>.tex. The screens decide which resume a job
// uses by the same rules (src/resumes.ts).
import fs from "node:fs";
import path from "node:path";
import { AsyncLocalStorage } from "node:async_hooks";
import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { pathToFileURL } from "node:url";
import { keptReports, padded, writeWhole } from "./cv-draft-keep.mjs";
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
  let text = null, raw = null;
  try { text = fs.readFileSync(storePath(), "utf8"); raw = JSON.parse(text.replace(/^\uFEFF/, "")); } catch { /* none yet, or broken */ }
  const s = isMap(raw) ? raw : {};
  const maps = (v) => Object.fromEntries(Object.entries(isMap(v) ? v : {}).filter(([, x]) => isMap(x)));
  const jobs = {};
  for (const [k, v] of Object.entries(maps(s.jobs))) if (/^\d+$/.test(k)) jobs[plain(k)] = v;
  return {
    broken: text !== null && !isMap(raw),
    store: { ...s, version: 1, template: typeof s.template === "string" ? s.template : DEFAULT, made: maps(s.made), jobs, archived: maps(s.archived) },
  };
}

/** Change the file. Read, changed and written without a pause, so two changes never cross. */
function change(edit) {
  const { store, broken } = load();
  // Something else damaged it: keep that copy aside before a new file takes its place.
  if (broken) { try { fs.copyFileSync(storePath(), storePath().replace(/\.json$/, ".broken.json")); } catch { /* nothing to save */ } }
  edit(store);
  writeWhole(storePath(), JSON.stringify(store, null, 1) + "\n");
}

/* ===== Templates ===== */

const LATEX = [
  { id: "one-page", name: "One page", type: "LaTeX", about: "Everything on one A4 page, with small headings and thin lines.", own: false },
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
  return [...new Set([full === "Jane Smith" ? "" : full, id].filter(Boolean))];
}
const isMain = (name) => personNames().some((p) => p.toLowerCase() === name.toLowerCase());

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

/** Every resume: the CVs in output/ and the .tex files in output/latex/. */
async function items(store) {
  const { rows, kindOf } = await indexRows();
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
    return {
      name, pdf, tex, html, type, template: made?.type === type && typeof made.template === "string" ? made.template : null,
      mtime: Math.max(pdf ? mtime(pdf) : 0, tex ? mtime(tex) : 0),
      get same() { return tex ? printOf("tex", tex) : html ? printOf("html", html) : printOf("pdf", pdf); },
      reports: [...reports].sort((a, b) => a - b),
      archived: Object.hasOwn(store.archived, name) && !isMain(name),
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
  return { items: (await items(store)).map((i) => ({ ...i })), jobs };
}

/* ===== career-ops' own lists ===== */

async function indexPlace() {
  const t = await core("tracker-utils.mjs");
  return { file: t.resolvePdfIndexPath(t.resolveTrackerPath(dataRoot())), root: t.resolveWorkspaceRootFor(dataRoot()), writeFileAtomic: t.writeFileAtomic };
}

/**
 * Point career-ops' list of PDFs at this job's resume, so assisted apply attaches the right
 * file. It keeps one line per PDF; when jobs share a resume the others get their line back.
 */
async function point(report, name, { html = "", sheet } = {}) {
  const [{ file, root, writeFileAtomic }, { applyManifestRow }, { withPipelineLock }, { localToday }] = await Promise.all([indexPlace(), core("generate-pdf.mjs"), core("pipeline-lock.mjs"), core("lib/local-today.mjs")]);
  const rel = (p) => path.relative(root, p).split(path.sep).join("/");
  await withPipelineLock(file, () => {
    const lines = fs.existsSync(file) ? fs.readFileSync(file, "utf8").split(/\r?\n/).filter((l) => l.trim()) : [];
    const head = lines.find((l) => l.startsWith("#")) ?? "# report\tpdf\thtml\tformat\tdate\tkind - written by generate-pdf.mjs, do not edit";
    const pdf = rel(pdfPath(name));
    const is = (l, r) => /^\d+$/.test(l.split("\t")[0]) && plain(l.split("\t")[0]) === r;
    const old = lines.find((l) => is(l, plain(report)) && l.split("\t")[1] === pdf)?.split("\t");
    const row = { reportNum: padded(report), pdf, html: html ? rel(html) : "", format: sheet ?? old?.[3] ?? "a4", date: localToday(), kind: "cv" };
    const shared = lines.filter((l) => !l.startsWith("#") && l.split("\t")[1] === pdf && !is(l, plain(report)));
    const rest = applyManifestRow(lines, row);
    const mine = rest.pop();
    for (const [r, job] of Object.entries(load().store.jobs)) {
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
 * don't count for it. Returns warnings.
 */
export async function settle({ name, template, type, report, sheet, html, isNew }) {
  change((s) => {
    s.made[name] = { template, type, at: Date.now() };
    // Left from an archived one whose files were deleted outside the app.
    delete s.archived[name];
    if (isNew) for (const job of Object.values(s.jobs)) if (job.sent?.resume === name) job.sent = { ...job.sent, resume: `${name} (deleted)` };
    if (report) s.jobs[plain(report)] = { ...s.jobs[plain(report)], resume: name };
  });
  return report ? updateLists(report, name, { sheet, html }) : [];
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

/* ===== The archive ===== */

const lower = (name) => name.toLowerCase(); // "A.pdf" and "a.pdf" are one file on Windows and macOS

/** `name`, or the next free one when an archived resume has it: that one is never written over. */
export function freeOf(name) {
  const away = new Set(Object.keys(load().store.archived).map(lower));
  if (!away.has(lower(name)) || !exists(name)) return name;
  const base = name.replace(/(_Resume)_\d+$/i, "$1").slice(0, 110);
  for (let n = 2; ; n++) if (!exists(`${base}_${n}`)) return `${base}_${n}`;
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

/** After files went to the Recycle Bin: a resume with none left is not in the archive any more. */
export function forgetArchived(files) {
  const gone = files.map((f) => path.basename(f, path.extname(f))).filter((n) => Object.hasOwn(load().store.archived, n) && !exists(n));
  if (gone.length) change((s) => { for (const n of gone) delete s.archived[n]; });
}

/* ===== What an application went out with ===== */

const SENT = new Set(["Applied", "Responded", "Assessment", "Interview", "Offer", "Hired", "Rejected"]);

/** The resume a job uses now: picked for it, named for it, made for it, else the main one. */
async function resumeOf(row, store) {
  const report = reportOf(row);
  const all = await items(store); // newest first
  const by = (name) => all.find((i) => i.name === name);
  const people = personNames();
  return by(store.jobs[report]?.resume)
    ?? people.map((p) => by(resumeName(p, row.company ?? "", row.role ?? ""))).find(Boolean)
    ?? all.find((i) => i.reports.includes(report))
    ?? people.map(by).find(Boolean);
}

/** After a status change went through (career-ops' status route, `body` is what it was sent). */
export async function noteStatus(body) {
  const row = (await readRows()).find((a) => a.n === String(body.n));
  const report = reportOf(row);
  if (!report) return;
  const { store } = load();
  const sent = store.jobs[report]?.sent;
  if (SENT.has(row.status)) {
    if (sent) return;
    const now = await resumeOf(row, store);
    if (now) change((s) => { s.jobs[report] = { ...s.jobs[report], sent: { resume: now.name, at: Date.now() } }; });
  } else if (sent && (row.status === "Evaluated" || body.undo)) {
    change((s) => { delete s.jobs[report].sent; });
  }
}

/**
 * Before a job gets another resume. An application from before Job Desk wrote these down went
 * out with the one it has now. Nobody knows when, so `at` is 0.
 */
export async function noteOld(report) {
  try {
    const job = plain(report), row = await rowFor(job), { store } = load();
    if (!SENT.has(row?.status) || store.jobs[job]?.sent) return;
    const now = await resumeOf(row, store);
    // Its own resume was deleted: it can't be put down to the main one.
    if (!now || (isMain(now.name) && /✅/.test(row.pdf ?? ""))) return;
    change((s) => { s.jobs[job] = { ...s.jobs[job], sent: { resume: now.name, at: 0 } }; });
  } catch { /* a missing note never stops a resume */ }
}

/** Before a resume goes to the Recycle Bin: these jobs were applied to with it. */
export function rememberSent({ resume, reports }) {
  if (typeof resume !== "string" || !resume || !Array.isArray(reports)) return;
  const jobs = reports.filter((r) => /^\d+$/.test(String(r))).map(plain);
  if (jobs.length) change((s) => { for (const r of jobs) if (!s.jobs[r]?.sent) s.jobs[r] = { ...s.jobs[r], sent: { resume, at: Date.now() } }; });
}
