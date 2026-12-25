#!/usr/bin/env node
// Practice interviews without AI: the questions put together from the person's files, and the transcript.
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const root = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "job desk practice-")), "people", "asha");
fs.mkdirSync(root, { recursive: true });
process.env.CAREER_OPS_ROOT = root;
process.env.CAREER_OPS_CODE_ROOT = path.resolve(import.meta.dirname, "..", "career-ops");
fs.writeFileSync(path.join(root, "cv.md"), "# Asha Rao\n\n## Skills\n- Python, SQL\n\n## Projects\n- **Route planner** -- Python, SQL. Finds bus routes with fewer changes.\n- **Seed library** -- React. A catalogue of local seeds.\n");
const { handle } = await import("../engine/interview-practice.mjs");
let failed = 0;
const test = async (name, f) => { try { await f(); console.log(`ok    ${name}`); } catch (e) { failed++; console.log(`FAIL  ${name}\n      ${e.message}`); } };
const job = { company: "Example Labs", role: "Data Analyst" };

await test("a resume round asks about a project that is really there", async () => {
  const r = await handle({ action: "kit-practice-ready", ...job, round: "resume", count: 5 });
  assert.equal(r.questions.length, 5);
  assert.deepEqual(r.projects, ["Route planner", "Seed library"]);
  assert.ok(r.questions.some((q) => q.includes(r.project)), r.questions.join("\n"));
  assert.ok(r.about);
});
await test("each kind of interview has questions, without a job too", async () => {
  for (const round of ["screen", "hiring-manager", "technical", "system-design", "behavioral", "resume", "ai-screen"]) for (const count of [3, 8]) {
    const r = await handle({ action: "kit-practice-ready", company: "", role: "", round, count });
    assert.equal(new Set(r.questions).size, r.questions.length); assert.ok(r.questions.length >= Math.min(count, 7) && r.questions.length <= count, `${round} ${count}: ${r.questions.length}`);
  }
});
await test("the transcript keeps answers and ratings, in career-ops' format", async () => {
  const turns = [{ q: "Tell me about the planner.", a: "I built it.\n# not a heading", rating: "solid", tags: ["ownership"] }, { q: "Why SQL?" }];
  const r = await handle({ action: "kit-practice-end", ...job, round: "resume", turns });
  assert.equal(r.answered, 1);
  const text = fs.readFileSync(path.join(root, r.file), "utf8");
  assert.match(text, /^---\ncompany: Example Labs\nrole: Data Analyst\nround: technical\n/);
  assert.match(text, /<!-- rating: solid -->\n<!-- competency: ownership -->\n\*\*Candidate:\*\* I built it\.\n\\# not a heading/);
});
await test("a practice with no answers leaves nothing", async () => { assert.deepEqual(await handle({ action: "kit-practice-end", ...job, round: "screen", turns: [{ q: "Hello?" }] }), { file: null, answered: 0 }); });
fs.rmSync(path.resolve(root, "..", ".."), { recursive: true, force: true });
process.exit(failed ? 1 : 0);
