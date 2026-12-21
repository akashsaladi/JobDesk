// The CV pre-check runs before a tailored-CV run spends any AI tokens. It must
// find exactly the entries the post-AI title check would stop on, and its fix
// must write only what the user typed, where the core parser will read it.
// The real core functions are used, so a change to the core's cv.md rules
// shows up here.
import { test } from "node:test";
import assert from "node:assert/strict";
import path from "node:path";
import { applyCvFixes, cvHash, findCvBlockers, loadPreflightCore } from "../../src/lib/cv-preflight.mjs";

const REPO = path.resolve(import.meta.dirname, "../../..");
const core = await loadPreflightCore(REPO);

const CV = [
  "# CV -- Fixture",
  "",
  "## Work Experience",
  "",
  "### Lab (UROP) -- City",
  "",
  "**Undergraduate Researcher: Quantum Anomaly Detection**",
  "",
  "- Built an 8-qubit autoencoder.",
  "",
  "### Acme -- Remote",
  "",
  "**Engineer**",
  "Jan 2024 - Present",
  "",
  "- Shipped things.",
  "",
  "### Startup -- City",
  "",
  "- No title line at all.",
  "",
  "## Education",
  "",
  "- B.Tech (2023 - present)",
].join("\n");

test("the blockers are the entries with no title or no dates line", () => {
  const issues = findCvBlockers(CV, core);
  assert.deepEqual(issues.map((i) => [i.index, i.kind, i.needs]), [
    [0, "experience-dates", ["dates"]],
    [2, "experience-title", ["title", "dates"]],
  ]);
  assert.match(issues[0].message, /Undergraduate Researcher: Quantum Anomaly Detection/);
  assert.match(issues[0].message, /no dates/);
});

test("a complete CV has no blockers", () => {
  const complete = CV
    .replace("**Undergraduate Researcher: Quantum Anomaly Detection**\n", "**Undergraduate Researcher: Quantum Anomaly Detection**\nAug 2026 - Dec 2026\n")
    .replace("### Startup -- City\n\n- No title line at all.\n\n", "");
  assert.deepEqual(findCvBlockers(complete, core), []);
});

test("inline dates on the title line are dates, not a gap", () => {
  const inline = "## Experience\n\n### Inline Co -- City\n**Intern** (Jun 2023 - Aug 2023)\n\n- Did work.\n";
  assert.deepEqual(findCvBlockers(inline, core), []);
});

test("the fix writes the typed dates under the title, and the gap is gone", () => {
  const applied = applyCvFixes(CV, core, [
    { index: 0, dates: "  Aug 2026 -  Dec 2026 " },
    { index: 2, title: "Founding Engineer", dates: "2022 - 2023" },
  ], "2026-12-19");
  assert.equal(applied.ok, true);
  const lines = applied.text.split("\n");
  const title = lines.indexOf("**Undergraduate Researcher: Quantum Anomaly Detection**");
  assert.deepEqual(lines.slice(title + 1, title + 3), ["Aug 2026 - Dec 2026", "<!-- Dates user-stated 2026-12-19. -->"]);
  const startup = lines.indexOf("### Startup -- City");
  assert.deepEqual(lines.slice(startup + 1, startup + 5), ["", "**Founding Engineer**", "2022 - 2023", "<!-- Dates user-stated 2026-12-19. -->"]);
  assert.deepEqual(findCvBlockers(applied.text, core), []);
  // Nothing else moved: every original line is still there, in order.
  const original = CV.split("\n");
  let at = 0;
  for (const line of lines) if (line === original[at]) at++;
  assert.equal(at, original.length);
});

test("the fix keeps CRLF line endings", () => {
  const crlf = CV.replace(/\n/g, "\r\n");
  const applied = applyCvFixes(crlf, core, [{ index: 0, dates: "Aug 2026 - Dec 2026" }, { index: 2, title: "Engineer", dates: "2022" }], "2026-12-19");
  assert.equal(applied.ok, true);
  assert.equal(applied.text.includes("\n") && !/[^\r]\n/.test(applied.text), true);
});

test("dates with no year, markup or several lines are refused, not written", () => {
  for (const dates of ["Present", "", "**Aug 2026**", "<b>2026</b>", "a".repeat(80)]) {
    const applied = applyCvFixes(CV, core, [{ index: 0, dates }, { index: 2, title: "Engineer", dates: "2022" }], "2026-12-19");
    assert.equal(applied.ok, false, `accepted ${JSON.stringify(dates)}`);
    assert.equal(applied.index, 0);
  }
  const noTitle = applyCvFixes(CV, core, [{ index: 0, dates: "2026" }, { index: 2, dates: "2022" }], "2026-12-19");
  assert.equal(noTitle.ok, false);
  assert.equal(noTitle.index, 2);
});

test("an answer for an entry that has no gap is refused", () => {
  const applied = applyCvFixes(CV, core, [{ index: 1, dates: "2020 - 2021" }], "2026-12-19");
  assert.equal(applied.ok, false);
  assert.match(applied.error, /changed since this form opened/);
  assert.equal(applyCvFixes(CV, core, [{ index: 0, dates: "2026" }, { index: 0, dates: "2026" }], "2026-12-19").ok, false);
  assert.equal(applyCvFixes(CV, core, [], "2026-12-19").ok, false);
});

test("cvHash changes with the text", () => {
  assert.equal(cvHash(CV), cvHash(CV));
  assert.notEqual(cvHash(CV), cvHash(`${CV}\n`));
});
