// Online-test log: coding and aptitude tests in data/assessments.tsv, the
// append-only log career-ops' assessment-log.mjs keeps. Rows are built with its
// own buildRow, so `node assessment-log.mjs --summary` reads what Job Desk writes.
import fs from "node:fs";
import path from "node:path";
import { core, inData, today } from "./interview.mjs";

const LOG = () => inData("data", "assessments.tsv");
// assessment-log.mjs writes this header on first use (its constant is not exported).
const HEADER = [
  "# assessments.tsv — append-only skills-assessment log (user layer). Never rewrite rows.",
  "# {YYYY-MM-DD}\\t{company}\\t{report#|-}\\t{platform}\\t{subject}\\t{threshold%|-}\\t{score%|-}\\t{stale_note}",
  "# optional trailing cells: \\t{kind}\\t{deadline}\\t{deliverable}\\t{requirements_url}\\t{submitted_at}\\t{proof}  (kind: skills-test|take-home)",
].join("\n");
const RESULTS = ["waiting", "cleared", "not-cleared"];

const keyOf = (r) => JSON.stringify([r.date, r.company, r.platform, r.subject].map((v) => String(v ?? "").trim().toLowerCase()));

function isDate(v) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(v ?? ""));
  if (!m) return false;
  const d = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3]));
  return d.getUTCFullYear() === +m[1] && d.getUTCMonth() === +m[2] - 1 && d.getUTCDate() === +m[3];
}

/** Every field is one cell on one line: refuse tabs and line breaks in plain words. */
function clean(fields) {
  const names = { company: "The company", platform: "The platform", subject: "The test type", report: "The report number", score: "The score", threshold: "The pass mark", result: "The result" };
  const out = {};
  for (const [k, v] of Object.entries(fields)) {
    const s = String(v ?? "").trim();
    if (/[\t\r\n]/.test(s)) throw new Error(`${names[k] ?? k} must be on one line.`);
    out[k] = s;
  }
  return out;
}

function checkPct(v, what, parsePct) {
  if (!v) return;
  const n = parsePct(v);
  if (n === null || n < 0 || n > 100) throw new Error(`${what} should be a number from 0 to 100.`);
}

/** Each kept line with its parsed row (career-ops' parser) and Job Desk's result word. */
async function readRows() {
  const { parseAssessments } = await core("assessment-log.mjs");
  const file = LOG();
  if (!fs.existsSync(file)) return { exists: false, text: "", rows: [] };
  const text = fs.readFileSync(file, "utf8");
  const rows = [];
  for (const line of text.split(/\r?\n/)) {
    const t = line.trim();
    if (!t || t.startsWith("#")) continue;
    const row = parseAssessments(t).rows[0];
    if (!row || row.kind === "take-home") continue;
    const extra = t.split("\t")[14]?.trim().toLowerCase() ?? "";
    rows.push({ ...row, result: RESULTS.includes(extra) ? extra : null });
  }
  return { exists: true, text, rows };
}

/** One test per date + company + platform + subject; a later non-empty value wins. */
function fold(rows) {
  const by = new Map();
  for (const r of rows) {
    const key = keyOf(r);
    const prev = by.get(key);
    if (!prev) { by.set(key, { key, date: r.date, company: r.company, reportNum: r.reportNum, platform: r.platform, subject: r.subject, score: r.score, threshold: r.threshold, result: r.result }); continue; }
    for (const f of ["reportNum", "score", "threshold", "result"]) if (r[f] !== null && r[f] !== undefined) prev[f] = r[f];
  }
  return [...by.values()].sort((a, b) => b.date.localeCompare(a.date));
}

async function append(fields, date) {
  const { buildRow, parsePct } = await core("assessment-log.mjs");
  const f = clean(fields);
  if (!isDate(date)) throw new Error("Pick the date of the test.");
  if (!f.company) throw new Error("Enter the company.");
  if (!f.platform) throw new Error("Enter the platform the test is on.");
  if (!f.subject) throw new Error("Pick the type of test.");
  if (f.report && !/^\d{1,5}$/.test(f.report)) throw new Error("The report number should be digits only.");
  checkPct(f.score, "The score", parsePct);
  checkPct(f.threshold, "The pass mark", parsePct);
  if (f.result && !RESULTS.includes(f.result)) throw new Error("The result should be waiting, cleared or not cleared.");
  let row;
  try {
    row = buildRow({ company: f.company, report: f.report, platform: f.platform, subject: f.subject, score: f.score, threshold: f.threshold }, date);
  } catch (e) {
    throw new Error(`Could not note this test: ${String(e instanceof Error ? e.message : e).replace(/--/g, "")}`);
  }
  // The result word is a 15th cell, after the 14 standard ones (kind and five empty
  // take-home cells). career-ops' parser reads only the first 14, so its tools still read the row.
  if (f.result) row = [row, "skills-test", "-", "-", "-", "-", "-", f.result].join("\t");
  const file = LOG();
  fs.mkdirSync(path.dirname(file), { recursive: true });
  let prefix = "", eol = "\n";
  if (fs.existsSync(file)) {
    const text = fs.readFileSync(file, "utf8");
    if (text.includes("\r\n")) eol = "\r\n";
    prefix = text === "" || text.endsWith("\n") ? "" : eol;
  } else {
    prefix = HEADER + "\n";
  }
  fs.appendFileSync(file, prefix + row + eol, "utf8");
  return row;
}

async function find(key) {
  const { rows } = await readRows();
  const test = fold(rows).find((t) => t.key === key);
  if (!test) throw new Error("That test is no longer in your log. Reload and try again.");
  return test;
}

export async function handle(a) {
  if (a.action === "kit-tests") {
    const { exists, rows } = await readRows();
    return { exists, file: "data/assessments.tsv", tests: fold(rows) };
  }
  if (a.action === "kit-test-add") {
    await append({ company: a.company, report: a.report, platform: a.platform, subject: a.subject, score: a.score, threshold: a.threshold, result: a.result }, String(a.date ?? "").trim());
    return { added: true };
  }
  if (a.action === "kit-test-result") {
    // The log is append-only: an update is a new row for the same test, and the newest value wins.
    const t = await find(a.key);
    await append({
      company: t.company, report: t.reportNum ?? "", platform: t.platform, subject: t.subject,
      score: a.score ?? (t.score ?? ""), threshold: a.threshold ?? (t.threshold ?? ""), result: a.result,
    }, t.date);
    return { updated: true };
  }
  if (a.action === "kit-test-remove") {
    // The one rewrite: the test's rows are commented out, not deleted, so nothing is lost
    // and career-ops' readers (which skip # lines) no longer count it.
    const t = await find(a.key);
    const { parseAssessments } = await core("assessment-log.mjs");
    const file = LOG();
    const text = fs.readFileSync(file, "utf8");
    const eol = text.includes("\r\n") ? "\r\n" : "\n";
    let removed = 0;
    const lines = text.split(/\r?\n/).map((line) => {
      const s = line.trim();
      if (!s || s.startsWith("#")) return line;
      const row = parseAssessments(s).rows[0];
      if (!row || row.kind === "take-home" || keyOf(row) !== t.key) return line;
      removed++;
      return `# removed ${today()}: ${line}`;
    });
    fs.writeFileSync(file, lines.join(eol), "utf8");
    return { removed };
  }
  throw new Error("unknown test action");
}
