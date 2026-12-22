// "Let the AI answer these" on the cover letter form: blank answers become the
// decide-for-me text, typed answers are kept, the route accepts the result and
// the run prompt and cover.md both name the same text.
//
// Run:  node --test tests/lib/cover-auto-answers.test.mjs

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { COVER_AUTO_ANSWER, withAutoAnswers } from "../../src/lib/cover-answers.mjs";
import { parseCoverRequest } from "../../src/lib/cover-brief.mjs";
import { buildPrompt } from "../../src/lib/run-prompts.mjs";

const webRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
const coreRoot = path.resolve(webRoot, "..");

test("blank answers become the decide-for-me text only when auto is on", () => {
  const typed = { why: "", problem: "  ", approach: "Ship the API first.", tone: "direct" };
  assert.deepEqual(withAutoAnswers(typed, false), typed);
  assert.deepEqual(withAutoAnswers(typed, true), {
    why: COVER_AUTO_ANSWER,
    problem: COVER_AUTO_ANSWER,
    approach: "Ship the API first.",
    tone: "direct",
  });
});

test("the route accepts a brief left entirely to the AI", () => {
  const brief = withAutoAnswers({ why: "", problem: "", approach: "", tone: "mirror" }, true);
  const result = parseCoverRequest({
    input: "1",
    brief,
    root: "/data",
    findReportFile: () => "/data/reports/001-acme.md",
  });
  assert.equal(result.ok, true);
});

test("the cover prompt and cover.md name the same decide-for-me text", () => {
  const prompt = buildPrompt({
    kind: "cover",
    input: "1",
    memory: "",
    today: "2026-12-20",
    reportFile: "reports/001-acme.md",
    coverBrief: { why: COVER_AUTO_ANSWER, problem: COVER_AUTO_ANSWER, approach: COVER_AUTO_ANSWER, tone: "mirror" },
  });
  assert.ok(prompt.includes(JSON.stringify(COVER_AUTO_ANSWER)), "prompt explains the decide-for-me answer");
  assert.match(prompt, /Decide-for-me answers/);
  const coverMd = readFileSync(path.join(coreRoot, "modes", "cover.md"), "utf8");
  assert.ok(coverMd.includes(`\`${COVER_AUTO_ANSWER}\``), "cover.md names the exact text the app sends");
  assert.match(coverMd, /### Decide-for-me answers/);
});
