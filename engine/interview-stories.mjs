// Story bank: the person's STAR stories in interview-prep/story-bank.md, in the
// block format of career-ops' templates/story-bank.template.md, read with its own
// lib/story-bank.mjs, and matched to questions with match-star.mjs's scoring.
import fs from "node:fs";
import path from "node:path";
import { core, codeRoot, inData, safeReport, slug, today } from "./interview.mjs";

const BANK = () => inData("interview-prep", "story-bank.md");
const FIELDS = [
  ["source", "Source"], ["situation", "S (Situation)"], ["task", "T (Task)"], ["action", "A (Action)"],
  ["result", "R (Result)"], ["reflection", "Reflection"], ["tags", "Best for questions about"],
];
// Labels Job Desk writes itself; any other `**Label:** value` line in a story is kept as it is.
const OWN = /^\s*(?:[-*+>]\s+)?\*\*(Source|S \(Situation\)|Situation|T \(Task\)|Task|A \(Action\)|Action|R \(Result\)|Result|Reflection|Best for questions about|Provenance):\*\*/;
const PROVENANCE = /^\s*(?:[-*+>]\s+)?\*\*Provenance:\*\*[ \t]*(.*)$/m;

// The fields whose figures need a provenance marker (Source names a report, not a claim).
const STORY_TEXT = ["situation", "task", "action", "result", "reflection", "tags"];
const one = (s) => String(s ?? "").replace(/\s*[\r\n]+\s*/g, " ").trim();
const figures = (s) => (String(s).match(/\d[\d.,]*/g) ?? []).join(" ");

function read() {
  const file = BANK();
  if (!fs.existsSync(file)) return null;
  const text = fs.readFileSync(file, "utf8");
  return { text, eol: text.includes("\r\n") ? "\r\n" : "\n", lines: text.split(/\r?\n/) };
}

/** Where a story's block ends (exclusive, 0-based): the next story, a #/## heading or a table. */
function blockEnd(lines, start, nextHeading) {
  let end = nextHeading ?? lines.length;
  for (let i = start + 1; i < end; i++) if (/^#{1,2}\s/.test(lines[i]) || /^\s*\|.*\|\s*$/.test(lines[i])) { end = i; break; }
  while (end > start + 1 && !lines[end - 1].trim()) end--;
  return end;
}

async function parse(bank) {
  const { splitStoryBlocks, getField, isValidStory, STORY_FIELDS } = await core("lib/story-bank.mjs");
  const { blocks, tableRows } = splitStoryBlocks(bank.text);
  const stories = blocks.map((b) => {
    const s = { line: b.line, title: b.title, theme: b.theme, valid: isValidStory(b), provenance: PROVENANCE.exec(b.body)?.[1].trim() || null };
    for (const [k] of FIELDS) s[k] = getField(b.body, STORY_FIELDS[k]);
    return s;
  });
  return { stories, unreadable: tableRows.length };
}

async function list() {
  const bank = read();
  if (!bank) return { exists: false, stories: [], unreadable: 0 };
  return { exists: true, ...(await parse(bank)) };
}

/** The story at `line` must still be the one the person opened. */
async function locate(bank, line, title) {
  const { stories } = await parse(bank);
  const i = stories.findIndex((s) => s.line === line);
  if (i < 0 || stories[i].title !== title) throw new Error("Your stories changed since this screen loaded. Reload and try again.");
  const start = line - 1;
  return { story: stories[i], start, end: blockEnd(bank.lines, start, stories[i + 1] ? stories[i + 1].line - 1 : undefined) };
}

function write(bank, lines) {
  const file = BANK();
  if (bank) fs.copyFileSync(file, inData("interview-prep", "story-bank.bak.md"));
  fs.writeFileSync(file, lines.join(bank?.eol ?? "\n").replace(/\s*$/, "") + (bank?.eol ?? "\n"), "utf8");
}

async function save(a) {
  const s = a.story ?? {};
  const title = one(s.title).replace(/^#+\s*/, "").replace(/^\[[^\]]*\]\s*/, "");
  const theme = one(s.theme).replace(/[[\]]/g, "");
  if (!title) throw new Error("Give the story a short title.");
  if (!one(s.action)) throw new Error("Write what you did (the Action). A story needs it.");
  const bank = read();
  const old = bank && a.line ? await locate(bank, a.line, a.title) : null;

  const block = [`### ${theme ? `[${theme}] ` : ""}${title}`];
  for (const [k, label] of FIELDS) if (one(s[k])) block.push(`**${label}:** ${one(s[k])}`);
  // Keep lines Job Desk doesn't manage (other labels the person or a mode added).
  if (old) for (const l of bank.lines.slice(old.start + 1, old.end)) if (/^\s*(?:[-*+>]\s+)?\*\*[^*]+:\*\*/.test(l) && !OWN.test(l)) block.push(l.trim());
  // The person wrote these figures, so they vouch for them (or say they can't):
  // career-ops' provenance rule decides whether modes may repeat a figure as fact.
  const nums = figures(STORY_TEXT.map((k) => one(s[k])).join(" ") + " " + title);
  if (nums) {
    const prev = old?.story.provenance ?? "";
    const same = old && figures(STORY_TEXT.map((k) => old.story[k]).join(" ") + " " + old.story.title) === nums;
    if (a.figures === "unsure") block.push("**Provenance:** user-cannot-confirm");
    else if (same && /^(source: cv\.md|user-stated \d{4}-\d{2}-\d{2})$/.test(prev)) block.push(`**Provenance:** ${prev}`);
    else block.push(`**Provenance:** user-stated ${today()}`);
  }

  let lines;
  if (old) {
    lines = [...bank.lines.slice(0, old.start), ...block, ...bank.lines.slice(old.end)];
  } else {
    const base = bank ? bank.lines : starter();
    lines = [...base.slice(0, lastText(base) + 1), "", ...block, ""];
  }
  fs.mkdirSync(path.dirname(BANK()), { recursive: true });
  write(bank, lines);
  return { saved: true, title };
}

const lastText = (lines) => { let i = lines.length - 1; while (i >= 0 && !lines[i].trim()) i--; return i; };

/** A new bank starts from career-ops' template, which explains the format. */
function starter() {
  const t = path.join(codeRoot(), "templates", "story-bank.template.md");
  const text = fs.existsSync(t) ? fs.readFileSync(t, "utf8") : "# Story Bank — Master STAR+R Stories\n\n## Stories\n";
  return text.split(/\r?\n/);
}

async function remove(a) {
  const bank = read();
  if (!bank) throw new Error("There are no stories to remove.");
  const { start, end } = await locate(bank, a.line, a.title);
  let stop = end;
  while (stop < bank.lines.length && !bank.lines[stop].trim()) stop++;
  write(bank, [...bank.lines.slice(0, start), ...bank.lines.slice(stop)]);
  return { removed: true };
}

// Common questions, used when the job has no prep guide yet. Picked so a first job,
// a class project or an internship can answer them too.
const COMMON = [
  "Tell me about a time you worked in a team to deliver something difficult.",
  "Describe a time something you built or organised didn't work. What did you do?",
  "Tell me about a time you had to learn something new quickly.",
  "Tell me about a time you disagreed with someone. How did you handle it?",
  "Tell me about a time you solved a problem that wasn't yours to solve.",
  "Tell me about a time you worked under a tight deadline.",
  "Tell me about a time you simplified something complex.",
  "What project are you most proud of, and why?",
];

/** Questions a prep guide lists: lines that end in a question mark. */
function guideQuestions(text) {
  const out = [];
  for (const raw of text.split(/\r?\n/)) {
    const q = raw.replace(/^\s*(?:[-*+>]|\d+[.)])\s*/, "").replace(/\*\*|__|`/g, "").replace(/\s*\[[^\]]*\]\s*$/, "").replace(/^["“']|["”']$/g, "").trim();
    if (!q.endsWith("?") || q.length < 15 || q.length > 220 || /^(#|\|)/.test(q)) continue;
    if (!out.includes(q)) out.push(q);
  }
  // Story questions first ("tell me about a time…"), then the rest.
  const story = (q) => /time you|tell me about|describe a|example of|walk me through|how did you/i.test(q);
  return [...out.filter(story), ...out.filter((q) => !story(q))].slice(0, 10);
}

async function match(a) {
  const bank = read();
  const { parseStories } = await core("lib/story-bank.mjs");
  const { tokenize, score } = await core("match-star.mjs");
  const stories = bank ? parseStories(bank.text) : [];
  let questions, from;
  if (one(a.question)) { questions = [one(a.question)]; from = "you"; }
  else {
    const guide = a.company && a.role ? inData("interview-prep", `${slug(a.company)}-${slug(a.role)}.md`) : null;
    const found = guide && fs.existsSync(guide) ? guideQuestions(fs.readFileSync(guide, "utf8")) : [];
    questions = found.length ? found : COMMON;
    from = found.length ? "guide" : "common";
  }
  const report = safeReport(a.report);
  const jd = report && fs.existsSync(inData(report)) ? tokenize(fs.readFileSync(inData(report), "utf8")) : [];
  const totals = new Map();
  const rows = questions.map((q) => {
    const qt = tokenize(q);
    // The question decides; the job posting only breaks ties (it boosts every question alike).
    const ranked = stories.map((s) => ({ line: s.line, title: s.title, score: score(s, qt, []), jd: jd.length ? score(s, [], jd) : 0 }))
      .filter((r) => r.score > 0).sort((x, y) => y.score - x.score || y.jd - x.jd).slice(0, 2)
      .map(({ jd: _, ...r }) => r);
    for (const r of ranked) totals.set(r.line, (totals.get(r.line) ?? 0) + r.score);
    return { q, matches: ranked };
  });
  const best = [...totals.entries()].sort((x, y) => y[1] - x[1]).slice(0, 3)
    .map(([line, total]) => ({ line, title: stories.find((s) => s.line === line)?.title ?? "", total }));
  return { from, stories: stories.length, questions: rows, best };
}

export async function handle(a) {
  if (a.action === "kit-stories") return list();
  if (a.action === "kit-story-save") return save(a);
  if (a.action === "kit-story-delete") return remove(a);
  if (a.action === "kit-match") return match(a);
  throw new Error("unknown story action");
}
