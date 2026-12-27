#!/usr/bin/env node
// Checks what the comparison of jobs says (src/compare.ts, and the match table read by
// src/report-view.ts). Run: node scripts/test-compare.mjs
import assert from "node:assert/strict";
import { createServer } from "vite";

const vite = await createServer({ logLevel: "error", server: { middlewareMode: true, hmr: false, ws: false }, appType: "custom", optimizeDeps: { noDiscovery: true } });
const { compare, findPicked } = await vite.ssrLoadModule("/src/compare.ts");
const { advice, matchOf } = await vite.ssrLoadModule("/src/report-view.ts");

const HEAD = "| Requirement | Importance | Match | JD signal | Evidence / gap |\n|---|---|---|---|---|\n";
const match = (...rows) => `## B) Match with CV\n\n${HEAD}${rows.join("\n")}\n`;
const say = (id, label, kind = "asks", quote = `${label}.`) => ({ id, label, kind, quote, from: "posting" });
const asks = (says, read = true) => ({ read, source: "report", at: null, says, unknown: [], early: "silent" });
const report = (body = "", decision) => ({ advice: advice(decision ? [{ label: "Decision", value: decision }] : [], body), genuine: "", match: matchOf(body) });
const side = (o = {}) => ({ key: "job:1", checked: true, score: 4.2, report: report("", "Apply"), asks: asks([]), ...o });
const row = (parts, id) => parts.flatMap((p) => p.rows).find((r) => r.id === id);
const lines = (parts, id) => row(parts, id).cells.map((c) => c.lines.join(" / "));

const cases = {
  "the match table is counted, and a silent posting isn't a gap": () => {
    const m = matchOf(match("| **SQL** | critical (stated) | ✅ Strong | x | y |", "| Docker | high (stated) | ❌ Missing | x | Not on the CV |", "| Work authorization | high | ❌ Missing | — | The posting is silent on sponsorship |", "| English | meaningful | ➖ N/A | x | y |", "| REST | high (structural) | ⚠️ Partial | x | y |"));
    assert.deepEqual(m, { strong: 1, total: 3, partial: [{ what: "REST", weight: "high" }], missing: [{ what: "Docker", weight: "high" }] });
  },
  "a report without that table says so, and never 'no gaps'": () => {
    assert.equal(matchOf("## Bewertung\n\nGut.\n"), null);
    const p = compare([side(), side({ report: report(match("| SQL | high | ✅ Strong | x | y |"), "Apply") })]);
    assert.deepEqual(lines(p, "gaps"), ["Not listed in the report", "No gaps listed"]);
  },
  "not stated, not read, still reading and failed are four different things": () => {
    const p = compare([side(), side({ asks: asks([], false) }), side({ asks: undefined }), side({ asks: "failed" })]);
    assert.deepEqual(lines(p, "years"), ["Not stated", "Posting not read", "Reading…", "Couldn't be read"]);
    assert.ok(row(p, "years").cells.every((c) => !c.known));
  },
  "a title speaks for a posting nobody has read": () => {
    const p = compare([side({ checked: false, score: null, report: null, asks: asks([say("intern", "Internship", "open")], false) }), side()]);
    assert.deepEqual([lines(p, "who")[0], lines(p, "years")[0], lines(p, "fit")[0], lines(p, "advice")[0]], ["Internship", "Posting not read", "Not checked yet", "Not checked yet"]);
  },
  "the advice is said in a few words": () => {
    const p = compare(["Apply", "Consider", "Skip", "Research first"].map((d) => side({ report: report("", d) })));
    assert.deepEqual(lines(p, "advice"), ["Apply", "Think it over first", "Skip it", "Find out more first"]);
  },
  "a job moved without a check isn't given a fit": () => {
    const p = compare([side({ score: null, report: report("Moved to My jobs without a fit check.") }), side()]);
    assert.deepEqual([lines(p, "fit")[0], lines(p, "advice")[0], lines(p, "genuine")[0]], Array(3).fill("Not checked yet"));
  },
  "every sentence stays with its cell, and a limit stands out": () => {
    const c = row(compare([side({ asks: asks([say("college", "Limited to IITs", "limits", "Only from IITs.")]) }), side()]), "college").cells;
    assert.deepEqual([c[0].lines, c[0].quotes, !!c[0].tone, c[1].quotes], [["Limited to IITs"], ["Only from IITs."], true, []]);
    // "Freshers" welcomes someone, so only the year has the colour of a limit.
    const [who] = row(compare([side({ asks: asks([say("fresher", "Freshers", "open"), say("batch", "Graduating in 2027", "limits")]) })]), "who").cells;
    assert.deepEqual([who.lines, who.toned], [["Freshers", "Graduating in 2027"], ["Graduating in 2027"]]);
  },
  "what the job list knows is used with the posting's words": () => {
    const p = compare([side({ location: "Pune", pay: "₹9 LPA", closes: "20 Jan", asks: asks([say("place", "Work: hybrid", "facts")]) }), side()]);
    assert.deepEqual([lines(p, "place")[0], lines(p, "pay")[0], lines(p, "closes")[0]], ["Pune / Hybrid", "₹9 LPA", "20 Jan"]);
  },
  "the same is the same words; nothing still open counts": () => {
    const a = side({ asks: asks([say("years", "Asks for 3+ years")]) });
    assert.equal(row(compare([a, side({ asks: asks([say("years", "asks for 3+ years")]) })]), "years").same, true);
    assert.equal(row(compare([a, side()]), "years").same, false);
    assert.equal(row(compare([side({ asks: undefined }), side({ asks: undefined })]), "years").same, false);
    assert.equal(row(compare([side({ asks: "failed" }), side({ asks: "failed" })]), "years").same, false);
  },
  "reasons not to apply show only when a report names one": () => {
    const stop = '## Machine Summary\n\n```yaml\nhard_stops:\n  - "Needs a clearance"\n```\n';
    assert.equal(row(compare([side(), side()]), "stops"), undefined);
    assert.deepEqual(lines(compare([side({ report: report(stop, "Skip") }), side()]), "stops"), ["Needs a clearance", "None named"]);
  },
  "chosen jobs keep their order, and an inbox job is followed into My jobs": () => {
    const apps = [{ n: "1", url: "https://a.test/1" }, { n: "2", url: "https://a.test/2" }], inbox = [{ url: "https://a.test/2", done: true }, { url: "https://a.test/3", done: false }];
    const f = findPicked(["inbox:https://a.test/3", "inbox:https://a.test/2", "job:2", "job:9", "job:1"], apps, inbox);
    assert.deepEqual([f.found.map((x) => x.key), f.lost], [["inbox:https://a.test/3", "job:2", "job:1"], 1]);
    assert.equal(findPicked(["inbox:"], [{ n: "1", url: "" }], []).lost, 1, "an empty link matches nothing");
  },
};
let bad = 0;
for (const [name, f] of Object.entries(cases)) try { f(); console.log(`ok    ${name}`); } catch (e) { bad++; console.log(`FAIL  ${name}\n${e.message}`); }
await vite.close();
process.exit(bad ? 1 : 0);
