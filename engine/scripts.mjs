// Script runner: runs one of career-ops' own scripts (the .mjs files in the career-ops
// code folder) for this person and returns what it found as JSON.
//
// Only scripts listed in SCRIPTS can run, and only with the arguments their entry
// builds. There is no free-form command line: an entry turns a small input object into
// an argument list, checking every value, and throws on anything else.
//
//   SCRIPTS[name] = {
//     file     the script, relative to the career-ops code folder (CAREER_OPS_CODE_ROOT)
//     args     (input) => string[]   the checked arguments for running it as a program
//     read     optional (stdout, stderr, code) => result. Default: the JSON it prints
//     inproc   optional async (mod, input) => result. Starting Node takes about a second
//              on a slow laptop, so when the module exports what is needed the bridge
//              calls it directly. Return undefined when the exports are missing (an
//              older engine) and the script runs as a program instead.
//     timeout  ms, default 30 000
//   }
//
// A program runs on the bridge's own Node (process.execPath), in the person's data
// folder (CAREER_OPS_ROOT), with no window, and stops on cancel or timeout.
//
// Bridge message: {"id":1,"script":{"name":"keyword-match","input":{"report":"1"}}}
// Reply:          {"id":1,"status":200,"json":{...}}   or   {"id":1,"error":"..."}
import fs from "node:fs";
import path from "node:path";
import { execFile } from "node:child_process";
import { pathToFileURL } from "node:url";

const codeRoot = () => process.env.CAREER_OPS_CODE_ROOT;
const dataRoot = () => process.env.CAREER_OPS_ROOT;

/* ===== Checked inputs (entries build their arguments only from these) ===== */

/** A report number ("12") -> its file in reports/. */
export function reportFile(n) {
  const s = String(n ?? "");
  if (!/^\d{1,6}$/.test(s)) throw new Error("bad report number");
  const dir = path.join(dataRoot(), "reports");
  const want = Number(s);
  const hit = fs.existsSync(dir) && fs.readdirSync(dir).find((f) => f.endsWith(".md") && /^\d+-/.test(f) && Number(f.split("-")[0]) === want);
  if (!hit) throw new Error("This job has no fit report yet.");
  return path.join(dir, hit);
}

/** A file inside the person's data folder, with one of the given extensions. */
export function dataFile(p, exts) {
  if (typeof p !== "string" || !p || p.length > 600) throw new Error("bad file");
  const abs = path.resolve(dataRoot(), p);
  const rel = path.relative(dataRoot(), abs);
  if (rel.startsWith("..") || path.isAbsolute(rel)) throw new Error("That file is outside your data folder.");
  if (!exts.includes(path.extname(abs).toLowerCase())) throw new Error("That kind of file can't be checked.");
  if (!fs.existsSync(abs) || !fs.statSync(abs).isFile()) throw new Error("That file is missing.");
  return abs;
}

/** A short list of plain words (keywords). No commas, no option-like values. */
function wordList(v, max = 60) {
  if (v == null) return [];
  if (!Array.isArray(v) || v.length > max) throw new Error("bad word list");
  return v.map((w) => {
    if (typeof w !== "string" || !w.trim() || w.length > 80 || /[,\u0000-\u001f]/.test(w) || w.trim().startsWith("-")) throw new Error("bad word");
    return w.trim();
  });
}

function oneOf(v, list) {
  if (v == null) return null;
  if (!list.includes(v)) throw new Error("bad choice");
  return v;
}

/* ===== Shared helpers ===== */

const mods = new Map();
/** Import a career-ops module once per bridge. */
export function rootModule(file) {
  if (!mods.has(file)) mods.set(file, import(pathToFileURL(path.join(codeRoot(), file)).href));
  return mods.get(file);
}

const pdfCache = new Map();
/**
 * A PDF's text layer and its link targets, read with career-ops' own pdf.js.
 * text is what an ATS reads. clean leaves out icon-font characters: a font whose every
 * piece of text is one character (other than a separator) draws icons, not words.
 */
export function pdfText(file, { maxPages = 8 } = {}) {
  const st = fs.statSync(file);
  const key = `${file}|${st.mtimeMs}|${st.size}`;
  if (!pdfCache.has(key)) {
    if (pdfCache.size > 4) pdfCache.delete(pdfCache.keys().next().value);
    pdfCache.set(key, readPdf(file, maxPages).catch((e) => { pdfCache.delete(key); throw e; }));
  }
  return pdfCache.get(key);
}

async function readPdf(file, maxPages) {
  const { getDocument } = await rootModule("node_modules/pdfjs-dist/legacy/build/pdf.mjs");
  const task = getDocument({ data: new Uint8Array(fs.readFileSync(file)), useSystemFonts: true, stopAtErrors: true, verbosity: 0 });
  try {
    const pdf = await task.promise;
    let text = "", clean = "";
    const links = [];
    const pages = Math.min(pdf.numPages, maxPages);
    for (let i = 1; i <= pages; i++) {
      const page = await pdf.getPage(i);
      const items = (await page.getTextContent()).items.filter((it) => "str" in it);
      const icons = new Set();
      for (const f of new Set(items.map((it) => it.fontName))) {
        const own = items.filter((it) => it.fontName === f && it.str.trim());
        if (own.length && own.every((it) => [...it.str.trim()].length === 1 && !/[|•·,;:&+-]/.test(it.str.trim()))) icons.add(f);
      }
      text += items.map((it) => it.str + (it.hasEOL ? "\n" : "")).join("") + "\n\n";
      clean += items.map((it) => (icons.has(it.fontName) ? " " : it.str) + (it.hasEOL ? "\n" : "")).join("") + "\n\n";
      for (const a of await page.getAnnotations()) if (typeof a.url === "string") links.push(a.url);
      page.cleanup();
    }
    return { text: text.trim(), clean: clean.trim(), links: [...new Set(links)], pages: pdf.numPages };
  } finally {
    await task.destroy();
  }
}

/** Plain text of a resume file: HTML tags dropped, a PDF's text layer read. */
async function fileText(file) {
  const ext = path.extname(file).toLowerCase();
  if (ext === ".pdf") return (await pdfText(file)).text;
  return fs.readFileSync(file, "utf8");
}

/* ===== The allowlist ===== */

export const SCRIPTS = {
  // Which of the job's keywords a resume covers. input: { report, cv? } where cv is the
  // resume (.html or .md; a .pdf only in-process). Without cv: the main resume, cv.md.
  "keyword-match": {
    file: "keyword-match.mjs",
    args: ({ report, cv }) => [reportFile(report), "--json", ...(cv ? ["--cv", dataFile(cv, [".html", ".md"])] : [])],
    async inproc(m, { report, cv }) {
      if (typeof m.extractKeywords !== "function" || typeof m.analyzeCoverage !== "function" || typeof m.htmlToText !== "function") return;
      const reportText = fs.readFileSync(reportFile(report), "utf8");
      let keywords = m.extractKeywords(reportText);
      let keywordSource = "report";
      if (!keywords.length && m.keywordsFromJdText && m.archivedJdText) {
        keywords = m.keywordsFromJdText(m.archivedJdText(reportText, dataRoot()));
        keywordSource = "archived-jd";
      }
      if (!keywords.length) throw new Error("This job's fit report has no keyword list, so coverage can't be measured.");
      const file = cv ? dataFile(cv, [".html", ".md", ".pdf"]) : path.join(dataRoot(), "cv.md");
      const ext = path.extname(file).toLowerCase();
      const raw = await fileText(file);
      const text = ext === ".html" ? m.htmlToText(raw) : ext === ".md" && m.collapseMarkdownLinks ? m.collapseMarkdownLinks(raw) : raw;
      const extra = ext !== ".pdf" && m.cvTermsNotInJd ? m.cvTermsNotInJd(keywords, raw, { html: ext === ".html" }) : [];
      return { ...m.analyzeCoverage(keywords, text), cvTermsNotInJd: extra, keywordSource, cv: path.basename(file) };
    },
  },

  // How well an ATS can read a resume: 0-100, a grade and issues. input: { file, keywords? }.
  // file: the resume HTML; a .pdf only in-process (its text layer is what gets checked).
  "verify-ats": {
    file: "verify-ats.mjs",
    args: ({ file, keywords }) => {
      const k = wordList(keywords);
      return [dataFile(file, [".html"]), "--json", ...(k.length ? ["--keywords", k.join(",")] : [])];
    },
    async inproc(m, { file, keywords }) {
      if (typeof m.auditAts !== "function" || typeof m.isPass !== "function") return;
      const abs = dataFile(file, [".html", ".pdf"]);
      const min = m.DEFAULT_MIN_SCORE ?? 70;
      if (abs.toLowerCase().endsWith(".html")) {
        const r = m.auditAts(fs.readFileSync(abs, "utf8"), { keywords: wordList(keywords) });
        return { file: path.basename(abs), from: "html", pass: m.isPass(r, min), minScore: min, ...r };
      }
      const { text, pages } = await pdfText(abs);
      // Only what can be judged from the text an ATS reads; layout and fonts are not visible there.
      const r = m.auditAts(textAsHtml(text), { keywords: wordList(keywords) });
      r.issues = r.issues.filter((i) => i.scope !== "structural");
      r.issues.push(...pdfTextIssues(text));
      return { file: path.basename(abs), from: "pdf", pages, pass: m.isPass(r, min), minScore: min, ...r };
    },
  },

  // The main resume (cv.md and profile.yml) as plain text for application forms.
  // input: { section? } to get one section only.
  "export-ats-text": {
    file: "scripts/export-ats-text.mjs",
    args: ({ section }) => (oneOf(section, SECTIONS) ? ["--section", section] : []),
    read: (stdout) => ({ text: stdout.trim() }),
    async inproc(m, { section }) {
      if (typeof m.loadProfile !== "function" || typeof m.formatAtsText !== "function") return;
      return { text: m.formatAtsText(m.loadProfile(), { section: oneOf(section, SECTIONS) ?? undefined }) };
    },
  },

  // Claims in a document that cv.md and article-digest.md don't back up.
  // input: { file, plans? }. file: .html .md .tex (a .pdf in-process). In-process only:
  // text instead of file, and plans, the candidate's own answers a letter was written from.
  "verify-cv-facts": {
    file: "verify-cv-facts.mjs",
    args: ({ file }) => [dataFile(file, [".html", ".md", ".tex"]), "--json"],
    async inproc(m, { file, text, plans }) {
      if (typeof m.verifyFacts !== "function") return;
      const body = typeof text === "string" && !file ? text : await fileText(dataFile(file, [".html", ".md", ".tex", ".pdf"]));
      const planTexts = Array.isArray(plans) ? plans.filter((p) => typeof p === "string").slice(0, 10) : [];
      return m.verifyFacts(body, planTexts.length ? { planTexts } : {});
    },
  },
};
const SECTIONS = ["personal", "summary", "skills", "experience", "education", "certifications", "projects"];

/* ===== PDF text helpers for the ATS check ===== */

const esc = (s) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
/** The PDF's text as simple HTML, so career-ops' ATS check can read it. Short lines are headings. */
export function textAsHtml(text) {
  const lines = text.split(/\n/).map((l) => l.replace(/\s+/g, " ").trim()).filter(Boolean);
  const heading = (l) => l.length <= 40 && l.split(" ").length <= 5 && !/[\d.,;:|@()]/.test(l);
  const body = lines.map((l) => (heading(l) ? `<h2>${esc(l)}</h2>` : `<p>${esc(l)}</p>`)).join("\n");
  return `<!DOCTYPE html><html><head><meta charset="utf-8"></head><body>\n${body}\n</body></html>`;
}

export const ICONISH = /(?<=^|\s)(?![àáèéìíòóùúâêîôûçñ\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}])[^\x00-\x9F\u2013\u2014\u2022\u00B7\u2018\u2019\u201C\u201D\u2026\u00A9\u00AE\u00B0](?=\s|$)/gmu;
/** Characters with no readable meaning: private-use icons, control codes, the replacement mark. */
export const UNREADABLE = /[\u0080-\u009F\uE000-\uF8FF\uFFFD]/g;
/** Characters in a PDF's text layer that an ATS reads wrongly. */
export function pdfTextIssues(text) {
  const issues = [];
  const add = (id, severity, message) => issues.push({ id, scope: "content", severity, message });
  if (/[\uFB00-\uFB06]/.test(text)) add("pdf-ligatures", "warning", "Some letter pairs (like fi or fl) are stored as one symbol, so an ATS may misread words that contain them.");
  if (/[\u0080-\u009F\uE000-\uF8FF\uFFFD]/.test(text)) add("pdf-unreadable", "warning", "The PDF has symbols with no readable meaning, which an ATS sees as junk characters.");
  // Icons from an icon font come out as one stray character between spaces. Real
  // one-letter words (French "à") and CJK characters are left alone.
  const stray = [...new Set((text.match(ICONISH) ?? []))];
  if (stray.length) add("pdf-icons", "warning", `Icons come out as stray characters (${stray.slice(0, 6).join(" ")}) when an ATS reads the PDF. Plain words like "GitHub:" read better.`);
  return issues;
}

/* ===== Running ===== */

/** Run a listed script and return its JSON. */
export async function runScript(name, input = {}, { signal } = {}) {
  const spec = Object.hasOwn(SCRIPTS, name) ? SCRIPTS[name] : null;
  if (!spec) throw new Error(`not allowed: ${name}`);
  const file = path.join(codeRoot(), spec.file);
  if (!fs.existsSync(file)) throw new Error(`This engine has no ${spec.file}. Update Job Desk.`);
  const timeout = spec.timeout ?? 30_000;
  const args = input && typeof input === "object" ? input : {};
  if (spec.inproc) {
    const r = await within(spec.inproc(await rootModule(spec.file), args), timeout, signal);
    if (r !== undefined) return r;
  }
  const { stdout, stderr, code } = await spawnNode(file, spec.args(args), timeout, signal);
  return (spec.read ?? readJson)(stdout, stderr, code);
}

function within(promise, ms, signal) {
  return new Promise((resolve, reject) => {
    const t = setTimeout(() => reject(new Error("The check took too long.")), ms);
    signal?.addEventListener("abort", () => reject(new Error("Stopped.")), { once: true });
    promise.then(resolve, reject).finally(() => clearTimeout(t));
  });
}

function spawnNode(file, argv, timeout, signal) {
  return new Promise((resolve, reject) => {
    execFile(process.execPath, [file, ...argv], {
      cwd: dataRoot(), env: process.env, timeout, signal, windowsHide: true, maxBuffer: 8 << 20,
    }, (err, stdout, stderr) => {
      if (err && (err.killed || err.name === "AbortError" || typeof err.code !== "number")) {
        return reject(new Error(signal?.aborted ? "Stopped." : err.killed ? "The check took too long." : err.message));
      }
      resolve({ stdout: String(stdout), stderr: String(stderr), code: err ? err.code : 0 });
    });
  });
}

/** The JSON a script printed. Many exit 1 on a failed check but still print it. */
function readJson(stdout, stderr) {
  const start = stdout.search(/[{[]/);
  if (start >= 0) { try { return JSON.parse(stdout.slice(start)); } catch { /* below */ } }
  const why = stderr.trim().split(/\r?\n/).filter(Boolean).pop();
  throw new Error(why || "The check gave no answer.");
}

/** Bridge entry: {id, script:{name, input}}. */
export async function handle(msg, out, running) {
  const { id, script = {} } = msg;
  const ac = new AbortController();
  running.set(id, { abort: ac });
  try {
    out({ id, status: 200, json: (await runScript(script.name, script.input, { signal: ac.signal })) ?? null });
  } catch (e) {
    out({ id, error: e instanceof Error ? e.message : String(e) });
  } finally {
    running.delete(id);
  }
}
