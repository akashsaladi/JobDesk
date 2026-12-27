// Screens that must not claim more than they know: Home's next job, Insights, Follow-ups,
// the health check and the notes in a resume. The person and the companies are made up.
export function pretend(t, o) {
  if (!o.trust) return;
  Object.assign(t, { stats: {}, followups: [], doctor: [], late: [] }, o.trust);
  if (o.trust.cv) t.cv = o.trust.cv;
  for (const [n, notes] of Object.entries(o.trust.notes ?? {})) t.apps.find((a) => a.n === n).notes = notes;
  for (const n of o.trust.unscored ?? []) t.apps.find((a) => a.n === n).score = "N/A";
  if (o.trust.limit) window.__jdHealthLimit = o.trust.limit;
  // A list is given out one by one, and its last one stays. "wait": answered by t.late, "fail": an error.
  const next = (l) => (l.length > 1 ? l.shift() : l[0]);
  t.more.push((m, ok, say) => {
    if (m.route === "patterns" && "patterns" in o.trust) { ok({ available: true, patterns: t.patterns }); return true; }
    if (m.route === "stats" && o.trust.stats) { ok(t.stats); return true; }
    if (m.route === "upskill" && o.trust.upskill) { ok(t.upskill); return true; }
    if ((m.route !== "followups" && m.route !== "doctor") || !t[m.route].length) return false;
    const a = next(t[m.route]);
    if (a === "wait") t.late.push((json) => ok(json));
    else if (a.error) say({ id: m.id, status: 500, json: a });
    else ok(a);
    return true;
  });
}

export const cases = ({ open, assert, sleep }) => {
  const ALL = ["1", "2", "3", "4", "5", "6", "7"];
  /** Home with only these jobs undecided: the rest have been sent. */
  const home = (jobs, trust = {}) => open(false, { start: "Home", resumes: true, alsoSent: ALL, jobs, trust });
  const card = async (p) => { await p.until("the next job", () => !!document.querySelector(".card.next")); return p.js(() => document.querySelector(".card.next").innerText.replace(/\s+/g, " ")); };
  const patterns = (found) => open(false, { start: "Insights", trust: { patterns: found } });
  const stats = (tracker, funnel, rest = {}) => ({ available: true, stats: { tracker: { total: 2, avgScore: 4, topScore: 4, activeApps: 1, ...tracker }, funnel: { everApplied: 1, everResponded: 0, everInterview: 0, everOffer: 0, responseRate: 0, interviewRate: 0, smallSample: true, ...funnel }, ...rest } });
  const tool = (p, name) => p.until(name, (n) => { const c = [...document.querySelectorAll(".card.tool")].find((e) => e.innerText.startsWith(n)); c?.click(); return !!c; }, name);
  const shut = (p) => p.until("the dialog to close", () => !document.querySelector(".scrim.on"));
  const press = (p, sel, key) => p.js((s, k) => { const e = document.querySelector(s); e.focus(); e.dispatchEvent(new KeyboardEvent("keydown", { key: k, bubbles: true, cancelable: true })); }, sel, key);
  const CLEAR = { available: true, onboardingNeeded: false, missing: [], unpersonalized: [], warnings: [] };
  const NONE = { ...CLEAR, available: false };

  return {
    "trust: Home doesn't tell you to apply to a weak fit": async () => {
      const p = await home([["8", "Nimbus", "QA Engineer", "Evaluated", 3.6]]);
      const said = await card(p);
      assert.match(said, /worth a second look/i);
      assert.match(said, /Nimbus, QA Engineer Best of the jobs you haven't decided on, but a weak fit \(3\.6 out of 5\)\. Read the report/);
      assert.equal(await p.has("Apply to"), false);
      assert.equal(/ready to apply/i.test(await p.js(() => document.body.innerText)), false);
      await p.says("1 to decide on");
      await p.says("Not applied yet");
      assert.equal(await p.js(() => document.querySelector('.score[aria-label^="Fit 3.6"]').getAttribute("aria-label")), "Fit 3.6 out of 5, weak fit");
    },
    "trust: Home puts a good fit forward, and one the report skips after the others": async () => {
      let p = await home([["8", "Nimbus", "QA Engineer", "Evaluated", 4.2]]);
      assert.match(await card(p), /Good fit to look at next: Nimbus, QA Engineer Fit 4\.2 out of 5/);
      const jobs = [["8", "Nimbus", "QA Engineer", "Evaluated", 4.8]], trust = { notes: { 8: "SKIP: needs a private-note clearance" } };
      p = await home(jobs, trust);
      const said = await card(p);
      assert.match(said, /The report advises skipping this one/);
      assert.doesNotMatch(said, /Good fit|clearance/);
      p = await home([...jobs, ["9", "Cumulus", "Tester", "Evaluated", 4.1]], trust);
      assert.match(await card(p), /Good fit to look at next: Cumulus, Tester/);
    },
    "trust: a job without a check isn't counted as checked, and opens with Space": async () => {
      const p = await home([["8", "Nimbus", "QA Engineer", "Evaluated"]], { unscored: ["8"] });
      assert.match(await card(p), /not checked yet/i);
      assert.equal(await p.js(() => [...document.querySelectorAll(".stat")].find((e) => e.innerText.includes("Jobs checked")).querySelector("b").textContent), "7");
      await press(p, ".item.job", " ");
      await p.until("the job", () => !document.querySelector(".card.next") && document.body.innerText.includes("Nimbus"));
    },
    "trust: patterns below the limit are said in words": async () => {
      for (const n of [0, 1, 4]) {
        const p = await patterns({ error: `Not enough data: ${n}/5 applications sent. Keep applying and come back later.`, current: n, threshold: 5 });
        await p.says(`Not enough applications yet. Patterns need 5 sent applications; you have sent ${n}.`);
        const all = await p.js(() => document.querySelector(".main").innerText);
        assert.doesNotMatch(all, /\{|threshold|undefined/);
      }
      const p = await patterns({ error: "No applications found in tracker.", noData: true });
      await p.says("Patterns need 5 sent applications.");
    },
    "trust: real patterns are shown in words, and odd ones don't break the screen": async () => {
      let p = await patterns({ metadata: { total: 9 }, funnel: { applied: 5, interview: 1 }, scoreComparison: { positive: { avg: 4.4, count: 1 }, negative: { avg: 0, count: 0 } }, recommendations: [{ action: "Look at the filters in portals.yml -- 3/9 were too far away", reasoning: "Three were abroad." }, null] });
      await p.says("Look at the filters in your job preferences: 3/9 were too far away");
      await p.says("Moved forward: 4.4 out of 5 (1 job)");
      await p.says("Applied: 5 · Interview: 1");
      assert.equal(await p.js(() => document.querySelector(".full-data").open), false);
      p = await patterns({ funnel: null, scoreComparison: "?", recommendations: {}, techStackGaps: [1] });
      await p.says("Nothing stands out yet.");
    },
    "trust: an empty step of the funnel has no bar, and rates are out of 100": async () => {
      const p = await open(false, { start: "Insights", trust: { stats: stats({}, { responseRate: 1, interviewRate: 50 }, { followups: { appliedWithoutFollowup: 1 } }) } });
      await p.says("1 application has had no follow-up yet.");
      const bars = await p.js(() => Object.fromEntries([...document.querySelectorAll('.row[role=img]')].map((e) => [e.getAttribute("aria-label"), e.querySelector(".bar b").getBoundingClientRect().width])));
      assert.equal(bars["Offer: 0 of 2"], 0);
      assert.equal(bars["Replied: 0 of 2"], 0);
      assert.ok(bars["Applied: 1 of 2"] > 0);
      const rate = (label) => p.js((l) => [...document.querySelectorAll(".stat")].find((e) => e.innerText.includes(l)).querySelector("b").textContent, label);
      assert.equal(await rate("Got a reply"), "1%");
      assert.equal(await rate("Reached interview"), "50%");
      const q = await open(false, { start: "Insights", trust: { stats: stats({}, {}) } });
      await q.says("Got a reply");
      assert.equal(await q.js(() => [...document.querySelectorAll(".stat")].find((e) => e.innerText.includes("Got a reply")).querySelector("b").textContent), "0%");
    },
    "trust: numbers that could not be read aren't called too few": async () => {
      const p = await open(false, { start: "Insights", trust: { stats: { available: false, stats: null }, upskill: { available: false, reason: "unparseable", data: null } } });
      await p.says("Your numbers could not be read.");
      await p.says("The skills could not be read.");
      assert.equal(await p.has("Not enough data yet"), false);
      assert.equal(await p.has("unparseable"), false);
      await p.js(() => { window.t.stats = { available: true, stats: { tracker: { total: 0 }, funnel: {} } }; });
      await p.click("Try again");
      await p.says("Not enough data yet. Check a few jobs first.");
    },
    "trust: follow-ups promise nothing, and a slow computer can try again": async () => {
      const up = { num: 1, date: "2026-03-01", company: "Acme", role: "Backend Engineer", status: "Applied", daysSinceApplication: 1, followupCount: 0, urgency: "waiting", daysUntilNext: 6 };
      const p = await open(false, { start: "Follow-ups", resumes: true, trust: { followups: [{ error: "followup-cadence.mjs timed out after 12s" }] } });
      await p.says("Your computer took too long to work out the dates.");
      await p.says("you decide whether to write");
      const all = await p.js(() => document.querySelector(".main").innerText);
      assert.doesNotMatch(all, /doubles|\.mjs/);
      await p.js((u) => { window.t.followups = [{ available: true, upcoming: [u], entries: [] }]; }, up);
      await p.click("Try again");
      await p.says("applied 1 day ago");
      assert.equal(await p.has("took too long"), false);
      await press(p, ".item.act [role=button]", "Enter");
      await p.says("Tailored resume");
    },
    "trust: a follow-up that is due is due, not sent": async () => {
      const due = { num: 1, company: "Acme", role: "Backend Engineer", status: "applied", daysSinceApplication: 12, followupCount: 1, urgency: "overdue", daysUntilNext: -2, contacts: [{ name: "Ravi", email: "ravi@example.com" }], followups: [{ date: "2026-12-09", channel: "Email", contact: "Ravi" }] };
      const p = await open(false, { start: "Follow-ups", trust: { followups: [{ available: true, entries: [due], upcoming: [] }] } });
      await p.says("Due now");
      await p.says("2 days late");
      await p.says("Ravi (ravi@example.com)");
      await p.says("9 Dec 2026");
      assert.equal(await p.has("Nothing to follow up yet"), false);
      assert.equal(await p.js(() => window.t.calls.find((c) => c.route === "followups").query.full), "1", "the short answer leaves out what was sent");
    },
    "trust: follow-ups that take long say so": async () => {
      const p = await open(false, { start: "Follow-ups", trust: { followups: ["wait"] } });
      assert.equal(await p.has("Still working it out"), false);
      await p.until("the words for a long wait", () => [...document.querySelectorAll("[role=status]")].some((e) => e.innerText.includes("Still working it out...")));
      await p.js(() => window.t.late.forEach((f) => f({ available: true, upcoming: [], entries: [] })));
      await p.says("Nothing to follow up yet");
      assert.equal(await p.has("Still working it out"), false);
    },
    "trust: a health check without an answer is not an all-clear": async () => {
      const p = await open(false, { start: "More tools", trust: { doctor: [NONE] } });
      await tool(p, "Health check");
      await p.says("The check didn't finish, so Job Desk can't say whether everything is set up.");
      assert.equal(await p.has("Everything needed is in place"), false);
      await p.js((c) => { window.t.doctor = [{ ...c, warnings: ["No PDF maker was found"] }]; }, CLEAR);
      await p.click("Try again");
      await p.says("No PDF maker was found");
      assert.equal(await p.has("Everything needed is in place"), false);
      await p.click("Done");
      await shut(p);
      await p.js((c) => { window.t.doctor = [c]; }, CLEAR);
      await tool(p, "Health check");
      await p.says("Everything needed is in place.");
      await p.click("Done");
      await p.js(() => { window.t.doctor = [{ error: "The engine stopped." }]; });
      await tool(p, "Health check");
      await p.says("The check couldn't run");
      await p.click("Close");
      await shut(p);
    },
    "trust: the health check speaks plainly, and folds the engine's own notes away": async () => {
      const p = await open(false, { start: "More tools", trust: { doctor: [{ available: true, onboardingNeeded: false, missing: [], unpersonalized: [
        { path: "modes/_profile.md", reason: "still has 6 unfilled sections: 6 on template, 0 missing (naturalLevel, exitNarrative)", impact: "evaluations score against the template author's targeting, not yours" },
        { path: "modes/_brief.md", reason: "still identical to the shipped template", impact: "triage reads literal {placeholders}" }], warnings: ["6 CLI skill entrypoints are a stub. Repair them: node -e 'import(...)'"] }] } });
      await tool(p, "Health check");
      await p.says("Fit checks already go by the jobs you chose.");
      await p.says("Technical notes (2)");
      assert.equal(await p.has("node -e"), false);
      assert.equal(await p.has("template author"), false);
      await p.js(() => document.querySelector(".health summary").click());
      await p.says("node -e");
    },
    "trust: a running health check can be left, and a late answer stays away": async () => {
      const p = await open(false, { start: "More tools", trust: { doctor: ["wait"] } });
      const late = async () => { await p.js((c) => window.t.late.splice(0).forEach((f) => f(c)), CLEAR); await sleep(200); assert.equal(await p.js(() => !!document.querySelector(".scrim.on")), false, "it stays closed"); };
      await tool(p, "Health check");
      await p.says("Checking");
      assert.equal(await p.js(() => document.querySelector(".health").getAttribute("aria-busy")), "true");
      await p.key("Escape", 27);
      await shut(p);
      await late();
      await tool(p, "Health check");
      await p.says("Checking");
      await p.click("Cancel");
      await shut(p);
      await late();
      await tool(p, "Health check");
      await p.says("Checking");
      await p.js(() => document.querySelector(".scrim.on").dispatchEvent(new MouseEvent("mousedown", { bubbles: true })));
      await shut(p);
      await late();
    },
    "trust: a health check that never ends is given up": async () => {
      const p = await open(false, { start: "More tools", trust: { doctor: ["wait"], limit: 300 } });
      await tool(p, "Health check");
      await p.says("The check didn't finish");
      await p.js((c) => window.t.late.splice(0).forEach((f) => f(c)), CLEAR);
      await sleep(200);
      assert.equal(await p.has("Everything needed is in place"), false, "a late answer changes nothing");
    },
    "trust: a comment in the resume file is shown as a note, and stays in the file": async () => {
      const cv = "# Asha Rao\n\n<!-- Imported from resume.pdf.\nAssumed: graduation year 2027 -->\n\n## Projects\n- Route planner, which finds bus routes with fewer changes.\n\n```html\n<!-- kept as code -->\n```\n";
      const p = await open(false, { start: "My profile", trust: { cv } });
      const check = async () => {
        await p.says("Notes left in your resume file");
        assert.deepEqual(await p.js(() => [...document.querySelectorAll(".resume-notes li")].map((e) => e.textContent)), ["Imported from resume.pdf.\nAssumed: graduation year 2027"]);
        assert.equal(await p.js(() => { const e = document.querySelector(".card.md").cloneNode(true); e.querySelectorAll("pre").forEach((x) => x.remove()); return /<!--|Imported/.test(e.textContent); }), false);
        assert.ok(await p.js(() => document.querySelector(".card.md pre").textContent.includes("<!-- kept as code -->")));
      };
      await check();
      await p.click("Job preferences");
      await p.until("the notes to go", () => !document.querySelector(".resume-notes"));
      await p.js(() => [...document.querySelectorAll('[role=tab]')].find((b) => b.textContent === "Resume").click());
      await check();
      await p.js(() => document.querySelector(".resume-notes button").click());
      await p.until("the whole text to edit", (x) => document.querySelector("textarea")?.value === x, cv);
    },
  };
};
