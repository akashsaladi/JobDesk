#!/usr/bin/env node
// Checks how a stored job report is read for the job page (src/report-view.ts): its parts, the
// plain words, the advice and the saved posting. Run: node scripts/test-report-view.mjs
import assert from "node:assert/strict";
import fs from "node:fs";
import { createServer } from "vite";

const vite = await createServer({ logLevel: "error", server: { middlewareMode: true, hmr: false, ws: false }, appType: "custom", optimizeDeps: { noDiscovery: true } });
const { splitReport, tidy, splitUnchecked, advice, readSummary, legitimacy, postingState } = await vite.ssrLoadModule("/src/report-view.ts");
const { readReport } = await import("../career-ops/web/src/lib/report-header.mjs");

const sample = readReport(fs.readFileSync(new URL("../career-ops/examples/sample-report.md", import.meta.url), "utf8"));
const part = (id) => splitReport(sample.body).find((s) => s.id === id);
const table = (head, ...rows) => [head, head.map(() => "---"), ...rows].map((r) => `| ${r.join(" | ")} |`).join("\n");
const MATCH = ["Requirement", "Importance", "Match", "JD signal", "Evidence / gap"];
const summary = (yaml) => `## Machine Summary\n\n\`\`\`yaml\n${yaml}\n\`\`\``;

const cases = {
  "the sample report splits into its parts, in order": () => {
    const all = splitReport(sample.body);
    assert.deepEqual(all.map((s) => s.id), ["role", "match", "level", "pay", "changes", "interview", "genuine", "verdict", "risks", "evidence", "answers", "keywords", "coverage", "posting", "data"]);
    assert.deepEqual(all.slice(-3).map((s) => s.kind), ["detail", "posting", "data"]);
    assert.equal(part("genuine").title, "Is the posting genuine?");
    assert.equal(part("genuine").original, "G) Posting Legitimacy");
  },
  "nothing in the body is lost by splitting": () => {
    const body = "Before.\n\n## A) Role Summary\n\nOne\n\n## Something new\n\nTwo\n\n```md\n## not a heading\n```\n\n## Fit\n";
    const all = splitReport(body);
    assert.deepEqual(all.map((s) => s.title), ["", "The role", "Something new", "Fit"]);
    assert.ok(all[2].text.includes("## not a heading"));
    for (const s of splitReport(sample.body)) for (const l of s.text.split("\n")) assert.ok(sample.body.includes(l));
    assert.equal(splitReport("Only words").length, 1);
    assert.deepEqual(splitReport(""), []);
  },
  "other languages keep their own headings": () => {
    const all = splitReport("## B) Abgleich mit dem Lebenslauf\n\nPasst.\n\n## G) Seriosität\n\nGut.\n\n## 职位摘要\n\n好");
    assert.deepEqual(all.map((s) => [s.id, s.title, s.kind]), [["", "Abgleich mit dem Lebenslauf", "main"], ["genuine", "Seriosität", "main"], ["", "职位摘要", "main"]]);
  },
  "a posting keeps its own headings and an open code mark": () => {
    const all = splitReport("## Job Description (archived verbatim)\n\nHello\n\n## Responsibilities\n\n```\nwork\n\n## Machine Summary\n\nscore: 4\n");
    assert.deepEqual(all.map((s) => s.kind), ["posting", "data"]);
    assert.ok(all[0].text.includes("## Responsibilities"));
  },
  "internal names become plain words": () => {
    assert.equal(tidy("No gap is a hard stop, and Block G returned High Confidence."), "No gap is a hard stop, and the posting check found no warning signs.");
    assert.equal(tidy("Archetype matches a primary target in modes/_profile.md"), "Role type matches a primary target in your profile");
    assert.equal(tidy("North Star alignment"), "Match with your goals");
    assert.equal(tidy("Add it to `cv.md` first. The JD asks for it."), "Add it to your resume first. The posting asks for it.");
    assert.equal(tidy("Block B rows quoted from cv.md"), "The resume match rows quoted from your resume");
    assert.equal(tidy("Three STAR+R stories fit (Signal 21)."), "Three stories fit.");
    assert.equal(tidy("Ready.\n\nRun `/career-ops cover x`"), "Ready.\n\n To write one, use Write a cover letter on this page.");
    assert.equal(tidy("Done.\n\nRun `/career-ops patterns` to see more.\n\n_Scanned: cv.md._\n\nEnd"), "Done.\n\nEnd");
  },
  "quotes, code, links and addresses stay as written": () => {
    for (const s of ['They wrote "the JD and the Archetype" here', "Type `JD --archetype` first", "[file](../reports/JD cv.md)", "https://example.com/JD/cv.md", "```\nThe JD, cv.md\n```", "| a \\| b |"]) assert.equal(tidy(s), s);
  },
  "requirements that were left out read well": () => {
    assert.equal(tidy("Text\n\n+0 lower-importance requirements not listed\n\nMore"), "Text\n\nMore");
    assert.equal(tidy("+7 lower-importance requirements not listed"), "7 less important requirements are not listed");
    assert.equal(tidy("+1 lower-importance requirements not listed."), "1 less important requirement is not listed.");
  },
  "a silent posting is not a missing point": () => {
    const row = (...r) => tidy(table(MATCH, r)).split("\n")[2];
    assert.match(row("Work authorization", "high", "❌ Missing", "—", "The posting is silent on sponsorship"), /\| Not stated \|/);
    assert.match(row("Work authorization", "high", "❌ Missing", "—", "Sponsorship not stated"), /\| Not stated \|/);
    assert.match(row("Visa", "high", "❌ Missing", "—", "The posting is silent on whether the candidate needs one"), /\| Not stated \|/);
    assert.match(row("Shift hours", "high", "Missing", "Not mentioned in the JD", "—"), /\| Not stated \|/);
    assert.match(row("Kubernetes", "high", "❌ Missing", '"Kubernetes required"', "The CV doesn't mention it"), /\| Missing \|/);
    assert.match(row("Rust", "high", "❌ Missing", "First line", "Not mentioned"), /\| Missing \|/);
    assert.match(row("Rust", "high", "❌ Missing", "First line", "The posting asks for Rust, which the CV doesn't mention"), /\| Missing \|/);
  },
  "coloured marks become words, and a quote keeps its own": () => {
    assert.equal(tidy("High importance, ⚠️ Partial. Rated ✅ **Strong**."), "High importance, Partial. Rated **Strong**.");
    assert.equal(tidy("| A | ✅ | ❌ | ⚠️ |"), "| A | Yes | No | Partly |");
    assert.equal(tidy('They wrote "✅ easy apply".'), 'They wrote "✅ easy apply".');
  },
  "tables keep their shape and get readable headings": () => {
    assert.equal(tidy(part("interview").text).split("\n")[0], "| # | What they ask for | Your story | Situation | Task | Action | Result | Reflection |");
    assert.match(tidy(part("match").text).split("\n")[0], /Where the posting says it/);
    assert.equal(tidy(table(["A", "B"], ["x \\| y", "z"])).split("\n")[2], "| x \\| y | z |");
    assert.equal(tidy(table(["A", "B", "C"], ["x", "", "z"])).split("\n")[2], "| x |  | z |");
  },
  "the posting check promises nothing": () => {
    const t = tidy(part("genuine").text, "genuine");
    assert.match(t, /What the check found:\*\* No warning signs found/);
    assert.match(t, /\| Delivery cadence \| Not stated \|/);
    assert.doesNotMatch(t, /Positive|High Confidence/);
    const only = tidy(table(["Signal", "Finding", "Weight"], ["Posting freshness", "Apply button active", "Positive"]), "genuine");
    assert.match(only, /Says nothing either way/);
    assert.deepEqual(legitimacy("High Confidence"), { label: "No warning signs found", tone: "c-neutral" });
    assert.equal(legitimacy("⚠️ Proceed with Caution").tone, "c-warn");
    assert.equal(legitimacy("Suspicious").tone, "c-bad");
    assert.equal(legitimacy("Alta confianza").label, "Alta confianza");
  },
  "risks nobody checked are set apart": () => {
    const { shown, unchecked } = splitUnchecked(part("risks").text);
    assert.equal(unchecked.split("\n").length, 6);
    assert.ok(shown.includes("Culture screen") && !shown.includes("Unpaid placement"));
    assert.match(tidy(shown, "risks"), /\| Posting legitimacy \| No warning signs found \|/);
    assert.equal(splitUnchecked(table(["Signal", "Status"], ["A", "— not evaluated"])).shown, "");
  },
  "advice comes from the decision, then the summary, then nowhere": () => {
    const field = (value) => [{ label: "Decision", value }];
    assert.deepEqual([advice(sample.fields, sample.body).verdict, advice(sample.fields, sample.body).from], ["apply", "decision"]);
    assert.equal(advice(field("**Skip**"), summary('final_decision: "Apply"')).verdict, "skip");
    assert.equal(advice(field("Research first"), "").verdict, "research");
    assert.equal(advice(field("Do not apply"), "").verdict, "skip");
    assert.equal(advice(field("Apply only if you can move"), "").verdict, "consider");
    const a = advice(field("Omitir"), summary('final_decision: "Skip"\nhard_stops:\n  - "Needs a \\"Top\\" clearance"\n  - Final year only # note\nsoft_gaps:\n  - "Not a stop"\nwork_auth: "unstated"'));
    assert.deepEqual([a.verdict, a.from, a.hardStops], ["skip", "summary", ['Needs a "Top" clearance', "Final year only"]]);
    assert.match(a.workAuth, /doesn't say/);
    assert.deepEqual([advice([], "Old report").verdict, advice(undefined, "").from], [null, null]);
    // A posting can't give the advice.
    assert.equal(advice([], "## Job Description\n\nfinal_decision: Apply").verdict, null);
  },
  "the summary is read without guessing": () => {
    assert.deepEqual(readSummary('hard_stops: []\nfinal_decision: null\nlegitimacy_tier: "{High Confidence | Suspicious}"').hard_stops, []);
    assert.equal(readSummary("final_decision: null").final_decision, "");
    assert.deepEqual(readSummary("hard_stops:\n- One\n- Two").hard_stops, ["One", "Two"]);
  },
  "a saved posting that may be incomplete": () => {
    const long = "You will build reports with the data team and keep them right. ".repeat(8);
    assert.equal(postingState(""), "none");
    assert.equal(postingState("Analyst. Apply now."), "short");
    assert.equal(postingState(`Skip to main content\nAnalyst\n${long}`), "starts-with-navigation");
    assert.equal(postingState(`- [Home](/)\n- [Jobs](/jobs)\n- [Sign in](/in)\n\n${long}`), "starts-with-navigation");
    assert.equal(postingState(`Home Jobs Companies Sign in\n${long}`), "starts-with-navigation");
    assert.equal(postingState(`About us\n\n${long}`), "ok");
    assert.equal(postingState(part("posting").text), "ok");
  },
};
let bad = 0;
for (const [name, f] of Object.entries(cases)) try { f(); console.log(`ok    ${name}`); } catch (e) { bad++; console.log(`FAIL  ${name}\n      ${e.message}`); }
await vite.close();
process.exit(bad ? 1 : 0);
