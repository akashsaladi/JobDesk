// What the Generate CV button decides before it starts an AI run, and how a
// failed run is put in plain words.
import { test } from "node:test";
import assert from "node:assert/strict";
import { cliChoiceFor, explainPdfFailure, needsAsking } from "../../src/lib/cv-run-plan.mjs";

const FOUR = [
  { id: "codex", name: "Codex", installed: true },
  { id: "claude", name: "Claude Code", installed: true },
  { id: "gemini", name: "Gemini CLI", installed: true },
  { id: "opencode", name: "OpenCode", installed: false },
];

test("several installed and none chosen: ask, with Claude Code first", () => {
  const choice = cliChoiceFor(null, FOUR, null);
  assert.equal(choice.state, "choose");
  assert.deepEqual(choice.options.map((o) => o.id), ["claude", "codex", "gemini"]);
});

test("a saved, remembered or only installed tool is used without asking", () => {
  assert.deepEqual(cliChoiceFor("gemini", FOUR, null), { state: "ok", id: "gemini" });
  assert.deepEqual(cliChoiceFor(null, FOUR, "codex"), { state: "ok", id: "codex" });
  assert.deepEqual(cliChoiceFor("opencode", [{ id: "claude", installed: true }, { id: "opencode", installed: false }], null), { state: "ok", id: "claude" });
  assert.deepEqual(cliChoiceFor(null, [{ id: "claude", installed: false }], null), { state: "missing" });
  assert.deepEqual(cliChoiceFor(null, "nope", null), { state: "unknown" });
});

test("the button asks only when something is missing or a draft can be reused", () => {
  const ok = { state: "ok", id: "claude" };
  assert.equal(needsAsking({ issues: [], draft: null }, ok), false);
  assert.equal(needsAsking(null, ok), false, "a pre-check that could not run never blocks the run");
  assert.equal(needsAsking(null, { state: "unknown" }), false);
  assert.equal(needsAsking({ issues: [{}], draft: null }, ok), true);
  assert.equal(needsAsking({ issues: [], draft: { savedAt: 1 } }, ok), true);
  assert.equal(needsAsking({ issues: [], draft: null }, { state: "choose", options: [] }), true);
  assert.equal(needsAsking({ issues: [], draft: null }, { state: "missing" }), true);
});

test("known failures get a plain reason, and the fixable ones say so", () => {
  const dates = explainPdfFailure("tailored CV payload has 1 incomplete experience entry — title check cannot run on a partial comparison set: experience[2] is missing dates");
  assert.equal(dates.known, true);
  assert.equal(dates.fix, "cv");
  assert.match(dates.text, /no dates/);
  assert.equal(explainPdfFailure("Choose an installed CLI in Config, then try again.").fix, "cli");
  // The wording job-store.tsx uses now.
  assert.equal(explainPdfFailure("Several AI tools are installed and none is chosen yet. Pick one in Config → Provider (Claude Code is recommended), then try again.").fix, "cli");
  assert.equal(explainPdfFailure("Fact check failed: 2 claims").fix, null);
  assert.deepEqual(explainPdfFailure("something new"), { text: "something new", fix: null, known: false });
  assert.equal(explainPdfFailure(undefined).known, false);
});
