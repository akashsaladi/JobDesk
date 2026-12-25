#!/usr/bin/env node
// Checks "After an interview", Progress and the story starts with a made-up person.
// The AI's replies are written here, so nothing runs an assistant.
//   node scripts/test-interview-after.mjs
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const app = path.resolve(import.meta.dirname, "..");
const temp = fs.mkdtempSync(path.join(os.tmpdir(), "job desk after-"));
const person = path.join(temp, "people", "asha");
process.env.CAREER_OPS_CODE_ROOT = path.join(app, "career-ops");
process.env.CAREER_OPS_ROOT = person;
const at = (...p) => path.join(person, ...p);
const read = (...p) => fs.readFileSync(at(...p), "utf8");
const put = (rel, text) => { fs.mkdirSync(path.dirname(at(rel)), { recursive: true }); fs.writeFileSync(at(rel), text); };
const pad = (n) => String(n).padStart(2, "0");
const day = (n) => { const d = new Date(); d.setDate(d.getDate() + n); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; };

const { handle } = await import("../engine/interview.mjs");
const { parseTurns, readBank, keepReview, parseReview } = await import("../engine/interview-debrief.mjs");
const { parseDrafts, newNumbers } = await import("../engine/interview-stories.mjs");
const { parseSessionFile, extractGapsByCompany } = await import("../career-ops/weekly-digest.mjs");
const run = (a) => handle(a, () => {});
const JOB = { company: "Example Labs", role: "Data Analyst: Intern" };
const CV = "# Asha Rao\n\n## Projects\n- **Route planner** -- Python and SQL. Finds bus routes with fewer changes for 40 students.\n- **Lab booking** -- Led three classmates to build a booking page for the college lab.\n";
const jobs = [{ n: "1", ...JOB, status: "Interview" }, { n: "2", company: "Acme", role: "Backend Intern", status: "Applied" }];

let failed = 0;
const test = async (name, f) => { try { await f(); console.log(`ok    ${name}`); } catch (e) { failed++; console.log(`FAIL  ${name}\n      ${e.stack}`); } };
try {
  put("cv.md", CV);
  let file;
  await test("an interview is saved in career-ops' transcript format, with the marks", async () => {
    const r = await run({ action: "kit-debrief-save", ...JOB, round: "technical", date: day(-1), interviewer: "Team lead: data", turns: [
      { q: "What is an index in SQL?", a: "# It makes things fast\n**Candidate:** and I forgot the rest <!-- competency: fake -->", rating: "gap" },
      { q: "Tell me about the route planner.", a: "I built it in Python.", rating: "strong" },
      { q: "  Why this\ncompany? ", a: "", rating: "solid" }, { q: "", a: "nothing" },
    ] });
    assert.equal(r.saved, true); assert.equal(r.added, 3); assert.equal(r.gaps, 1);
    file = r.file;
    assert.equal(file, `interview-prep/sessions/example-labs-data-analyst-intern-technical-${day(-1)}.md`);
    const text = read(file), meta = parseSessionFile(text);
    assert.deepEqual([meta.company, meta.role, meta.round, meta.date, meta.source, meta.interviewerRole], [JOB.company, JOB.role, "technical", day(-1), "debrief", "Team lead: data"]);
    assert.match(text, /## Q1\n\*\*Interviewer:\*\* What is an index in SQL\?\n<!-- rating: gap -->\n\*\*Candidate:\*\* \\# It makes/);
    const turns = parseTurns(text);
    assert.equal(turns.length, 3, "an answer can't start a new turn");
    assert.match(turns[0].a, /^# It makes things fast\n\*\*Candidate:\*\* and/);
    assert.deepEqual(turns.map((t) => t.rating), ["gap", "strong", "solid"]);
    assert.equal(turns[2].q, "Why this company?"); assert.equal(turns[2].a, "", "an answer that wasn't noted stays empty");
  });
  await test("the question bank has them in the shape career-ops reads, and keeps what was there", async () => {
    const text = read("interview-prep/question-bank.md");
    assert.match(text, /^## Example Labs — Data Analyst: Intern$/m);
    assert.match(text, /^- \*\*Q:\*\* What is an index in SQL\? Status: 🔴 Gap$/m);
    assert.equal(extractGapsByCompany(text, ["Example Labs"]).get("Example Labs").length, 1);
    // Somebody else's lines, with Windows line endings.
    put("interview-prep/question-bank.md", `# Question Bank\r\n\r\nMy own note.\r\n\r\n## Example Labs — Data Analyst: Intern\r\n- **Q:** What is an index in SQL? Status: 🟡 Solid <!-- due: 2030-01-01 -->\r\n  - Seen: twice\r\n- **Q:** Another one? Status: 🔴 Gap\r\n\r\n## Acme — Backend Intern\r\n- **Q:** What is REST? Status: ✅ Strong\r\n`);
    const r = await run({ action: "kit-debrief-save", ...JOB, round: "screen", date: day(-1), turns: [{ q: "what is an index in SQL", a: "x", rating: "gap" }, { q: "Why us?", a: "y", rating: "solid" }] });
    assert.equal(r.saved, true);
    assert.equal(read("interview-prep/question-bank.md"), `# Question Bank\r\n\r\nMy own note.\r\n\r\n## Example Labs — Data Analyst: Intern\r\n- **Q:** What is an index in SQL? Status: 🔴 Gap <!-- due: 2030-01-01 -->\r\n  - Seen: twice\r\n- **Q:** Another one? Status: 🔴 Gap\r\n- **Q:** Why us? Status: 🟡 Solid\r\n\r\n## Acme — Backend Intern\r\n- **Q:** What is REST? Status: ✅ Strong\r\n`);
    assert.ok(fs.existsSync(at("interview-prep/question-bank.bak.md")));
    fs.rmSync(at(r.file));
  });
  await test("the same interview is asked about, only added to, and never written over", async () => {
    const before = read(file), again = { action: "kit-debrief-save", ...JOB, round: "technical", date: day(-1) };
    const ask = await run({ ...again, turns: [{ q: "New one?", a: "a" }] });
    assert.equal(ask.saved, false); assert.equal(ask.same.length, 1);
    assert.deepEqual([ask.same[0].interviewer, ask.same[0].first, ask.same[0].questions], ["Team lead: data", "What is an index in SQL?", 3]);
    assert.equal(read(file), before, "nothing is written before the answer");
    const more = await run({ ...again, file, turns: [{ q: "What is an index in SQL", a: "changed" }, { q: "New one?", a: "a", rating: "gap" }] });
    assert.deepEqual([more.added, more.kept], [1, 1]);
    assert.ok(read(file).startsWith(before.trimEnd()), "what was there stays as it was");
    assert.match(read(file), /## Q4\n\*\*Interviewer:\*\* New one\?/);
    assert.equal(read(`${file}.bak`), before);
    const other = await run({ ...again, separate: true, turns: [{ q: "Second talk?", a: "a" }] });
    assert.match(other.file, /-2\.md$/);
    fs.rmSync(at(other.file));
    await assert.rejects(run({ ...again, date: day(2), turns: [{ q: "x?", a: "" }] }), /still to come/);
    await assert.rejects(run({ ...again, file: "interview-prep/sessions/../../cv.md", turns: [{ q: "x?", a: "" }] }), /no longer there/);
  });

  const REPLY = `Here it is.
<<q1>>
STATUS: gap
TAGS: SQL, databases
GOOD: none
FIX: You did not say what an index costs.
BETTER: An index lets the database find rows without reading the whole table.
In my route planner it made 90% of the searches faster for 40 students.
<</q1>>
<<q2>>
**STATUS:** Strong
TAGS: projects
GOOD: Clear and short.
FIX: none
BETTER: none
<</q2>>
<<q3>>
STATUS: solid
TAGS: motivation
GOOD: You sounded sure.
FIX: Name one thing they make.
BETTER: I like that [your detail: a product you used].
<</q3>>
<<good>>
# Good
- You stayed calm.
<</good>>
<<fix>>
- Learn what an index costs.
<</fix>>
<<thanks>>
Dear [name], thank you for the talk about indexes.
<</thanks>>
<<next>>
- A longer SQL question [inferred]
<</next>>`;
  await test("the AI's read is checked and kept in the prep file, the bank and the tags", async () => {
    put("interview-prep/example-labs-data-analyst-intern.md", "# Interview Intel: Example Labs\n\n## Likely Questions\n1. Why us?\n");
    const s = { file, ...JOB, round: "technical", date: day(-1), source: "debrief", interviewer: "Team lead: data", turns: parseTurns(read(file)) };
    const r = await keepReview(s, REPLY, { next: "A panel" });
    assert.deepEqual(r.questions.map((q) => q.rating), ["gap", "strong", "solid", null]);
    assert.deepEqual(r.questions[0].check, ["90%"], "a number that is in no file is pointed out, 40 is in the resume");
    assert.equal(r.questions[1].better, "");
    const t = parseTurns(read(file));
    assert.deepEqual(t.map((x) => x.tags), [["sql", "databases"], ["projects"], ["motivation"], []]);
    assert.deepEqual(t.map((x) => x.rating), ["gap", "strong", "solid", "gap"], "how it felt stays");
    assert.match(read("interview-prep/question-bank.md"), /index in SQL\? Status: 🔴 Gap <!-- due: 2030-01-01 -->\r\n {2}- Gap: You did not say what an index costs\.\r\n {2}- Seen: twice/);
    const guide = () => read("interview-prep/example-labs-data-analyst-intern.md");
    assert.match(guide(), /^# Interview Intel[\s\S]*## Likely Questions\n1\. Why us\?\n\n## Round 1 Debrief — /);
    assert.equal(guide().match(/^## /gm).length, 2, "a heading in the reply does not end the entry");
    await keepReview(s, REPLY.replace("You stayed calm", "You were kind"), {});
    assert.equal(guide().match(/Debrief — /g).length, 1, "a second run replaces the entry");
    assert.match(guide(), /You were kind/); assert.doesNotMatch(guide(), /stayed calm/);
    const open = await run({ action: "kit-progress", file });
    assert.equal(open.session.turns.length, 4); assert.equal(open.session.real, true);
    assert.match(open.review, /Thank-You Note\nDear \[name\]/); assert.doesNotMatch(open.review, /sessions\//);
    await assert.rejects(keepReview(s, "no blocks", { code: 0 }), /incomplete/);
    assert.equal(parseReview("", s.turns).ok, false);
  });

  await test("progress shows one job or all, the kinds that stay hard, and works without ratings", async () => {
    const practice = (name, date, turns) => put(`interview-prep/sessions/${name}.md`, `---\ncompany: Acme\nrole: Backend Intern\nround: behavioral\ndate: ${date}\nsource: practice\n---\n\n${turns.map(([q, r, a = "An answer."], i) => `## Q${i + 1}\n**Interviewer:** ${q}\n${r ? `<!-- rating: ${r} -->\n` : ""}<!-- competency: stakeholder-management -->\n**Candidate:** ${a}\n`).join("\n")}`);
    practice("acme-old", day(-20), [["Tell me about a conflict in your team.", ""]]);
    practice("acme-new", day(-5), [["Describe a time you disagreed with someone.", "gap"], ["How do you handle a conflict?", "gap"], ["What is a deadline you missed?", "strong"]]);
    put("interview-prep/sessions/README.md", "# not a session"); put("interview-prep/sessions/broken.md", "no front matter");
    const all = await run({ action: "kit-progress", jobs });
    assert.deepEqual([all.total.real, all.total.practice, all.total.answered], [1, 2, 8]);
    assert.deepEqual(all.sessions.map((s) => s.date), [day(-1), day(-5), day(-20)]);
    assert.deepEqual([all.sessions[2].answered, all.sessions[2].strong + all.sessions[2].solid + all.sessions[2].gap], [1, 0], "an older one counts as answered, without a rating");
    const conflict = all.hard.find((h) => h.kind === "conflict");
    assert.deepEqual([conflict?.gaps, conflict?.rated, conflict?.job], [2, 2, "2"]);
    const one = await run({ action: "kit-progress", jobs, job: "1" });
    assert.deepEqual([one.total.real, one.total.practice, one.about.n], [1, 0, "1"]);
    assert.ok(one.steps.length > 0 && one.steps.length <= 3);
    const none = await run({ action: "kit-progress" });
    assert.equal(none.about, null); assert.equal(none.skills, null);
  });
  await test("the next steps are about the nearest interview and what it asks for", async () => {
    put("interview-prep/acme-backend-intern-plan.json", JSON.stringify({ rounds: [{ title: "Talk", start: `${day(3)}T10:00`, minutes: 60 }], sessions: [] }));
    put("interview-prep/example-labs-data-analyst-intern-plan.json", JSON.stringify({ rounds: [{ title: "Talk", start: `${day(9)}T10:00`, minutes: 60 }], sessions: [] }));
    put("interview-prep/acme-backend-intern-pack.json", JSON.stringify({ skills: [
      { name: "SQL", need: "must", have: "some", evidence: "", gap: "" }, { name: "Docker / Kubernetes", need: "must", have: "none", evidence: "", gap: "" }, { name: "Go", need: "nice", have: "none", evidence: "", gap: "" },
    ], questions: [{ q: "What is a container?", name: "Docker / Kubernetes" }] }));
    const r = await run({ action: "kit-progress", jobs });
    assert.deepEqual([r.about.n, r.about.start], ["2", `${day(3)}T10:00`]);
    assert.deepEqual(r.skills.map((k) => [k.name, k.state]), [["SQL", "weak"], ["Docker / Kubernetes", "none"], ["Go", "none"]]);
    assert.deepEqual(r.steps[0].to, { tab: "practice", job: "2", round: "technical", questions: ["What is an index in SQL?"] });
    assert.deepEqual(r.steps[1].to.questions, ["What is a container?"], "the job's own prep questions come first");
    assert.match(r.steps[1].text, /Docker/); assert.doesNotMatch(r.steps[1].text, /Go\b/, "a nice-to-have can wait");
    put("interview-prep/acme-backend-intern-plan.json", JSON.stringify({ rounds: [{ title: "Talk", start: `${day(-2)}T10:00`, minutes: 60 }] }));
    const later = await run({ action: "kit-progress", jobs });
    assert.deepEqual(later.steps[0].to, { tab: "after", job: "2" }, "an interview with no notes comes first");
    put("interview-prep/acme-backend-intern-pack.json", "{broken");
    await run({ action: "kit-progress", jobs, job: "2" });
  });

  const STARTS = `<<story1>>
TITLE: Route planner
THEME: Learning something fast
TAGS: projects, learning
FROM: - **Route planner** -- Python and SQL. Finds bus routes with fewer changes for 40 students.
SITUATION: Students needed bus routes with fewer changes.
TASK: OPEN
ACTION: I built it with Python and SQL.
RESULT: It saved everyone 30% of their time.
RESULT FROM: It saved 30%
ASK TASK: What part did you build yourself?
ASK LEARNED: What would you change now?
<</story1>>
<<story2>>
TITLE: Lab booking
THEME: Leadership
FROM: Led three classmates to build a booking page for the college lab.
SITUATION: The college lab needed a booking page.
TASK: I led 3 classmates.
ACTION: I led five people for 2 months.
RESULT: We built a booking page for the college lab.
RESULT FROM: build a booking page for the college lab
<</story2>>
<<story3>>
TITLE: Hackathon win
THEME: Deadline
FROM: Won a hackathon in 2023
ACTION: I won.
<</story3>>`;
  await test("a story start keeps only what the resume says and asks for the rest", async () => {
    const d = parseDrafts(STARTS, CV);
    assert.deepEqual(d.map((x) => x.title), ["Route planner", "Lab booking"], "one that quotes nothing real is dropped");
    assert.equal(d[0].result, "", "a result that is not in the resume is never filled in");
    assert.match(d[0].ask.result, /result/i); assert.equal(d[0].ask.task, "What part did you build yourself?"); assert.equal(d[0].ask.reflection, "What would you change now?");
    assert.equal(d[0].action, "I built it with Python and SQL."); assert.equal(d[0].ask.action, undefined);
    assert.equal(d[1].task, "I led 3 classmates.", "three and 3 are the same number");
    assert.equal(d[1].action, "", "a number that is not in the resume empties the part"); assert.ok(d[1].ask.action);
    assert.match(d[1].result, /booking page/);
    assert.equal(parseDrafts(STARTS, CV, ["route planner"]).length, 1, "a story they have is not suggested again");
    assert.deepEqual(newNumbers("(40% faster), O(1), 3NF", "40 users"), ["40%"]);
  });
  await test("stories say which common themes are still open, and save as before", async () => {
    const none = await run({ action: "kit-stories" });
    assert.equal(none.exists, false); assert.equal(none.themes.length, 6); assert.ok(none.themes.every((t) => !t.stories.length));
    await run({ action: "kit-story-save", story: { title: "Lab booking", theme: "Leadership", action: "I led it.", tags: "teamwork", source: "cv.md" } });
    const some = await run({ action: "kit-stories" });
    assert.deepEqual(some.themes.filter((t) => t.stories.length).map((t) => t.id), ["teamwork", "leadership"]);
    const m = await run({ action: "kit-match", ...JOB });
    assert.equal(m.from, "guide"); assert.ok(m.questions.length > 0 && m.stories === 1);
  });
  await test("the person's other files are as they were", async () => {
    assert.equal(read("cv.md"), CV);
    assert.ok(readBank(read("interview-prep/question-bank.md")).some((b) => b.q === "What is REST?" && b.rating === "strong"));
  });
} finally { fs.rmSync(temp, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }); }
process.exitCode = failed ? 1 : 0;
