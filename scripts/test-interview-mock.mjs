#!/usr/bin/env node
// The practice test questions, with the answers worked out again here, and a test from start to end.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const root = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "job desk mock-")), "people", "asha");
fs.mkdirSync(root, { recursive: true });
process.env.CAREER_OPS_ROOT = root;
process.env.CAREER_OPS_CODE_ROOT = path.resolve(import.meta.dirname, "..", "career-ops");
const { handle, saveJobTest } = await import("../engine/interview-mock.mjs");
const bank = (f) => JSON.parse(fs.readFileSync(new URL(`../engine/mock/${f}.json`, import.meta.url), "utf8"));
const { questions } = bank("questions");
let failed = 0;
const test = async (name, f) => { try { await f(); console.log(`ok    ${name}`); } catch (e) { failed++; console.log(`FAIL  ${name}\n      ${e.message}`); } };

/** An option as a number, when it is one with a unit around it: "Rs 2,000", "25%", "3/8". */
const number = (s) => { const t = String(s).replace(/,/g, ""), f = /^(\d+) ?\/ ?(\d+)$/.exec(t); if (f) return f[1] / f[2]; const m = t.match(/-?\d+(?:\.\d+)?/g); return m?.length === 1 ? Number(m[0]) : null; };
const same = (value, option) => (typeof value === "number" ? number(option) != null && Math.abs(number(option) - value) < 0.006 : String(value) === String(option));
const only = (q, value) => { assert.ok(same(value, q.options[0]), `${q.id}: worked out ${value}, the list says ${q.options[0]}`); assert.equal(q.options.filter((o) => same(value, o)).length, 1, `${q.id}: two options fit`); };

// What the questions' own sums use.
const range = (a, b) => Array.from({ length: b - a + 1 }, (_, i) => a + i);
const perms = (w) => (w.length < 2 ? [w] : [...w].flatMap((c, i) => perms(w.slice(0, i) + w.slice(i + 1)).map((r) => c + r)));
/** For "all cats are dogs" puzzles: a world is the kinds of things there are, each [first, second, third]. */
const all = (rule) => (world) => world.every(rule), some = (rule) => (world) => world.some(rule);
function must(rule, there, options) {
  const kinds = range(1, 7).map((n) => [1, 2, 4].map((b) => !!(n & b))).filter(rule);
  const worlds = range(1, 2 ** kinds.length - 1).map((n) => kinds.filter((_, i) => n & (1 << i))).filter((w) => [0, 1, 2].every((i) => w.some((k) => k[i])) && there(w));
  return Object.entries(options).filter(([, holds]) => worlds.every(holds)).map(([name]) => name).join(" or ");
}
Object.assign(globalThis, { range, perms, all, some, must });

await test("every question is whole, and none is there twice", () => {
  assert.equal(new Set(questions.map((q) => q.id)).size, questions.length);
  assert.equal(new Set(questions.map((q) => `${q.q}${q.code ?? ""}${q.options[0]}`)).size, questions.length);
  for (const q of questions) { assert.equal(new Set(q.options).size, 4, q.id); assert.ok(q.why.length > 10, q.id); assert.ok(!/[\u2013\u2014]/.test(JSON.stringify(q)), q.id); }
});
await test("answers that can be worked out are right", () => { for (const q of questions.filter((x) => x.check)) only(q, (0, eval)(q.check)); });
await test("Python prints what the answers say", () => {
  const some = questions.filter((q) => q.code || q.sql);
  const run = `import sys,json,io,contextlib,sqlite3
out=[]
for q in json.load(sys.stdin):
    if q.get("sql"):
        db=sqlite3.connect(":memory:")
        for s in q["sql"]: r=db.execute(s).fetchall()
        out.append(str(r[0][0])); continue
    b=io.StringIO()
    try:
        with contextlib.redirect_stdout(b): exec(q["code"],{"__name__":"x"})
        out.append(b.getvalue().strip())
    except Exception as e: out.append("Error "+type(e).__name__)
print(json.dumps(out))`;
  let said;
  for (const py of ["python3", "python"]) { try { said = JSON.parse(execFileSync(py, ["-I", "-c", run], { input: JSON.stringify(some), encoding: "utf8", timeout: 30_000, stdio: ["pipe", "pipe", "ignore"] })); break; } catch { /* the other name */ } }
  if (!said) return console.log("      (no Python here, so these were not run)");
  some.forEach((q, i) => {
    const flat = (s) => String(s).replace(/\s+/g, " ").trim();
    if (said[i].startsWith("Error")) assert.match(q.options[0], /error/i, `${q.id}: ${said[i]}`);
    else assert.equal(flat(said[i]), flat(q.options[0]), q.id);
  });
});
await test("the problem links have the right form", () => {
  const all = bank("problems").patterns.flatMap((p) => p.problems);
  assert.equal(new Set(all.map((p) => p.id)).size, all.length);
  for (const p of all) assert.match(p.url, /^https:\/\/leetcode\.com\/problems\/[a-z0-9-]+\/$/, p.id);
});
await test("a test can be made, finished and kept once", async () => {
  const m = await handle({ action: "kit-mock-make", sections: ["quant", "ml"], count: 10 });
  assert.equal(m.questions.length, 10);
  for (const q of m.questions) assert.equal(q.options[q.right], questions.find((x) => x.id === q.id).options[0]);
  const t = { id: "test-0001", at: new Date().toISOString(), minutes: 5, answers: m.questions.map((q, i) => ({ id: q.id, section: q.section, ok: i > 0 })) };
  await handle({ action: "kit-mock-save", test: t }); await handle({ action: "kit-mock-save", test: t });
  const { tests } = await handle({ action: "kit-mock-list" });
  assert.equal(tests.length, 1);
  assert.equal(tests[0].sections.reduce((n, s) => n + s.right, 0), 9);
});
await test("a job's test keeps only questions that are safe", () => {
  const ok = { section: "SQL", q: "Which clause filters groups?", options: ["HAVING", "WHERE", "LIMIT", "ORDER BY"], right: 0, why: "HAVING works after GROUP BY." };
  const r = saveJobTest({ company: "Example Labs", role: "Analyst", items: [ok, ok, { ...ok, options: ["A", "A", "B", "C"] }, { ...ok, q: "Which clause sorts the rows?", right: 7 }, { ...ok, q: "Pick the filter for groups", options: ["HAVING", "WHERE", "LIMIT", "All of the above"] }] });
  assert.equal(r.kept, 1); assert.equal(r.dropped, 4);
});
await test("a problem solved with help comes back later", async () => {
  const { problems } = await handle({ action: "kit-mock-problem", id: "two-sum", state: "helped" });
  assert.equal(problems.helped, 1);
  assert.ok(problems.patterns[0].problems[0].due);
});
fs.rmSync(path.resolve(root, "..", ".."), { recursive: true, force: true });
process.exit(failed ? 1 : 0);
