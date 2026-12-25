#!/usr/bin/env node
// Interview guides cut into sections and questions, and what is ready for an interview.
//   node scripts/test-interview-ready.mjs
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createRequire } from "node:module";

const app = path.resolve(import.meta.dirname, "..");
const home = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "job desk ready-")), "people", "asha");
process.env.CAREER_OPS_CODE_ROOT = path.join(app, "career-ops");
process.env.CAREER_OPS_ROOT = home;
fs.mkdirSync(path.join(home, "interview-prep", "sessions"), { recursive: true });
const { readGuide, split, look, handle, isGuide } = await import("../engine/interview-ready.mjs");
const { handle: plan } = await import("../engine/interview-plan.mjs");
const { handle: stories } = await import("../engine/interview-stories.mjs");
const { slug } = await import("../engine/interview.mjs");

let bad = 0;
const test = async (name, f) => { try { await f(); console.log(`ok    ${name}`); } catch (e) { bad++; console.log(`FAIL  ${name}\n${e.message}`); } };
const asks = (g) => g.questions.map((q) => q.q);
/** The pieces put together are the guide, line for line. */
const whole = (text) => {
  const g = split(text);
  return [...(g.head != null ? [g.head] : []), ...(g.head != null || g.before || !g.sections.length || g.lines[0] === "" ? [g.before] : []), ...g.sections.flatMap((s) => [s.head, ...(s.body || s !== g.sections.at(-1) ? [s.body] : [])])].join("\n").replace(/\n+/g, "\n").trim();
};

/* ===== Guides in the shapes an AI writes them ===== */
// The shape career-ops' interview-prep mode asks for.
const MODE = `# Interview Intel: Example Labs — Data Analyst Intern

**URL:** https://example.com/jobs/1
**Researched:** 2026-03-01

## Process Overview
- **Rounds:** 3 rounds, ~14 days end-to-end
- **Format:** recruiter screen → technical phone → hiring manager
- **Platform:** not stated in the invite, confirm before the call
- **Difficulty:** unknown — not enough data
- **Known quirks:** SQL is done live in a shared document, not on a whiteboard
- **Sources:** [How hard is the interview?](https://example.com/a)

## Audience Map
- **Round 1** (recruiter screen, 30 min) → \`recruiter-screen\`

### Round 2: Technical phone screen — audience: \`peer-tech\`
- **Duration:** 45 min
- **What they evaluate:** SQL joins and clear thinking
- **Reported questions:**
  - How would you find duplicate rows in a table? — [source: Glassdoor (https://example.com/g/2026-01)]
  - Explain the difference between WHERE and HAVING — [source: Blind (2025-11)]
- **How to prepare:** Write five joins by hand. Ready for more?

## Likely Questions (per audience)

### Audience: \`recruiter-screen\`

- **"Walk me through your CV / why are you looking?"** — Start with the route planner.
  1. **Headline:** you build small tools people use.
  2. Would a listener remember it?
- **Why this company** — They wrote about bus data in January.
- **Comp expectation** — Say: "I'm still learning the market, can you share the band for this role?"

### Audience: \`hiring-manager\`

- **"What would your first 90 days look like here?"** [inferred from JD]
- **Sharp questions to ask back** — tied to their blog:
  - How did the move to the new warehouse go?
  - What does the team want from an intern by June?

### Audience: \`peer-tech\`

- **Technical questions**
  - What is an index, and when does it slow things down? [inferred from JD]
  - Tell me about a time you found a mistake in your own data. [inferred from JD]
- **Reverse questions** — How do code reviews work here?

## Story Bank Mapping

| # | Audience | Likely question/topic | Best story from story-bank.md | Fit | Gap? |
|---|----------|----------------------|-------------------------------|-----|------|
| 1 | hiring-manager | Describe a time you disagreed with a teammate | Route planner | partial | |

## Technical Prep Checklist

- [ ] SQL joins — why: "asked in 3 of 5 reviews"
- [ ] Window functions — why: "in the job posting"

## Company Signals (per audience)

### To the recruiter / HR screen

- **What to lead with**: the route planner, then why bus data interests you.
- **What NOT to volunteer**: a number for pay before they give the band.

## Sources
- [Is this a good place to work?][1]

[1]: https://example.com/reviews
`;
// Every heading at the same level, questions as headings with the answer under them.
const HEADED = `# Prep guide for Example Labs

# Night before
1. Read the job posting once more.
2. Say your two best stories out loud.

# Questions they may ask

## 1. Why do you want to work here?
Because the product helps people travel.

Is that specific enough? Add one detail.

## 2. "Tell me about yourself"
- Second year student
- Built a route planner

### Which part was hardest?
The transfers.

## 3) Explain a hash map
\`\`\`python
# Is this a heading? No, a comment.
d = {}
\`\`\`

# Questions to ask them
- What does a normal week look like?

# What to wear
Clean and simple.
`;
const TABLED = `## Overview
Two calls.

## Interview questions

| # | Question | Round | Source | Strong answer |
|---|----------|-------|--------|---------------|
| 1 | How do you clean messy data? | Technical | [Glassdoor](https://example.com/g) | Name one real file you cleaned |
| 2 | Describe a project you are proud of | HR call | inferred from JD | The route planner |

## Questions for the interviewer

| Question | Why |
|---|---|
| How is success measured? | Shows interest |
`;
// No # headings at all, "Q:" and "A:" lines.
const BOLD = `**About the company**

Example Labs makes maps. Is it public? No.

**Likely questions**

Q1: What is overfitting?
A: When a model learns the noise. Want an example? Use the bus data.

**Q2: How would you explain a p-value to a friend?**
Keep it to two sentences.

**Question:** Why data and not web development?
**Answer:** Say what you enjoy.

**Good luck**

Sleep early.
`;
const HINDI = `# साक्षात्कार की तैयारी

## प्रक्रिया
- दो दौर होंगे।

## संभावित प्रश्न
1. आप हमारी कंपनी में क्यों काम करना चाहते हैं?
2. अपने किसी एक प्रोजेक्ट के बारे में बताइए, वह कठिन क्यों था?
`;
const PLAIN = "Example Labs will call you on Friday.\nBring your laptop. They like short answers.\n";
const WRAPPED = "```markdown\n# Guide\n\n## Coding round\n\n```js\n# not a heading\nconst a = 1;\n```\n\n## Tips\nBreathe.\n```\n";

await test("a guide in the mode's own shape: sections, and no words lost", () => {
  const g = readGuide(MODE);
  assert.equal(g.title, "Interview Intel: Example Labs — Data Analyst Intern");
  assert.deepEqual(g.sections.map((s) => [s.title, s.kind]), [["Process Overview", "overview"], ["Audience Map", "audience"], ["Likely Questions (per audience)", "questions"], ["Story Bank Mapping", "stories"], ["Technical Prep Checklist", "checklist"], ["Company Signals (per audience)", "signals"], ["Sources", "sources"]]);
  assert.match(g.before, /Researched/);
  assert.equal(g.refs, "[1]: https://example.com/reviews");
});
await test("its likely questions, with where each one comes from and the kind of interview", () => {
  const g = readGuide(MODE);
  assert.deepEqual(asks(g), ["How would you find duplicate rows in a table?", "Explain the difference between WHERE and HAVING", "Walk me through your CV / why are you looking?", "Why this company", "What would your first 90 days look like here?",
    "What is an index, and when does it slow things down?", "Tell me about a time you found a mistake in your own data.", "Describe a time you disagreed with a teammate"]);
  const by = Object.fromEntries(g.questions.map((q) => [q.q.slice(0, 12), q]));
  assert.deepEqual(by["How would yo"].from, { kind: "reported", name: "Glassdoor", url: "https://example.com/g/2026-01" });
  assert.equal(by["How would yo"].round, "technical");
  assert.equal(by["Explain the "].from.name, "Blind (2025-11)");
  assert.deepEqual(by["What would y"].from, { kind: "guess" });
  assert.equal(by["What would y"].round, "hiring-manager");
  assert.equal(by["Walk me thro"].from, null, "a source is never made up");
  assert.equal(by["Walk me thro"].round, "screen");
  assert.match(by["Walk me thro"].answer, /^Start with the route planner\.[\s\S]*Would a listener remember it\?/);
  assert.equal(by["Tell me abou"].story, true);
  assert.equal(by["Describe a t"].round, "hiring-manager");
});
await test("questions for the interviewer are kept apart", () => {
  assert.deepEqual(readGuide(MODE).ask.map((q) => q.q), ["How did the move to the new warehouse go?", "What does the team want from an intern by June?", "How do code reviews work here?"]);
  assert.deepEqual(readGuide(HEADED).ask.map((q) => q.q), ["What does a normal week look like?"]);
  assert.deepEqual(readGuide(TABLED).ask.map((q) => q.q), ["How is success measured?"]);
});
await test("the most important things are the guide's own words, without the unknowns", () => {
  const top = readGuide(MODE).top;
  assert.deepEqual(top.map((t) => t.label), ["Rounds", "Format", "Known quirks", "Round 2: Technical phone screen: what they evaluate", "To the recruiter / HR screen: what to lead with", "To the recruiter / HR screen: what NOT to volunteer", "Brush up first"]);
  assert.equal(top.at(-1).text, "SQL joins; Window functions");
  for (const t of top.slice(0, -1)) assert.ok(MODE.includes(t.text), t.text);
  assert.equal(top[0].section, 0);
  assert.deepEqual(readGuide(HEADED).top.map((t) => t.text), ["Read the job posting once more.", "Say your two best stories out loud."]);
});
await test("questions written as headings, with the answers under them", () => {
  const g = readGuide(HEADED);
  assert.deepEqual(g.sections.map((s) => s.title), ["Night before", "Questions they may ask", "Questions to ask them", "What to wear"]);
  assert.deepEqual(asks(g), ["Why do you want to work here?", "Tell me about yourself", "Explain a hash map"]);
  assert.match(g.questions[0].answer, /^Because the product[\s\S]*Add one detail\.$/);
  assert.match(g.questions[2].answer, /# Is this a heading\? No, a comment\./);
  assert.equal(g.sections[3].kind, null, "a section nobody knows stays as it is");
});
await test("questions in a table", () => {
  const g = readGuide(TABLED);
  assert.deepEqual(asks(g), ["How do you clean messy data?", "Describe a project you are proud of"]);
  assert.deepEqual(g.questions[0].from, { kind: "reported", name: "Glassdoor", url: "https://example.com/g" });
  assert.equal(g.questions[0].answer, "**Round:** Technical\n\n**Strong answer:** Name one real file you cleaned");
  assert.equal(g.questions[1].from.kind, "guess");
  assert.deepEqual(g.questions.map((q) => q.round), ["technical", "screen"]);
});
await test("bold lines for headings, and Q and A lines", () => {
  const g = readGuide(BOLD);
  assert.deepEqual(g.sections.map((s) => s.title), ["About the company", "Likely questions", "Good luck"]);
  assert.deepEqual(asks(g), ["What is overfitting?", "How would you explain a p-value to a friend?", "Why data and not web development?"]);
  assert.match(g.questions[0].answer, /learns the noise/);
});
await test("a guide in another language still has its sections and questions", () => {
  const g = readGuide(HINDI);
  assert.equal(g.sections.length, 2);
  assert.equal(g.questions.length, 2);
  assert.deepEqual(g.top, []);
});
await test("a guide with no headings, and one that came back inside a code block", () => {
  const g = readGuide(PLAIN);
  assert.deepEqual([g.sections, g.questions, g.top], [[], [], []]);
  assert.equal(g.before, PLAIN);
  assert.deepEqual(readGuide(WRAPPED).sections.map((s) => s.title), ["Coding round", "Tips"]);
  assert.deepEqual(readGuide("").sections, []);
});
await test("no guide loses a line when it is cut", () => {
  const flat = (s) => s.replace(/\r/g, "").replace(/\n+/g, "\n").trim();
  for (const t of [MODE, HEADED, TABLED, BOLD, HINDI, PLAIN, MODE.replace(/\n/g, "\r\n")]) assert.equal(whole(t), flat(t));
});

/* ===== What is ready ===== */
const NOW = new Date(2026, 2, 10, 12, 0);
const JOBS = [{ n: "1", company: "Acme", role: "Backend Engineer", status: "Applied" }, { n: "2", company: "Globex", role: "Analyst", status: "Interview" }, { n: "3", company: "Example Labs", role: "Data Analyst Intern", status: "Applied" }];
const labs = { company: "Example Labs", role: "Data Analyst Intern" };
const file = (rel, text) => fs.writeFileSync(path.join(home, "interview-prep", rel), text);
const turns = (source, date, qs) => `---\ncompany: ${labs.company}\nrole: "Data Analyst Intern"\nround: screen\ndate: ${date}\nsource: ${source}\n---\n\n${qs.map(([q, a], i) => `## Q${i + 1}\n**Interviewer:** ${q}\n**Candidate:** ${a}\n`).join("\n")}`;

await test("nobody to get ready for, and nothing there yet", async () => {
  assert.deepEqual(await look({ jobs: [] }, NOW), { n: null });
  assert.deepEqual(await look({ jobs: [JOBS[0]] }, NOW), { n: null });
  const r = await look({ jobs: JOBS }, NOW);
  assert.equal(r.n, "2", "the job at the interview stage");
  assert.equal(r.guide, null);
  assert.equal(r.done.guide, false);
  assert.ok(["pack", "guide"].includes(r.todo));
});
await test("the interview that comes first is the one shown, and a picked job wins", async () => {
  await plan({ action: "kit-plan-save", ...labs, plan: { rounds: [{ title: "HR call", start: "2026-03-05T10:00", minutes: 30 }, { title: "Technical", start: "2026-03-14T10:00", minutes: 60 }], sessions: [{ title: "SQL", start: "2026-03-09T18:00", minutes: 60 }, { title: "Stories", start: "2026-03-12T18:00", minutes: 60 }] } });
  const r = await look({ jobs: JOBS }, NOW);
  assert.equal(r.n, "3");
  assert.deepEqual(r.plan, { next: { title: "Technical", start: "2026-03-14T10:00" }, past: { title: "HR call", start: "2026-03-05T10:00" }, sessions: 2, left: 1 });
  assert.equal((await look({ jobs: JOBS, n: "1" }, NOW)).n, "1");
});
await test("guide, stories, practice and tests are counted from the files", async () => {
  file(`${slug(labs.company)}-${slug(labs.role)}.md`, MODE);
  await stories({ action: "kit-story-save", story: { title: "The wrong total", situation: "My report was off.", action: "I found the mistake in my own data and fixed the query.", result: "The report was right.", tags: "mistake, data" } });
  file("sessions/one.md", turns("practice", "2026-03-08", [["Why this company", "The bus data."], ["Something else?", "Yes."]]));
  file("sessions/two.md", turns("practice", "2026-03-09", [["What is an index, and when does it slow things down?", "It speeds up reads."]]));
  file("sessions/other.md", turns("practice", "2026-03-09", [["Why this company", "x"]]).replace(labs.company, "Acme"));
  file("sessions/real.md", turns("debrief", "2026-03-05", [["Tell me about yourself", "I did."]]));
  file("sessions/README.md", "# Interview Sessions\n");
  fs.mkdirSync(path.join(home, "data"), { recursive: true });
  fs.writeFileSync(path.join(home, "data", "assessments.tsv"), "2026-03-02\texample labs\t-\tHackerRank\tcoding\t-\t-\t-\tskills-test\t-\t-\t-\t-\t-\twaiting\n");
  const r = await look({ jobs: JOBS, n: "3" }, NOW);
  assert.equal(r.guide.file, "interview-prep/example-labs-data-analyst-intern.md");
  assert.deepEqual([r.questions.total, r.questions.practised], [8, 2]);
  assert.ok(!r.questions.left.includes("Why this company"));
  assert.deepEqual(r.practice, { sessions: 2, answers: 3, last: "2026-03-09" });
  assert.deepEqual(r.real, { count: 1, last: "2026-03-05" });
  assert.deepEqual([r.stories.total, r.stories.asked, r.stories.fit], [1, 2, 1]);
  assert.deepEqual(r.stories.missing, ["Describe a time you disagreed with a teammate"]);
  assert.deepEqual([r.tests.total, r.tests.waiting], [1, 1]);
});
await test("what to do next follows the time that is left", async () => {
  const at = async (d) => (await look({ jobs: JOBS, n: "3" }, d)).todo;
  assert.ok(["pack", "stories"].includes(await at(NOW)));
  assert.equal(await at(new Date(2026, 2, 13, 20, 0)), "stories", "the evening before");
  assert.equal(await at(new Date(2026, 2, 14, 10, 30)), "stories", "still in the interview");
  assert.equal(await at(new Date(2026, 2, 15, 9, 0)), "after", "it is over and not noted");
  file("sessions/real-2.md", turns("debrief", "2026-03-14", [["Why?", "So."]]));
  assert.notEqual(await at(new Date(2026, 2, 15, 9, 0)), "after");
});
await test("a guide that is gone or outside its folder is refused", async () => {
  assert.equal((await handle({ op: "guide", file: "interview-prep/example-labs-data-analyst-intern.md" })).text, MODE);
  await assert.rejects(handle({ op: "guide", file: "interview-prep/none.md" }), /no longer there/);
  await assert.rejects(handle({ op: "guide", file: "interview-prep/../cv.md" }), /bad guide file/);
});
await test("the screen finds a guide's job by the engine's rule", async () => {
  const src = fs.readFileSync(path.join(app, "src", "pages", "prep", "guide-job.ts"), "utf8");
  const { code } = createRequire(path.join(app, "package.json"))("esbuild").transformSync(src, { loader: "ts" });
  const g = await import(`data:text/javascript,${encodeURIComponent(code.replace(/^import .*$/gm, ""))}`);
  for (const s of ["Example Labs", "Crème & Co. (India) Pvt. Ltd.", "नमस्ते", "", "A very long role title that goes on and on past the sixty letters a name may have"]) assert.equal(g.slug(s), slug(s));
  for (const f of ["story-bank.md", "question-bank.md", "acme-analyst.md", "acme-analyst.2026-01-01.bak.md", "story-bank-inc-analyst.md", "acme-analyst-plan.json"]) assert.equal(g.isGuide(`interview-prep/${f}`), isGuide(f), f);
  assert.equal(g.jobOf(JOBS, "interview-prep/example-labs-data-analyst-intern.md")?.n, "3");
  assert.equal(g.jobOf(JOBS, "interview-prep/nobody-nothing.md"), undefined);
});

fs.rmSync(path.resolve(home, "..", ".."), { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
process.exitCode = bad ? 1 : 0;
