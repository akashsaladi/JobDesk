#!/usr/bin/env node
// The pack for one job: what is kept of an AI's answer, what is left out, and what is saved.
// A made-up person and canned answers; no AI is started.
//   node scripts/test-interview-pack.mjs
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const app = path.resolve(import.meta.dirname, "..");
const top = fs.mkdtempSync(path.join(os.tmpdir(), "job desk pack-"));
const person = path.join(top, "people", "asha");
process.env.CAREER_OPS_CODE_ROOT = path.join(app, "career-ops");
process.env.CAREER_OPS_ROOT = person;
const put = (rel, text) => { const f = path.join(person, rel); fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, text); };
const has = (rel) => fs.existsSync(path.join(person, rel));

const CV = `# Asha Rao

## Projects
- **Route planner** -- Python, SQL. Finds bus routes with fewer changes, 30% fewer on average.
- **Leaf reader**: a small image model that names plant leaves

## Skills
Python, JavaScript, SQL, Git
`;
const POSTING = `Example Labs is looking for a data intern in Pune. You will clean data with Python and write SQL every day.
Experience with Docker is required. Knowledge of Java is a plus. You will explain your results to people who don't write code.
We are a team of five and we ship small changes every week, with reviews from the whole team.`;
const report = (posting) => `# Evaluation: Example Labs — Data Intern

**URL:** https://example.com/jobs/7
**Score:** 4.1/5

## B) Match with CV
Good match for Python work. The candidate has shown data cleaning in one project.

## Job Description (archived verbatim)

${posting}

## Keywords extracted
python, sql
`;
put("cv.md", CV);
put("config/profile.yml", "candidate:\n  full_name: Asha Rao\n");
put("reports/007-example-labs-2026-12-20.md", report(POSTING));
put("reports/008-empty-firm-2026-12-20.md", report("Not saved. Read the posting at https://example.com/jobs/8."));
put("reports/009-link-firm-2026-12-20.md", report("Not saved. Read the posting at https://example.com/jobs/9."));
put("jds/009-link-firm.md", POSTING);

const skill = (o) => ({ name: "Python", need: "must", quote: "clean data with Python", have: "strong", evidence: "**Route planner** -- Python, SQL.", gap: "", ...o });
const q = (n, o = {}) => ({ q: `Question number ${n} about your work?`, points: ["Say what you did first.", "Say what changed."], topic: "Python", level: "basic", about: "skill", name: "Python", why: "The job asks for Python.", ...o });
const item = (n, o = {}) => ({ section: "SQL", q: `Which join keeps every row of the left table, case ${n}?`, options: ["LEFT JOIN", "INNER JOIN", "CROSS JOIN", "SELF JOIN"], why: "A left join keeps rows without a match.", right: 0, ...o });
const good = {
  skills: [
    skill(),
    skill({ name: "SQL", quote: "write  sql every day", evidence: "python, javascript, sql, git", have: "some", gap: "Write five joins by hand tonight." }),
    skill({ name: "Docker", quote: "Experience with Docker is required", have: "none", evidence: "", gap: "Put the route planner in one small container." }),
    skill({ name: "Explaining results", need: "nice", quote: "explain your results to people who don\u2019t write code", have: "some", evidence: "Finds bus routes with fewer changes", gap: "Explain the planner to a friend in two minutes." }),
  ],
  questions: [
    q(1, { q: "Why did you use Python for the route planner?", about: "project", name: "Route planner", level: "medium" }),
    q(2, { q: "What would you change in the Route planner now?", about: "project", name: "Route planner" }),
    q(3, { q: "How do you know the Route planner is right?", about: "project", name: "Route planner", points: ["Your routes had 30% fewer changes.", "Say how you counted."] }),
    q(4, { q: "What does Docker do, and when would you use it?", about: "gap", name: "Docker" }), q(5), q(6), q(7),
  ],
  test: [1, 2, 3, 4, 5].map((n) => item(n)),
  ask: ["What does the team do in the first week with a new intern?", "How are changes reviewed?", "What data is hard to clean here?", "A fourth one that is too many?"],
};
const answer = (o) => ({ text: `I read the files.\n<<pack>>\n${JSON.stringify(o)}\n<</pack>>\n`, code: 0 });

let failed = false;
const check = async (name, f) => { try { await f(); console.log(`ok    ${name}`); } catch (e) { failed = true; console.log(`FAIL  ${name}\n      ${e.message}`); } };
const throws = (f, words) => assert.rejects(f, (e) => { assert.match(e.message, words); return true; });

try {
  const { handle } = await import("../engine/interview.mjs");
  const { checkPack, holds, make, parsePack } = await import("../engine/interview-pack.mjs");
  const src = { cv: CV, stories: "", profile: "", posting: POSTING, report: report(POSTING) };
  const names = (o) => checkPack({ ...good, ...o }, src).skills.map((s) => s.name);
  const asked = (x) => checkPack({ ...good, questions: [x] }, src).questions.length;
  const job = { company: "Example Labs", role: "Data Intern", report: "reports/007-example-labs-2026-12-20.md" };
  const file = "interview-prep/example-labs-data-intern-pack.json";

  await check("a line counts when only spaces, case, marks and quotes differ", () => {
    assert.ok(holds(CV, "- route  planner - Python, SQL"));
    assert.ok(holds(POSTING, "\u201cpeople who don\u2019t write code.\u201d"));
    assert.equal(holds(CV, "Java"), false, "Java is not JavaScript");
    assert.equal(holds("C++ at work", "a C"), false);
    assert.equal(holds(CV, ""), false);
  });
  await check("a good answer is kept whole", () => {
    const p = checkPack(good, src);
    assert.deepEqual([p.skills.length, p.questions.length, p.test.length, p.ask.length, p.leftOut], [4, 7, 5, 3, 0]);
    assert.equal(p.skills[0].from, "posting");
  });
  await check("a claim that the resume or the posting doesn't hold is left out", () => {
    assert.deepEqual(names({ skills: [skill({ evidence: "Led a team of four engineers" })] }), [], "made-up proof");
    assert.deepEqual(names({ skills: [skill({ evidence: "" })] }), [], "no proof");
    assert.deepEqual(names({ skills: [skill({ quote: "five years of Python" })] }), [], "words that nobody wrote");
    assert.deepEqual(names({ skills: [skill({ name: "Java", quote: "Knowledge of Java is a plus", evidence: "Java" })] }), [], "Java from JavaScript");
    assert.deepEqual(names({ skills: [skill({ name: "SQL", quote: "write SQL every day", have: "none", evidence: "", gap: "Learn the basics of it." })] }), [], "said to be missing, but it is there");
    assert.deepEqual(names({ skills: [skill({ have: "maybe" }), skill({ need: "" }), null, "Python", skill(), skill()] }), ["Python"]);
    assert.equal(checkPack({ skills: [skill({ quote: "The candidate has shown data cleaning" })] }, src).skills[0].from, "report", "the report's words are not called the posting's");
  });
  await check("a question about a made-up project, number or gap is left out", () => {
    assert.equal(asked(q(1)), 1);
    assert.equal(asked(q(1, { about: "project", name: "Chess engine", q: "Why did you write the Chess engine in C?" })), 0);
    assert.equal(asked(q(1, { about: "gap", name: "Python" })), 0, "not a gap");
    assert.equal(asked(q(1, { points: ["Say your planner was 45% faster.", "Say how."] })), 0);
    assert.equal(asked(q(1, { points: ["Say why 99% right can mislead.", "Say what to measure."] })), 1, "a number that is not about the person");
    assert.equal(asked(q(1, { points: ["Only one."] })), 0);
    assert.equal(asked(q(1, { level: "expert" })), 0);
  });
  await check("a test item that can't be right is left out", () => {
    const left = (o) => checkPack({ test: [item(1, o)] }, src).test.length;
    assert.equal(left({}), 1);
    for (const o of [{ right: 4 }, { right: "0" }, { options: ["a", "b", "c"] }, { options: ["a", "a", "b", "c"] }, { why: "" }]) assert.equal(left(o), 0, JSON.stringify(o));
    assert.equal(left({ options: ["None", "none", "NONE", "null"] }), 1);
  });
  await check("the answer is read from its block, also in a code fence", () => {
    assert.deepEqual(parsePack("<<pack>>\n```json\n{\"ask\":[]}\n```\n<</pack>>"), { ask: [] });
    assert.equal(parsePack("Sorry, I can't."), null);
    assert.equal(parsePack("<<pack>>\n{\"ask\":[\n<</pack>>"), null);
  });

  await check("no pack yet: none, and no AI", async () => assert.deepEqual(await handle({ action: "kit-pack", ...job }), { pack: null }));
  await check("it is saved with its date, and says what to do tonight", async () => {
    const said = []; let runs = 0, prompt = "";
    const p = await make(job, (e) => said.push(e), undefined, async (o) => { runs++; prompt = o.prompt; o.onEvent({ tool: "Read" }); o.onEvent({ text: "x" }); return answer(good); });
    assert.equal(runs, 1);
    assert.ok(said.length >= 3 && said.every((e) => e.type === "status" && e.label));
    assert.ok(prompt.includes(job.report) && prompt.includes("cv.md") && !prompt.includes("story-bank.md"), "only files that are there");
    assert.ok(!prompt.includes("Leaf reader"), "the resume stays out of the command line");
    assert.ok(has(file));
    assert.match(p.date, /^\d{4}-\d\d-\d\d$/);
    assert.deepEqual(p.tonight.slice(0, 2).map((t) => t.do), ["learn", "practise"]);
    assert.equal(p.tonight[0].skill, "Docker");
    assert.deepEqual(p.tonight[1].questions, [good.questions[0].q, good.questions[1].q, good.questions[3].q], "two on the project, one on the gap");
    const again = (await handle({ action: "kit-pack", ...job })).pack;
    assert.deepEqual(again, p);
    assert.equal(again.changed, false);
  });
  await check("a changed resume shows", async () => {
    put("cv.md", CV.replace(/\n/g, "\r\n"));
    assert.equal((await handle({ action: "kit-pack", ...job })).pack.changed, false, "line endings are no change");
    put("cv.md", `${CV}Docker\n`);
    assert.equal((await handle({ action: "kit-pack", ...job })).pack.changed, true);
    put("cv.md", CV);
  });
  await check("too little left: it asks once more, and keeps the better one", async () => {
    let runs = 0;
    const p = await make(job, () => {}, undefined, async (o) => { runs++; if (runs === 2) assert.match(o.prompt, /earlier try kept only 1 skills/); return answer(runs === 1 ? { skills: [skill()] } : good); });
    assert.equal(runs, 2);
    assert.equal(p.skills.length, 4);
    assert.ok(has(`${file}.bak`), "the earlier pack is kept");
  });
  await check("nothing useful twice: it says so and keeps the old pack", async () => {
    const before = fs.readFileSync(path.join(person, file), "utf8"); let runs = 0;
    await throws(make(job, () => {}, undefined, async () => { runs++; return { text: "Sorry.", code: 0 }; }), /did not match/);
    assert.equal(runs, 2);
    assert.equal(fs.readFileSync(path.join(person, file), "utf8"), before);
  });
  await check("an assistant that stops is not asked again", async () => {
    let runs = 0;
    await throws(make(job, () => {}, undefined, async () => { runs++; return { text: "", code: 1 }; }), /stopped before/);
    assert.equal(runs, 1);
  });
  await check("without a posting or a resume no AI is started", async () => {
    const never = async () => { throw new Error("the AI was started"); };
    await throws(make({ ...job, report: undefined }, () => {}, undefined, never), /Check the job first/);
    await throws(make({ company: "Empty Firm", role: "Intern", report: "reports/008-empty-firm-2026-12-20.md" }, () => {}, undefined, never), /Check the job first/);
    put("cv.md", "");
    await throws(make(job, () => {}, undefined, never), /resume first/);
    put("cv.md", CV);
  });
  await check("a saved posting is used when the report has none", async () => {
    const p = await make({ company: "Link Firm", role: "Intern", report: "reports/009-link-firm-2026-12-20.md" }, () => {}, undefined, async (o) => { assert.ok(o.prompt.includes("jds/009-link-firm.md")); return answer(good); });
    assert.equal(p.skills[0].from, "posting");
  });
  await check("a broken pack file reads as none", async () => {
    put("interview-prep/broken-firm-intern-pack.json", "{");
    assert.deepEqual(await handle({ action: "kit-pack", company: "Broken Firm", role: "Intern" }), { pack: null });
  });
  // The two parts that take the questions and the test are other files; what they save is theirs to test.
  await check("the parts are handed over, or the pack says they were not", async () => {
    const { pack } = await handle({ action: "kit-pack", ...job });
    const there = async (f, n) => typeof (await import(`../engine/${f}`))[n] === "function";
    console.log(`      questions: ${pack.handed.questions}, test: ${pack.handed.test}`);
    assert.equal(pack.handed.questions, await there("interview-questions.mjs", "saveJobQuestions"));
    assert.equal(pack.handed.test, await there("interview-mock.mjs", "saveJobTest"));
    assert.equal(pack.tonight.some((t) => t.do === "test"), pack.handed.test, "no button for a test that isn't there");
  });
} catch (e) { failed = true; console.log(`FAIL  ${e.stack}`); }
finally { fs.rmSync(top, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }); }
process.exitCode = failed ? 1 : 0;
