// Find jobs: the student list, what postings ask for, and adding jobs. The people, companies and
// postings are made up; the four postings are the kinds that are easy to get wrong.
export function pretend(t, o) {
  if (!o.finder) return;
  const url = (n) => `https://jobs.example.com/${n}`;
  const job = (n, company, role, location = "Pune") => ({ url: url(n), company, role, location, done: false, postedAt: "2026-12-2" + n });
  const said = (id, label, kind, quote, from = "posting", x = {}) => ({ id, label, kind, quote, from, ...x });
  const read = (early, says, unknown = []) => ({ read: true, source: "saved", at: "2026-12-26T10:00:00Z", says, unknown, early });
  const title = (early, says = []) => ({ read: false, source: null, at: null, says, unknown: [], early });
  t.inbox = [
    job(1, "Nimbus", "QA Engineer", "Hyderabad"), job(2, "Tarang", "Backend Developer", "Gurgaon"), job(3, "Kestrel", "Software Intern"), job(4, "Quill", "Data Engineer"),
    job(5, "Nimbus", "QA Engineer", "Chennai"), job(6, "Marigold", "Python Developer"),
  ];
  t.scores = Object.fromEntries([1, 2, 3, 4, 5, 6].map((n) => [url(n), { score: 4, reason: "Title matches" }]));
  t.reqs = {
    [url(1)]: read("asks", [said("years", "Asks for 3+ years", "asks", "3+ years of experience in QA or SDET roles.", "posting", { min: 3, max: null, firm: true })], ["Degree"]),
    [url(5)]: read("asks", [said("years", "Asks for 3+ years", "asks", "3+ years of experience in QA or SDET roles.", "posting", { min: 3, max: null, firm: true })]),
    [url(2)]: read("says", [said("fresher", "Freshers", "open", "Freshers can apply."), said("college", "Limited to IITs, NITs, BITS, IIITs", "limits", "Only candidates from IITs, NITs, BITS or IIITs.", "posting", { firm: true, colleges: ["IITs"] })]),
    [url(3)]: read("says", [said("intern", "Internship", "open", "Software Intern", "title"), said("third-year", "Third-year students", "open", "Open to third-year B.Tech students.")]),
    [url(4)]: title("unread"),
    [url(6)]: read("silent", [], ["Years of experience", "Degree", "Year of study", "College limits"]),
  };
  t.more.push((m, ok, say) => {
    const a = m.latex;
    if (a?.action === "tracker" && a.op === "fit") { ok({ scores: t.scores, roles: 1, error: null }); return true; }
    if (a?.action === "find-requirements") { ok({ jobs: t.reqs }); return true; }
    if (a?.action === "find-read-postings") {
      t.readAsked = a.urls;
      say({ id: m.id, status: 200, event: { type: "reading", done: 0, total: a.urls.length } });
      const end = () => { t.reqs = { ...t.reqs, [url(4)]: read("says", [said("final-year", "Final-year students", "open", "Final-year students can apply.")]) }; ok({ jobs: t.cantRead ? {} : { [url(4)]: t.reqs[url(4)] }, failed: t.cantRead ? { [url(4)]: "site" } : {}, stopped: false }); };
      if (t.holdRead) t.endRead = end; else end();
      return true;
    }
    if (m.route === "explore/add" && t.addFails) { ok({ added: 0, error: "One job has no place." }); return true; }
    if (m.route === "explore" && t.offers) { setTimeout(() => { say({ id: m.id, status: 200, event: { kind: "done", offers: t.offers } }); say({ id: m.id, status: 200, end: true }); }, 20); return true; }
    return false;
  });
}

export const cases = ({ open, assert }) => {
  const rows = (p) => p.js(() => [...document.querySelectorAll(".item .tk-open")].map((e) => e.textContent));
  const row = (p, role) => p.js((r) => [...document.querySelectorAll(".item.act")].find((e) => e.querySelector(".tk-open")?.textContent === r)?.innerText.replace(/\s+/g, " ") ?? "", role);
  const radio = (p, group, name) => p.until(`"${name}" in ${group}`, (g, n) => { const b = [...document.querySelectorAll(`[aria-label="${g}"] [role=radio]`)].find((e) => e.textContent === n); b?.click(); return b?.getAttribute("aria-checked") === "true"; }, group, name);
  const on = (p, role, button) => p.until(`"${button}" on ${role}`, (r, b) => { const x = [...document.querySelectorAll(".item.act")].find((e) => e.querySelector(".tk-open")?.textContent === r); const hit = [...(x?.querySelectorAll("button") ?? [])].find((q) => q.textContent.trim().startsWith(b)); hit?.click(); return !!hit; }, role, button);
  const start = async (o = {}) => { const p = await open(false, { finder: true, ...o }); await p.says("Asks for 3+ years"); return p; };

  return {
    "find: a title match doesn't hide that a job asks for years or limits colleges": async () => {
      const p = await start();
      const qa = await row(p, "QA Engineer"), be = await row(p, "Backend Developer");
      assert.match(qa, /Close title match/); assert.match(qa, /Asks for 3\+ years/);
      assert.match(be, /Limited to IITs, NITs, BITS, IIITs/); assert.match(be, /Freshers/);
      assert.equal(await p.has("Strong match"), false);
      assert.match(await row(p, "Data Engineer"), /Requirements not read/);
      await on(p, "Backend Developer", "What it asks for");
      await p.says("Only candidates from IITs, NITs, BITS or IIITs.");
      assert.equal(await p.js(() => /\beligible\b|you can apply|you qualify/i.test(document.querySelector(".list").innerText)), false, "it never says someone can apply");
    },
    "find: what a silent posting leaves out is said, not guessed": async () => {
      const p = await start();
      assert.match(await row(p, "Python Developer"), /Doesn't say who can apply/);
      await on(p, "Python Developer", "What it asks for");
      await p.says("years of experience, degree, year of study, college limits");
    },
    "find: the student list sorts by what is written, and the choice is kept": async () => {
      const p = await start();
      await radio(p, "Which jobs to show", "Student jobs");
      await p.says("Says it's for students or freshers");
      assert.deepEqual((await rows(p)).sort(), ["Backend Developer", "Data Engineer", "Python Developer", "Software Intern"], "jobs that ask for years are put away");
      await p.click("Show");
      await p.until("the ones put away", () => [...document.querySelectorAll(".item .tk-open")].some((e) => e.textContent === "QA Engineer"));
      await radio(p, "Kind of student", "Third-year internships");
      assert.equal(await p.js(() => document.querySelector(".tk-part + .item .tk-open").textContent), "Software Intern");
      assert.deepEqual(await p.js(() => [JSON.parse(localStorage.getItem("jd.inboxView")), JSON.parse(localStorage.getItem("jd.inboxLevel"))]), ["student", "third"]);
      await radio(p, "Which jobs to show", "All jobs");
      await p.until("every job again", () => document.querySelectorAll(".item .tk-open").length === 5);
    },
    "find: postings are read only when asked, with progress and Stop": async () => {
      const p = await start();
      assert.equal(await p.js(() => window.t.readAsked ?? null), null, "nothing is fetched by itself");
      await p.js(() => { window.t.holdRead = true; });
      await p.click("Read what 1 job asks for");
      await p.says("Reading postings: 0 of 1");
      assert.equal(await p.has("Stop"), true);
      assert.deepEqual(await p.js(() => window.t.readAsked), ["https://jobs.example.com/4"], "only the one nobody has read");
      await p.js(() => window.t.endRead());
      await p.says("Read 1 posting.");
      assert.match(await row(p, "Data Engineer"), /Final-year students/);
    },
    "find: a posting that can't be read says what to do": async () => {
      const p = await start();
      await p.js(() => { window.t.cantRead = true; });
      await p.click("Read what 1 job asks for");
      await p.says("1 couldn't be read");
      await on(p, "Data Engineer", "What it asks for");
      await p.says("can't read this site by itself");
    },
    "find: one role listed in two cities is one row, and both can be opened": async () => {
      const p = await start();
      assert.equal((await rows(p)).filter((r) => r === "QA Engineer").length, 1);
      await on(p, "QA Engineer", "Listed 2 times");
      await p.until("both", () => [...document.querySelectorAll(".item .tk-open")].filter((e) => e.textContent === "QA Engineer").length === 2);
      assert.equal(await p.has("Chennai"), true);
    },
    "find: Add a job has the link, text and file, and the LinkedIn alert": async () => {
      const p = await start();
      await p.click("Add a job");
      await p.says("Paste its link or its text, or open its file.");
      await p.click("Paste a LinkedIn alert");
      await p.says("Open the alert email from LinkedIn");
      await p.key("Escape", 27);
      await p.until("no dialog", () => !document.querySelector(".scrim.on"));
    },
    "find: results stay when they could not be added": async () => {
      const p = await start();
      await p.js(() => { window.t.addFails = true; window.t.offers = [{ url: "https://jobs.example.com/90", company: "Solstice", title: "Analyst", location: "Pune", postedAt: "", ats: "lever", source: "x" }]; });
      await p.click("Search job sites");
      await p.says("Search finished: 1 new job");
      await p.click("Add all to inbox");
      await p.says("One job has no place.");
      assert.equal(await p.has("Solstice"), true); assert.equal(await p.has("Added 0"), false);
    },
    "find: the scan settings are folded away, and all still there": async () => {
      const p = await start();
      assert.equal(await p.js(() => document.querySelector(".find-more").open), false);
      await p.js(() => document.querySelector(".find-more > summary").click());
      for (const x of ["Include the hiring map", "Look for new jobs and tell me", "Past month", "sends search filters and dates to career-ops.org", "No scan finds every job"]) await p.says(x);
    },
  };
};
