#!/usr/bin/env node
// Checks what is kept about how long AI runs take (engine/run-times.mjs): the times, the
// outcome, and that nothing about the job or the person gets in. Run: node scripts/test-run-times.mjs
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { KEEP, summarise, timeRun } from "../engine/run-times.mjs";

const box = fs.mkdtempSync(path.join(os.tmpdir(), "job desk times-"));
let n = 0;
const folder = () => { const d = path.join(box, String(++n)); fs.mkdirSync(d); return d; };
const fileOf = (root) => path.join(root, "data", "run-times.jsonl");
const rows = (root) => fs.readFileSync(fileOf(root), "utf8").trim().split("\n").map((l) => JSON.parse(l));
const BODY = { kind: "evaluate", input: "https://jobs.umbrella.test/secret-role", cliId: "claude" };
/** A run with a clock of its own. Steps are [ms, event], or [ms, "a part"]. */
async function play(root, body, steps, cancelled) {
  let clock = 1000;
  const t = timeRun(root, body, () => clock);
  for (const [ms, what] of steps) { clock = 1000 + ms; if (typeof what === "string") t.mark(what); else t.event(what); }
  await t.end(cancelled);
  return rows(root).at(-1);
}

const cases = {
  "a finished check has its times, tools and use": async () => {
    const r = await play(folder(), BODY, [[40, "handler"], [45, { type: "keepalive" }], [50, { type: "status", label: "Starting" }], [60, { type: "tool", name: "Read" }], [70, { type: "tool", name: "Read" }], [80, { type: "tool", name: "WebFetch" }],
      [900, { type: "text", text: "a" }], [950, { type: "text", text: "b" }], [2000, { type: "status", label: "Saving report…" }], [2500, { type: "done", tokens: 1234, costUsd: 0.12, reportN: 7 }], [2600, "afterCheck"], [2610, "end"]]);
    assert.deepEqual(r.ms, { handler: 40, firstEvent: 50, firstText: 900, saving: 2000, done: 2500, afterCheck: 2600, end: 2610 });
    assert.deepEqual([r.kind, r.cli, r.outcome, r.tokens, r.costUsd, r.tools], ["evaluate", "claude", "done", 1234, 0.12, { Read: 2, WebFetch: 1 }]);
  },
  "each way to end has its own outcome, also with only some of the parts": async () => {
    const root = folder(), end = async (steps, cancelled) => (await play(root, BODY, steps, cancelled)).outcome;
    assert.equal(await end([[5, { type: "gated", reason: "dealbreaker", message: "x", tokens: 9 }]]), "gated");
    assert.equal(rows(root)[0].tokens, 9);
    assert.equal(await end([[5, { type: "error", msg: "It broke" }], [6, { type: "done" }]]), "error");
    assert.equal(await end([[5, { type: "error", msg: "This run passed the 780s time limit and was stopped" }]]), "timeout");
    assert.equal(await end([[5, "handler"]], true), "cancelled");
    assert.equal(await end([[5, { type: "done" }]], true), "done", "a stop that came too late");
    assert.equal(await end([]), "error", "it never started");
    assert.deepEqual(rows(root).at(-1).ms, { handler: null, firstEvent: null, firstText: null, saving: null, done: null, afterCheck: null, end: 0 });
  },
  "nothing about the job or the person is kept": async () => {
    const root = folder();
    await play(root, { ...BODY, sourceUrl: "https://portal.test/umbrella", brief: "Asha Rao", name: "Asha_Rao_Umbrella" }, [
      [1, { type: "text", text: "Umbrella wants a Data Analyst" }], [2, { type: "status", label: "Saving report… Umbrella" }], [3, { type: "tool", name: "open https://jobs.umbrella.test" }],
      [4, { type: "error", msg: "Umbrella's page said no to Asha" }], [5, { type: "gated", reason: "Umbrella", message: "Umbrella is an agency" }]]);
    await play(root, { kind: "Umbrella", input: "Umbrella", cliId: "https://umbrella.test" }, [[1, { type: "done", tokens: "Umbrella", costUsd: "Asha" }]]);
    assert.doesNotMatch(fs.readFileSync(fileOf(root), "utf8"), /umbrella|asha|https?:|analyst|secret|portal/i);
    assert.deepEqual(rows(root)[0].tools, { other: 1 });
    assert.deepEqual([rows(root)[1].kind, rows(root)[1].cli, rows(root)[1].tokens], ["other", null, null]);
  },
  "only the newest are kept, and runs that end together all are": async () => {
    const root = folder();
    fs.mkdirSync(path.join(root, "data"));
    fs.writeFileSync(fileOf(root), Array.from({ length: KEEP }, (_, i) => JSON.stringify({ old: i })).join("\n") + "\n");
    await Promise.all([1, 2, 3].map(() => timeRun(root, BODY).end()));
    const all = rows(root);
    assert.equal(all.length, KEEP);
    assert.equal(all[0].old, 3);
    assert.ok(all.slice(-3).every((r) => r.kind === "evaluate"));
    assert.deepEqual(fs.readdirSync(path.join(root, "data")), ["run-times.jsonl"]);
  },
  "a folder that can't be written to is no problem for the run, and isn't made": async () => {
    const gone = path.join(box, "gone");
    await timeRun(gone, BODY).end();
    assert.equal(fs.existsSync(gone), false);
    const root = folder();
    fs.writeFileSync(path.join(root, "data"), "a file");
    await timeRun(root, null).end();
  },
  "the summary gives the median and the longest, by kind": () => {
    const line = (kind, done, outcome = "done") => JSON.stringify({ kind, outcome, ms: { handler: 10, done } });
    const s = summarise([line("evaluate", 100), line("evaluate", 900), line("evaluate", 300), line("evaluate", null, "cancelled"), line("pdf", 50), line("pdf", 70), "", "not a line"]);
    assert.deepEqual(s.evaluate, { runs: 4, outcomes: { done: 3, cancelled: 1 }, phases: { handler: { n: 4, median: 10, max: 10 }, done: { n: 3, median: 300, max: 900 } } });
    assert.deepEqual(s.pdf.phases.done, { n: 2, median: 60, max: 70 });
    assert.deepEqual(summarise([]), {});
  },
};
let bad = 0;
for (const [name, f] of Object.entries(cases)) try { await f(); console.log(`ok    ${name}`); } catch (e) { bad++; console.log(`FAIL  ${name}\n      ${e.message}`); }
fs.rmSync(box, { recursive: true, force: true });
process.exit(bad ? 1 : 0);
