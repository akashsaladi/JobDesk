// career-ops' question bank, interview-prep/question-bank.md. Its modes give no schema; the
// shape its own weekly-digest.mjs reads is a heading per job and a line per question:
//   ## Example Labs — ML Intern
//   - **Q:** How would you test it? Status: 🔴 Gap
// People and AI assistants write this file too, so it is read forgivingly. When Job Desk
// writes, it adds its own lines or changes one status, and every other byte stays.
import fs from "node:fs";
import path from "node:path";
import { inData } from "./interview.mjs";

const FILE = () => inData("interview-prep", "question-bank.md");
export const MARKS = { strong: "✅ Strong", solid: "🟡 Solid", gap: "🔴 Gap" };
const SIGNS = { "✅": "strong", "🟡": "solid", "🔴": "gap" };
const MARK = /(✅|🟡|🔴)\uFE0F?(\s*(?:Strong|Solid|Gap)\b)?/giu;
const INFERRED = /\[inferred\b[^\]]*\]/i;

/** One line of text, whatever was given. */
export const one = (s) => String(s ?? "").replace(/\s+/g, " ").trim();
/** The words of a text, to compare two of them without case and punctuation. "C++" stays "c++". */
export const words = (s) => (String(s ?? "").normalize("NFKC").toLowerCase().match(/[\p{L}\p{N}+#]+/gu) ?? []).join(" ");

const LITTLE = new Set("a an the is are was were be been do does did you your yours i me my we our it its this that these those of in on at to for from with by as and or not no can could would will should when where why what which who how if than then there have has had use used using give tell about explain describe difference between".split(" "));
const strongWords = (s) => new Set(words(s).split(" ").filter((w) => w && !LITTLE.has(w)));
/** The same question, maybe in slightly other words. Short ones must match word for word. */
export function alike(a, b, least = 0.85) {
  if (words(a) === words(b)) return true;
  const [x, y] = [strongWords(a), strongWords(b)];
  if (Math.min(x.size, y.size) < 3) return false;
  const shared = [...x].filter((w) => y.has(w)).length;
  return shared / (x.size + y.size - shared) >= least;
}

/** Bold taken off. "**kwargs" has no closing stars and stays. */
export const plain = (s) => s.replace(/\*\*(\S(?:.*?\S)?)\*\*/g, "$1");
/** The question itself: without its status, marks, tags, quotes and bold. */
const clean = (s) => one(plain(s.replace(/[\s(|,;\u2013\u2014-]*(?:\*\*|__)?\bStatus:.*$/i, "").replace(MARK, " ").replace(new RegExp(INFERRED.source, "gi"), " ")).replace(/\*\*\s*$/, "").replace(/\\([#*_`|])/g, "$1"))
  .replace(/^(?:[\s:\u2013\u2014-]|\.\s)+/, "").replace(/^["\u201c](.*)["\u201d]$/, "$1").trim();
const ends = (s) => /\?["'\u201d\u2019)]*$/.test(s);
/** The one mark in a line. A line with several is a legend, not a question. */
function markIn(line) {
  const all = new Set([...line.matchAll(MARK)].map((m) => SIGNS[m[1]]));
  if (all.size) return all.size === 1 ? [...all][0] : "legend";
  return /\bStatus:\**\s*(strong|solid|gap)\b/i.exec(line)?.[1].toLowerCase() ?? null;
}

const LABELLED = /^(?:\*\*|__)?(?:Q|Question)\s*\d*\s*[:.)]\s*(?:\*\*|__)?\s*(\S.*)$/i;
const LABEL = /^(?:\*\*|__)?[A-Z][\w/ ]{1,40}:/;

/** The questions of the bank, each with where it stands, and the headings (sections). */
export function parse(text) {
  const lines = text.split("\n");
  const entries = [], sections = [], open = [];
  let fence = null, comment = false, table = null, now = null;
  const start = (i, q, line, style, indent = 0) => {
    const mark = markIn(line);
    now = null;
    if (!q || q.length > 1000 || mark === "legend" || open.some((s) => /\bto ask\b/i.test(s.title))) return;
    now = { q, mark, inferred: INFERRED.test(line), notes: [], line: i, end: i, statusLine: null, style, indent, heads: open.map((s) => s.title), under: open.map((s) => s.line) };
    entries.push(now);
  };
  const detail = (i, body) => {
    now.end = i;
    const status = /^(?:\*\*|__)?Status:/i.test(body);
    if (status) { const m = markIn(body); if (m && m !== "legend") { now.mark = m; now.statusLine = i; } return; }
    if (INFERRED.test(body)) now.inferred = true;
    const note = /^(?:\*\*|__)?(?:Gap|Gap notes?|What was missing|Correct\/complete answer):(?:\*\*|__)?\s*(.+)$/i.exec(body);
    if (note) now.notes.push(one(note[1].replace(/\*\*|__/g, "")));
  };
  lines.forEach((raw, i) => {
    const line = raw.replace(/\r$/, "").replace(/^\uFEFF/, "");
    const f = /^\s*(`{3,}|~{3,})/.exec(line)?.[1][0];
    if (fence) { if (f === fence) fence = null; if (now) now.end = i; return; }
    if (f) { fence = f; return; }
    if (comment) { comment = !line.includes("-->"); return; }
    if (/^\s*<!--/.test(line)) { comment = !line.includes("-->"); return; }
    if (!line.trim()) { table = null; return; }
    const head = /^ {0,3}(#{1,6})\s+(.+?)\s*#*\s*$/.exec(line);
    if (head) {
      const q = clean(LABELLED.exec(head[2])?.[1] ?? head[2]);
      if (LABELLED.test(head[2]) || (head[1].length > 2 && ends(q))) return start(i, q, line, "block");
      while (open.length && open.at(-1).level >= head[1].length) open.pop();
      open.push({ level: head[1].length, title: head[2], line: i });
      sections.push(open.at(-1));
      now = null;
      return;
    }
    const row = /^\s*\|(.+)\|\s*$/.exec(line);
    if (row) {
      const cells = row[1].split(/(?<!\\)\|/).map((c) => c.trim());
      now = null;
      if (!table) { table = { q: cells.findIndex((c) => /question/i.test(c)), status: cells.findIndex((c) => /status|mark|rating/i.test(c)) }; return; }
      if (table.q < 0 || cells.every((c) => /^:?-+:?$/.test(c))) return;
      start(i, clean(cells[table.q] ?? ""), line, "row");
      if (now) now.cell = table.status;
      return;
    }
    const m = /^(\s*)(?:[-*+]|\d{1,3}[.)])\s+(?:\[[ xX]\]\s+)?(.*)$/.exec(line);
    const body = (m ? m[2] : line).trim(), indent = m ? m[1].length : /^\s*/.exec(line)[0].length;
    const asked = LABELLED.exec(body);
    if (asked) return start(i, clean(asked[1]), line, m ? "bullet" : "block", indent);
    if (now && (now.style === "bullet" ? indent > now.indent : !m || LABEL.test(body))) return detail(i, body);
    if (!m) { now = null; return; }
    const q = clean(body);
    if (markIn(body) || ends(q)) return start(i, q, line, "bullet", indent);
    now = null;
  });
  return { lines, entries, sections, eol: text.includes("\r\n") ? "\r" : "" };
}

export const read = () => (fs.existsSync(FILE()) ? fs.readFileSync(FILE(), "utf8") : null);

/** Save the bank whole or not at all, with a copy of how it was. */
function write(text) {
  const file = FILE();
  fs.mkdirSync(path.dirname(file), { recursive: true });
  if (fs.existsSync(file)) fs.copyFileSync(file, inData("interview-prep", "question-bank.bak.md"));
  replaceFile(file, text);
}
/** Write a file in one step, so a crash can't leave half of it. */
export function replaceFile(file, text) {
  const part = `${file}.part`;
  fs.writeFileSync(part, text, "utf8");
  // On Windows a file that is open in another program can't be replaced, but it can often be written.
  try { fs.renameSync(part, file); } catch { fs.writeFileSync(file, text, "utf8"); fs.rmSync(part, { force: true }); }
}

export const headingFor = ({ company, role } = {}) => (company ? [company, role].map((s) => one(s)).filter(Boolean).join(" — ") : "General");

/** Add questions ([{ q, inferred }]) under a heading. Gives the ones that were not there yet. */
export function add(heading, list) {
  const text = read() ?? "# Question Bank\n";
  const p = parse(text);
  const same = p.sections.filter((s) => words(s.title) === words(heading));
  const have = p.entries.filter((e) => e.under.some((l) => same.some((s) => s.line === l))).map((e) => e.q);
  const added = [], lines = [];
  for (const x of list) {
    if (have.some((q) => alike(q, x.q))) continue;
    have.push(x.q);
    added.push(x);
    lines.push(`- **Q:** ${x.q}${p.eol}`);
    // career-ops' own tag for a question worked out from the posting: nobody reported being asked it.
    if (x.inferred) lines.push(`  - Note: [inferred from JD]${p.eol}`);
  }
  if (!added.length) return added;
  if (!same.length) {
    const nl = `${p.eol}\n`;
    write(`${text}${text.endsWith("\n") ? "" : nl}${nl}## ${heading}${nl}${nl}${lines.join("\n")}\n`);
    return added;
  }
  // At the end of the section's own lines, before the next heading.
  const from = same[0].line;
  const next = p.sections.find((s) => s.line > from)?.line ?? p.lines.length;
  let at = next;
  while (at > from + 1 && !p.lines[at - 1].trim()) at--;
  const list0 = /^\s*(?:[-*+]|\d{1,3}[.)])\s|^\s+\S/.test(p.lines[at - 1]);
  const last = at === p.lines.length; // the file doesn't end with a new line
  if (last) p.lines[at - 1] += p.eol;
  p.lines.splice(at, 0, ...(list0 ? [] : [p.eol]), ...lines, ...(at === next && next < p.lines.length ? [p.eol] : []));
  write(p.lines.join("\n") + (last ? "\n" : ""));
  return added;
}

/** Change the status of a question, wherever it stands in the bank. False: there was nothing to change. */
export function setMark(question, mark) {
  const text = read();
  if (text == null) return false;
  const p = parse(text), key = words(question);
  let changed = false;
  for (const e of p.entries.filter((x) => words(x.q) === key).reverse()) {
    if (e.mark === mark) continue;
    const at = e.statusLine ?? e.line;
    const cr = p.lines[at].endsWith("\r") ? "\r" : "";
    let line = cr ? p.lines[at].slice(0, -1) : p.lines[at];
    const old = [...line.matchAll(MARK)].at(-1);
    if (old) {
      const word = old[2] || /Status:[\s*]*$/i.test(line.slice(0, old.index)) || e.statusLine != null;
      line = line.slice(0, old.index) + (word ? MARKS[mark] : MARKS[mark].split(" ")[0]) + line.slice(old.index + old[0].length);
    } else if (/\bStatus:/i.test(line)) line = line.replace(/(\bStatus:\**\s*)(?:strong|solid|gap)?/i, (_, before) => `${before.trimEnd()} ${MARKS[mark]}`);
    else if (e.style === "bullet") line = `${line.trimEnd()} Status: ${MARKS[mark]}`;
    else if (e.style === "row") {
      if (!(e.cell >= 0)) continue; // a table without a status column stays as it is
      const cells = line.split(/(?<!\\)\|/);
      cells[e.cell + 1] = ` ${MARKS[mark]} `;
      line = cells.join("|");
    } else { p.lines.splice(at + 1, 0, `- Status: ${MARKS[mark]}${p.eol}`); changed = true; continue; }
    p.lines[at] = line + cr;
    changed = true;
  }
  if (changed) write(p.lines.join("\n"));
  return changed;
}

/** Take a question out, with the lines under it. Only one written as a list item: elsewhere it isn't sure what belongs to it. */
export function remove(question) {
  const text = read();
  if (text == null) return false;
  const p = parse(text), key = words(question);
  const gone = p.entries.filter((e) => words(e.q) === key && e.style === "bullet").reverse();
  for (const e of gone) p.lines.splice(e.line, e.end - e.line + 1);
  if (gone.length) write(p.lines.join("\n"));
  return gone.length > 0;
}
