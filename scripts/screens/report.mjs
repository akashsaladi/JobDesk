// The job report on the job page: advice apart from the person's own status, plain words, tables
// that fit, and the stored report one press away. The jobs and the reports are made up.
export function pretend(t, o) {
  if (!o.reportView) return;
  const { fields = [], legitimacy, unscored = [] } = o.reportView;
  for (const n of unscored) t.apps.find((a) => a.n === n).score = "N/A";
  t.more.push((m, ok) => {
    if (m.lib !== "report-header") return false;
    ok({ title: "Fit", fields, legitimacy, body: o.report });
    return true;
  });
}

const table = (head, ...rows) => [head, head.map(() => "---"), ...rows].map((r) => `| ${r.join(" | ")} |`).join("\n");
const BODY = `## A) Role Summary

${table(["Field", "Value"], ["**Archetype**", "Data Analyst"], ["**Domain**", "Retail"])}

## B) Match with CV

${table(["Requirement", "Importance", "Match", "JD signal", "Evidence / gap"],
    ["SQL reporting", "critical", "✅ Strong", "First duty named", "Built weekly sales reports for the shop team, and kept them right for a year"],
    ["Work authorization", "high", "❌ Missing", "—", "The posting is silent on sponsorship"],
    ["Kubernetes", "high", "❌ Missing", "Second duty named", "The CV doesn't mention it"])}

+0 lower-importance requirements not listed

## F) Interview Plan

${table(["#", "JD Requirement", "STAR+R Story", "S", "T", "A", "R", "Reflection"],
    ["1", "SQL reporting", "Shop reports", "Reports came late every week", "Make them on time", "Moved the queries to a nightly job", "Ready each Monday", "Would ask the readers first, lastcolumnword"])}

Run \`/career-ops cover nimbus\`

## G) Posting Legitimacy

**Assessment:** High Confidence

${table(["Signal", "Finding", "Weight"], ["Posting freshness", "Apply button active", "Positive"])}

## Verdict (lead)

**Skip.** Block G returned High Confidence, but the job needs a clearance.

## Risk Summary

${table(["Signal", "Status"], ["Culture screen", "✅ pass"], ["Unpaid placement", "— not evaluated"])}

## Bewertung der Firma

Eine kleine Firma. <script>window.hacked = 1</script><img src=x onerror="window.hacked = 1">

## Keyword Coverage

_Scanned: cv.md._

SQL

## Job Description (archived verbatim)

Skip to main content
Home
Jobs
Sign in

QA Engineer at Nimbus

## Responsibilities

Test things.

## Machine Summary

\`\`\`yaml
final_decision: "Skip"
hard_stops:
  - "Needs a security clearance"
work_auth: "unstated"
\`\`\`
`;

export const cases = ({ open, assert }) => {
  const at = async (score, { report = BODY, ...view } = {}) => {
    const p = await open(false, { start: "My jobs", resumes: true, jobs: [["8", "Nimbus", "QA Engineer", "Evaluated", score]], report, reportView: { fields: [{ label: "Decision", value: "Skip" }], legitimacy: "High Confidence", ...view } });
    await p.job("Nimbus");
    await p.until("the report", () => !!document.querySelector(".report"));
    return p;
  };
  const small = (p) => p.js(() => { Object.assign(document.querySelector(".window").style, { width: "1024px", height: "576px", right: "auto", bottom: "auto" }); });
  const details = (p, title) => p.until(title, (x) => { const s = [...document.querySelectorAll(".rep-more > summary")].find((e) => e.textContent === x); s?.click(); return !!s; }, title);
  const noStatus = async (p) => assert.equal(await p.js(() => window.t.calls.some((c) => c.route === "status")), false, "the status was left alone");
  const shut = (p) => p.until("the dialog to close", () => !document.querySelector(".scrim.on"));

  return {
    "report: advice to skip is seen first, and applying asks": async () => {
      const p = await at(4.4);
      await small(p);
      assert.ok(await p.js(() => { const r = document.querySelector(".rep-advice h2").getBoundingClientRect(); return r.top >= 0 && r.bottom <= 576; }), "the advice is on the first screen");
      const card = await p.js(() => document.querySelector(".rep-advice").innerText);
      assert.match(card, /The report suggests skipping this job/);
      assert.match(card, /Needs a security clearance/);
      assert.match(card, /The decision is yours/);
      assert.match(await p.js(() => document.querySelector(".page.on").innerText), /Your status:/);
      const apply = () => p.js(() => { const b = [...document.querySelectorAll(".split-actions .btn")].find((e) => e.textContent === "Apply with Job Desk"); return b.classList.contains("primary"); });
      assert.equal(await apply(), false, "applying isn't the main button");
      await p.click("Apply with Job Desk");
      await p.says("Apply anyway?");
      assert.equal(await p.has("scored 4.4"), false, "a good score isn't given as the reason");
      await p.click("Don't apply");
      await shut(p);
      await noStatus(p);
    },
    "report: a weak score has no green ring, and no score says so": async () => {
      const ring = (p) => p.js(() => {
        const e = document.createElement("i"); e.style.color = "var(--ok)"; document.body.append(e);
        const ok = getComputedStyle(e).color; e.remove();
        const box = document.querySelector(".fit-ring");
        return { green: getComputedStyle(box.querySelector(".ring")).backgroundImage.includes(ok), text: box.innerText };
      });
      const p = await at(3.1, { fields: [], report: "## Notes\n\nFine." });
      assert.deepEqual([(await ring(p)).green, /Weak fit/.test((await ring(p)).text)], [false, true]);
      await p.click("Apply with Job Desk");
      await p.says("Apply to a weak fit?");
      await p.says("scored 3.1 out of 5");
      await p.close();
      const good = await at(4.5, { fields: [], report: "## Notes\n\nFine." });
      assert.equal((await ring(good)).green, true);
      await good.close();
      const none = await at(4, { fields: [], unscored: ["8"], report: "## Notes\n\nFine." });
      assert.match((await ring(none)).text, /Not checked/);
      await none.says("This report gives no fit score");
      await noStatus(none);
    },
    "report: a job nobody checked says so, and can be checked from its page": async () => {
      const p = await open(false, { start: "My jobs", resumes: true, report: "Moved to My jobs from the inbox without a fit check.", reportView: { fields: [{ label: "Decision", value: "Not checked yet" }], unscored: ["1"] } });
      await p.js(() => { const a = window.t.apps.find((x) => x.n === "1"); a.status = "Evaluated"; a.url = "https://example.com/jobs/acme"; });
      await p.click("Reload");
      await p.job("Acme");
      await p.says("This job hasn't been checked yet");
      assert.equal(await p.has("no clear advice"), false);
      assert.equal(await p.has("checked 20"), false, "it was added, not checked");
      await p.click("Check fit");
      await p.until("the check to start", () => window.t.runs.some((r) => r.body.kind === "evaluate" && r.body.input === "https://example.com/jobs/acme"));
      await p.says("Checking…");
    },
    "report: internal words stay in the original report": async () => {
      const p = await at(4.4);
      // Only what can be seen: innerText may count the words of a closed part.
      const text = () => p.js(() => { const w = document.createTreeWalker(document.querySelector(".report"), NodeFilter.SHOW_TEXT), all = []; while (w.nextNode()) if (w.currentNode.parentElement.checkVisibility()) all.push(w.currentNode.data); return all.join(" ").replace(/\s+/g, " "); });
      const shown = await text();
      for (const x of ["Archetype", "Block G", "STAR+R", "career-ops", "cv.md", "final_decision", "High Confidence", "A) Role", "lower-importance", "Skip to main content", "Unpaid placement"]) assert.ok(!shown.includes(x), `${x} is not shown`);
      for (const x of ["Role type", "How your resume matches", "Is the posting genuine?", "They can't show that a job is safe or real", "Says nothing either way", "No warning signs found"]) assert.ok(shown.includes(x), `${x} is shown`);
      const match = await p.js(() => [...document.querySelectorAll(".rt tbody tr")].map((r) => r.innerText.replace(/\s+/g, " ")));
      assert.ok(match.some((r) => /Work authorization/.test(r) && /Not stated/.test(r) && !/Missing/.test(r)), "a silent posting isn't a missing point");
      assert.ok(match.some((r) => /Kubernetes/.test(r) && /Missing/.test(r)), "a real gap is still one");
      await p.click("Original report");
      const all = await text();
      for (const x of ["Archetype", "Block G returned High Confidence", "career-ops cover nimbus", "final_decision", "Skip to main content", "+0 lower-importance"]) assert.ok(all.includes(x), `${x} is in the original`);
      assert.equal(await p.js(() => document.querySelector(".rep-bar button").getAttribute("aria-pressed")), "true");
      await p.click("Original report");
      await p.says("The report suggests skipping this job");
    },
    "report: the match and story tables fit a small window with every column": async () => {
      const p = await at(4.4);
      await small(p);
      await p.until("cards instead of columns", () => getComputedStyle(document.querySelector(".rt.some tr")).display === "block");
      const seen = await p.js(() => {
        const main = document.querySelector(".main");
        return {
          page: main.scrollWidth - main.clientWidth,
          tables: [...document.querySelectorAll(".rt.some")].map((t) => {
            const r = t.getBoundingClientRect(), box = t.querySelector(".rt-in");
            return { over: box.scrollWidth - box.clientWidth, hint: t.querySelector(".rt-hint").hidden, cells: [...t.querySelectorAll("td > div")].filter((d) => d.textContent).every((d) => { const c = d.getBoundingClientRect(); return c.width > 40 && c.left >= r.left && c.right <= r.right + 1; }) };
          }),
          names: [...document.querySelectorAll(".rt.some")].at(-1).querySelectorAll("td")[3].dataset.label,
        };
      });
      assert.ok(seen.page <= 0, "the page doesn't move sideways");
      assert.equal(seen.tables.length, 2);
      for (const t of seen.tables) assert.deepEqual([t.over <= 1, t.hint, t.cells], [true, true, true]);
      assert.equal(seen.names, "Situation");
      await p.says("lastcolumnword");
      // The posting check has three columns, so it stays a table with a name.
      assert.match(await p.js(() => [...document.querySelectorAll(".rt:not(.some) .rt-in")].map((e) => `${e.tabIndex} ${e.getAttribute("role")} ${e.getAttribute("aria-label")}`).join("\n")), /0 region Table: Is the posting genuine\?/);
    },
    "report: tabs by the arrow keys, and the closed parts open": async () => {
      const p = await at(4.4);
      const tab = () => p.js(() => { const e = document.activeElement; return [e.textContent, e.getAttribute("aria-selected"), e.tabIndex]; });
      await p.js(() => document.querySelector("[role=tab][aria-selected=true]").focus());
      await p.key("ArrowRight", 39);
      await p.until("the second tab", () => document.activeElement.getAttribute("aria-selected") === "true" && document.activeElement.textContent === "Tailored resume");
      await p.key("End", 35);
      await p.until("the last tab", () => document.querySelector("[role=tab][aria-selected=true]").textContent === "Notes");
      await p.key("ArrowRight", 39);
      await p.until("the first tab again", () => document.querySelector("[role=tab][aria-selected=true]").textContent === "Fit report");
      assert.deepEqual(await tab(), ["Fit report", "true", 0]);
      // Enter opens a closed part, like any other.
      await p.js(() => [...document.querySelectorAll(".rep-more > summary")].find((e) => e.textContent === "The posting as it was saved").focus());
      await p.key("Enter", 13);
      const opened = (title) => p.until(`${title} to open`, (x) => [...document.querySelectorAll(".rep-more")].some((e) => e.open && e.querySelector("summary").textContent === x), title);
      await opened("The posting as it was saved");
      await p.says("it seems to start with the site's menu");
      await p.says("Responsibilities");
      await p.click("Open the original posting");
      assert.match(await p.js(() => window.t.link), /example\.com\/jobs\/8/);
      await details(p, "Technical data");
      await opened("Technical data");
      await p.says("final_decision");
      await details(p, "Points nobody checked");
      await opened("Points nobody checked");
      await p.says("Unpaid placement");
    },
    "report: an old one in another language shows everything, and its code stays text": async () => {
      const p = await at(4.4, { fields: [], legitimacy: undefined, report: "Kurz gesagt: passt.\n\n## Bewertung der Firma\n\nEine kleine Firma. <script>window.hacked = 1</script><img src=x onerror=\"window.hacked = 1\">\n\n## Gehalt\n\nNicht genannt." });
      for (const x of ["Kurz gesagt", "Bewertung der Firma", "Gehalt", "Nicht genannt", "<script>window.hacked = 1</script>", "This report gives no clear advice"]) await p.says(x);
      assert.equal(await p.js(() => window.hacked), undefined);
      assert.equal(await p.js(() => document.querySelectorAll(".report script, .report .md img").length), 0);
    },
  };
};
