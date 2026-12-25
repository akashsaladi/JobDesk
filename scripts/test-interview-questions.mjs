#!/usr/bin/env node
// The question bank: the built-in questions, the day's list, answers and the person's own ones.
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const root = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "job desk questions-")), "people", "asha");
fs.mkdirSync(path.join(root, "interview-prep"), { recursive: true });
fs.mkdirSync(path.join(root, "data"), { recursive: true });
process.env.CAREER_OPS_ROOT = root;
process.env.CAREER_OPS_CODE_ROOT = path.resolve(import.meta.dirname, "..", "career-ops");
const BANK = path.join(root, "interview-prep", "question-bank.md");
const OLD = "# My bank\n\nA line of my own.\n\n## Example Labs \u2014 Data Analyst\n- **Q:** Explain what an index does. Status: \u{1F534} Gap\n  - Gap: say when it slows writes\n";
fs.writeFileSync(BANK, OLD);
fs.writeFileSync(path.join(root, "cv.md"), "# Asha Rao\n\n## Skills\n- Python, SQL\n\n## Projects\n- **Route planner** -- Python, SQL. Finds bus routes with fewer changes.\n");
fs.writeFileSync(path.join(root, "data", "applications.md"), "# Applications Tracker\n\n| # | Date | Company | Role | Score | Status | PDF | Report | Notes |\n|---|------|---------|------|-------|--------|-----|--------|-------|\n| 1 | 2026-03-01 | Example Labs | Data Analyst | 4.2/5 | Interview | | | |\n");
const { handle, builtIn, saveJobQuestions, next, guideQuestions, readMade } = await import("../engine/interview-questions.mjs");
let failed = 0;
const test = async (name, f) => { try { await f(); console.log(`ok    ${name}`); } catch (e) { failed++; console.log(`FAIL  ${name}\n      ${e.message}`); } };
const list = (o = {}) => handle({ action: "kit-questions", roles: ["Machine Learning Engineer"], ...o });

await test("every built-in question has an answer, a level and an id of its own", () => {
  const all = builtIn().flatMap((t) => t.questions);
  assert.ok(all.length >= 120, `${all.length} questions`);
  assert.equal(new Set(all.map((q) => q.id)).size, all.length);
  assert.equal(new Set(all.map((q) => q.q.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim())).size, all.length);
  for (const q of all) { assert.ok(q.points.length >= 2 && q.points.length <= 6, q.id); assert.ok(["basic", "medium", "hard"].includes(q.level), q.id); assert.ok(!/[\u2013\u2014]/.test(JSON.stringify(q)), q.id); }
});
await test("a gap from a real interview comes first", async () => {
  const l = await list();
  assert.ok(l.today.length >= 5 && l.today.length <= 10);
  assert.equal(l.questions.find((q) => q.id === l.today[0]).q, "Explain what an index does.");
  assert.ok(l.topics.some((t) => t.id === "me" && t.total), "the words on the resume are a topic");
});
await test("an answer moves it on, and the rest of the file stays", async () => {
  const l = await list({ job: "1" }), id = l.questions.find((q) => q.q === "Explain what an index does.").id;
  await handle({ action: "kit-question-answer", id, said: "knew" });
  assert.equal(fs.readFileSync(BANK, "utf8"), OLD.replace("\u{1F534} Gap", "\u{1F7E1} Solid"));
  assert.equal((await list()).questions.find((q) => q.id === id).said, "knew");
});
await test("hard ones come back sooner", () => { assert.equal(next(null, "no", "2026-03-01").due, "2026-03-02"); assert.equal(next(null, "knew", "2026-03-01").due, "2026-03-08"); });
await test("a job's questions are added once, and can be removed", async () => {
  const q = [{ q: "How would you check a dashboard number is right?", points: ["Compare it with the raw rows"], topic: "SQL", level: "medium" }];
  assert.deepEqual(saveJobQuestions({ company: "Example Labs", role: "Data Analyst", questions: q }), { added: 1, skipped: 0 });
  assert.deepEqual(saveJobQuestions({ company: "Example Labs", role: "Data Analyst", questions: q }), { added: 0, skipped: 1 });
  const got = (await list({ job: "1" })).questions.find((x) => x.q === q[0].q);
  assert.deepEqual(got.points, q[0].points); assert.deepEqual(got.jobs, ["1"]);
  await handle({ action: "kit-question-remove", id: got.id });
  assert.ok(!(await list()).questions.some((x) => x.id === got.id));
});
await test("questions are read from a guide and from a reply", () => {
  assert.deepEqual(guideQuestions("## Likely Questions\n1. Why do you want this job?\n\n## Questions to ask them\n- How big is the team?\n").map((x) => x.q), ["Why do you want this job?"]);
  assert.equal(readMade("<<questions>>\nQ: What is RAG?\nTopic: RAG\nLevel: basic\nWhy: asked for\n- finds passages first\n<</questions>>")[0].points.length, 1);
});
fs.rmSync(path.resolve(root, "..", ".."), { recursive: true, force: true });
process.exit(failed ? 1 : 0);
