// Comparing jobs side by side: choosing them in My jobs and from the shortlist, what is known
// and what isn't, and a read that fails. The jobs, reports and postings are made up.
export function pretend(t, o) {
  if (!o.compare) return;
  const said = (id, label, kind, quote) => ({ id, label, kind, quote, from: "posting" });
  const asks = (says, read = true) => ({ read, source: read ? "report" : null, at: null, says, unknown: [], early: "silent" });
  const table = (rows) => `## B) Match with CV\n\n| Requirement | Importance | Match | JD signal | Evidence / gap |\n|---|---|---|---|---|\n${rows.map(([a, b, c]) => `| ${a} | ${b} | ${c} | x | y |`).join("\n")}\n`;
  const reports = {
    8: { decision: "Skip", body: table([["SQL", "high", "✅ Strong"], ["Docker", "critical", "❌ Missing"]]) },
    9: { decision: "Apply", body: table([["Python", "high", "✅ Strong"]]) },
  };
  const posts = {
    8: asks([said("years", "Asks for 3+ years", "asks", "3+ years of experience in QA."), said("college", "Limited to IITs", "limits", "Only candidates from IITs.")]),
    9: asks([said("fresher", "Freshers", "open", "Freshers can apply."), said("pay", "Pay: ₹7 LPA", "facts", "Salary: ₹7 LPA.")]),
  };
  const url = (n) => `https://jobs.example.com/${n}`;
  t.inbox = [1, 2].map((n) => ({ url: url(n), company: ["Kestrel", "Quill"][n - 1], role: ["Software Intern", "Data Engineer"][n - 1], location: "Pune", done: false }));
  t.more.push((m, ok, say) => {
    const n = (s) => Number(/\d+/.exec(String(s ?? ""))?.[0]);
    if (m.lib === "career-ops" && m.fn === "readReport") { if (t.cmpBroken) { say({ id: m.id, error: "Broken" }); return true; } ok({ content: `made up ${n(m.args?.[0])}` }); return true; }
    if (m.lib === "report-header") { const r = reports[n(m.args?.[0])]; ok({ title: "Fit", fields: r ? [{ label: "Decision", value: r.decision }] : [], legitimacy: "High Confidence", body: r?.body ?? "" }); return true; }
    const a = m.latex;
    if (a?.action === "find-report-requirements") { ok(posts[n(a.report)] ?? asks([], false)); return true; }
    if (a?.action === "find-requirements") { ok({ jobs: { [url(1)]: asks([said("intern", "Internship", "open", "Software Intern")], false), [url(2)]: asks([]) } }); return true; }
    if (a?.action === "tracker" && a.op === "fit") { ok({ scores: {}, roles: 1, error: null }); return true; }
    return false;
  });
}

export const cases = ({ open, assert }) => {
  const JOBS = [["7", "Umbra", "Analyst", "Evaluated"], ["8", "Nimbus", "QA Engineer", "Evaluated", 3.1], ["9", "Tarang", "Backend Developer", "Applied", 4.4]];
  const start = (o = {}) => open(false, { compare: true, start: "My jobs", jobs: JOBS, ...o });
  const tick = (p, company) => p.until(`${company} to tick`, (x) => { const e = [...document.querySelectorAll(".item.job[role=checkbox]")].find((r) => r.innerText.includes(x)); e?.click(); return !!e; }, `${company} ·`);
  const cells = (p, id) => p.js((r) => [...document.querySelectorAll(`[data-row="${r}"] td`)].map((e) => e.innerText.replace(/\s+/g, " ").trim()), id);
  const heads = (p) => p.js(() => [...document.querySelectorAll(".cmp thead .tk-open")].map((e) => e.textContent));
  const ready = (p) => p.until("the table to be filled", () => !!document.querySelector(".cmp") && !document.querySelector(".cmp").innerText.includes("Reading…"));
  const two = async (o) => { const p = await start(o); await p.click("Compare jobs"); await tick(p, "Nimbus"); await tick(p, "Tarang"); await p.click("Compare"); await ready(p); return p; };
  const check = (p, text) => p.js((x) => [...document.querySelectorAll(".cmp-tools label")].find((l) => l.textContent.includes(x)).querySelector("input").click(), text);

  return {
    "compare: two jobs from My jobs, with fit, gaps and who can apply": async () => {
      const p = await two();
      assert.deepEqual(await heads(p), ["QA Engineer", "Backend Developer"], "in the order they were chosen");
      assert.deepEqual(await cells(p, "fit"), ["3.1 out of 5 Weak fit", "4.4 out of 5 Good fit"]);
      assert.deepEqual(await cells(p, "gaps"), ["Docker (critical)", "No gaps listed"]);
      assert.deepEqual(await cells(p, "college"), ["Limited to IITs", "Not stated"]);
      assert.deepEqual(await cells(p, "pay"), ["Not stated", "₹7 LPA"]);
      assert.equal(await p.has("Only candidates from IITs."), false);
      await check(p, "own words");
      await p.says("Only candidates from IITs.");
      const n = await p.js(() => document.querySelectorAll("[data-row]").length);
      await check(p, "Only show what differs");
      await p.until("fewer rows", (x) => document.querySelectorAll("[data-row]").length < x, n);
      assert.equal((await cells(p, "degree")).length, 0, "a row that is the same is put away");
      assert.equal((await p.ran()).length, 0, "no AI run");
      // Opening a job and coming back finds the same comparison.
      await p.js(() => document.querySelector(".cmp thead .tk-open").click());
      await p.says("Tailored resume");
      await p.js(() => document.querySelector('.tb-btn[title^="Back"]').click());
      await ready(p);
      assert.deepEqual(await heads(p), ["QA Engineer", "Backend Developer"]);
    },
    "compare: one more can be added and one taken out": async () => {
      const p = await two();
      await p.js(() => { const s = document.querySelector(".cmp-add"); Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, "value").set.call(s, "job:7"); s.dispatchEvent(new Event("change", { bubbles: true })); });
      await p.until("three jobs", () => document.querySelectorAll(".cmp thead th").length === 3);
      await ready(p);
      await p.js(() => document.querySelector('[aria-label="Take Nimbus, QA Engineer out"]').click());
      await p.until("two jobs", () => document.querySelectorAll(".cmp thead th").length === 2);
      assert.deepEqual(await heads(p), ["Backend Developer", "Analyst"]);
      await p.js(() => document.querySelector('[aria-label^="Take Tarang"]').click());
      await p.says("Add one more job");
    },
    "compare: choosing needs two, and Cancel gives the list back": async () => {
      const p = await start();
      await p.click("Compare jobs");
      await tick(p, "Nimbus");
      await p.says("Choose at least one more.");
      assert.equal(await p.js(() => [...document.querySelectorAll(".cmp-bar button")].find((b) => b.textContent === "Compare").disabled), true);
      await p.click("Cancel");
      await p.until("rows that open", () => !document.querySelector(".item.job[role=checkbox]") && !!document.querySelector(".item.job[role=button]"));
    },
    "compare: a report that can't be read isn't shown as nothing found": async () => {
      const p = await start();
      await p.js(() => { window.t.cmpBroken = true; });
      await p.click("Compare jobs"); await tick(p, "Nimbus"); await tick(p, "Tarang"); await p.click("Compare");
      await p.says("Some of this couldn't be read.");
      assert.deepEqual(await cells(p, "gaps"), ["Couldn't be read", "Couldn't be read"]);
      await p.js(() => { window.t.cmpBroken = false; });
      await p.click("Try again");
      await p.until("the gaps", () => document.querySelector('[data-row="gaps"]').innerText.includes("Docker"));
    },
    "compare: shortlisted jobs, with what nobody has read": async () => {
      const p = await start({ start: "Find jobs", before: { "shortlist.asha": [1, 2].map((n) => ({ url: `https://jobs.example.com/${n}`, company: "x", role: "x" })) } });
      await p.click("Compare them");
      await ready(p);
      assert.deepEqual(await heads(p), ["Software Intern", "Data Engineer"]);
      assert.deepEqual(await cells(p, "fit"), ["Not checked yet", "Not checked yet"]);
      assert.deepEqual(await cells(p, "who"), ["Internship", "Not stated"]);
      assert.deepEqual(await cells(p, "years"), ["Posting not read", "Not stated"]);
      assert.equal(await p.has("Read what 1 job asks for"), true);
    },
    "compare: a small window moves the table, not the page": async () => {
      const p = await two({ size: [900, 600] });
      const w = await p.js(() => { const m = document.querySelector(".main"), t = document.querySelector(".cmp-wrap"); t.scrollTop = 200; return { page: m.scrollWidth - m.clientWidth, head: Math.abs(document.querySelector(".cmp thead th").getBoundingClientRect().top - t.getBoundingClientRect().top) }; });
      assert.ok(w.page <= 0); assert.ok(w.head <= 1, "the job names stay in sight");
    },
  };
};
