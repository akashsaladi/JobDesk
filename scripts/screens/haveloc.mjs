// Haveloc: signing in is noticed, jobs come in at once with the newest first, news reaches the
// person, and a page that is still loading is never read as "no jobs". The portal is made up.
import fs from "node:fs";
import path from "node:path";

const script = (f) => fs.readFileSync(path.join(import.meta.dirname, "../../src-tauri/src", f), "utf8");
const READER = script("haveloc_read.js"), GO = script("haveloc_go.js");

export function pretend(t, o) {
  if (!o.haveloc) return;
  const base = "https://placements.haveloc.com", h = (t.haveloc = { signedIn: true, at: null, reads: [], saved: [], jobs: [], ...o.haveloc });
  const link = (n) => `${base}/jobs/details?jid=${n}`;
  const known = new Set((h.known ?? []).map(link));
  h.add = (n, role, posted, status = "Open For Applications") => h.jobs.unshift({ link: link(n), company: `Firm ${n}`, role, posted, status, applyBy: "" });
  for (const j of h.start ?? []) h.add(...j);
  if (h.mine) t.inbox = h.mine;
  t.native = (cmd, args) => {
    if (cmd === "haveloc_open") { if (args.show) h.at = h.signedIn ? `${base}/jobs` : `${base}/login`; return { base }; }
    if (cmd === "haveloc_where") return h.at;
    if (cmd === "haveloc_done") { h.done = (h.done ?? 0) + 1; return null; }
    if (cmd === "haveloc_read") { h.reads.push(args.url); return h.slow ? new Promise((done) => setTimeout(() => done({ ok: true, url: args.url, text: "x" }), h.slow)) : { ok: true, url: args.url, text: "x" }; }
  };
  t.more.push((m, ok) => {
    const a = m.latex;
    if (a?.action !== "haveloc") return false;
    if (a.step === "list") ok(h.signedIn ? { signin: "", problem: h.problem ?? "", jobs: h.problem ? [] : h.jobs, total: h.jobs.length } : { signin: "signin", problem: "", jobs: [], total: null });
    else if (a.step === "rows") {
      const added = a.jobs.filter((j) => !known.has(j.link));
      for (const j of [...added].reverse()) { known.add(j.link); t.inbox = [...t.inbox, { url: j.link, company: j.company, role: j.role, done: false, postedAt: j.posted }]; }
      const answer = () => ok({ added, already: a.jobs.length - added.length, changed: 0, unread: (h.bad ? a.jobs.filter((j) => !h.saved.includes(j.link)) : added).map((j) => j.link) });
      answer();
    } else if (a.step === "posting") { if (h.why && (!h.bad || h.bad.map(link).includes(a.job.link))) { h.tried = (h.tried ?? 0) + 1; ok({ saved: false, why: h.why, ...h.with }); } else { h.saved.push(a.job.link); ok({ saved: true }); } }
    else ok({ ref: h.saved.includes(a.url) ? `local:jds/${new URL(a.url).searchParams.get("jid")}.md` : null });
    return true;
  });
}

export const cases = ({ open, assert }) => {
  const on = (x = {}) => ({ "haveloc.asha": { on: true, auto: 0, chosen: true, signedIn: true, ...x } });
  const rows = (p) => p.js(() => [...document.querySelectorAll(".item .tk-open")].map((e) => e.textContent));
  const list = [[1, "Old Role", "2026-12-20"], [2, "Same Day First", "2026-12-27"], [3, "Same Day Last", "2026-12-27"]];
  const page = (p, html) => p.js((src, body) => { document.body.innerHTML = body; return (0, eval)(src.replace("__BASE__", JSON.stringify(location.origin))); }, READER, html);
  const table = (body) => `<div class="jobs-count">2 Jobs Listed</div><table><thead><tr><th>Title</th><th>Salary</th><th>Apply Before</th></tr></thead><tbody>${body}</tbody></table>`;

  return {
    "haveloc: a page that is still loading is not a page without jobs": async () => {
      const p = await open(false, {});
      await p.says("Find jobs");
      const slogan = await page(p, `<nav>Home Jobs</nav><div class="jobs-count">0 Jobs Listed</div><div class="haveloc-message-loader" role="status" aria-label="Loading"><p>Less admin. More impact.</p></div>`);
      assert.equal(slogan.loading, true);
      const session = await page(p, `<div class="dot-pulse dot-pulse--page"></div>`);
      assert.equal(session.loading, true);
      assert.equal((await page(p, table(""))).busy, true, "the count is there, the rows are not");
      const ready = await page(p, table("<tr><td><div>Acme</div><div>Engineer</div></td><td>12 LPA</td><td>30 Dec 2026</td></tr>"));
      assert.equal(ready.loading || ready.busy, false);
      assert.equal(ready.tables[0][1][0], "Acme | Engineer");
      // A job's own page: read once its headings are there, even while a part of it still loads.
      await p.js(() => history.replaceState({}, "", "/jobs/details?jid=1"));
      const early = await page(p, `<p>Loading job details…</p>`);
      assert.equal(early.loading, true);
      await p.js(() => { performance.now = () => 1000; });
      assert.equal((await page(p, `<nav>Home Jobs</nav>`)).loading, true, "only the menu is there yet");
      // The page is drawn before its words have come: their names stand in for them.
      assert.equal((await page(p, `<p>detail.loading</p>`)).loading, true);
      assert.equal((await page(p, `<a>detail.backLink</a><p>Acme</p><h1>Engineer</h1><p>12 LPA</p><p>CTC</p><p>detail.stats.applyBy</p>`)).loading, true);
      assert.equal((await page(p, `<h1>Couldn't load this job</h1><button>Try again</button>`)).loading, false, "Haveloc gave up");
      assert.equal((await page(p, `<p>This job doesn't exist.</p>`)).loading, false);
      assert.equal((await page(p, `<p>Acme</p><p>12 LPA</p><p>CTC</p>`)).loading, false, "the pay's name is English in every language");
      assert.equal((await page(p, `<a>back to jobs</a><p>Apply by</p><p>30 Dec</p><h2>Attachments</h2><p>Detail.pdf</p><p>List.xlsx</p>`)).loading, false, "a file's name is not a missing word");
      // Not waited for without end.
      await p.js(() => { performance.now = () => 21000; });
      assert.equal((await page(p, `<nav>Home Jobs</nav>`)).loading, false);
      const drawn = await page(p, `<a>back to jobs</a><p>Acme</p><h1>Engineer</h1><p>Apply by</p><p>30 Dec</p><div role="status" aria-label="Loading rounds"></div>`);
      assert.equal(drawn.loading, false);
      // From another page the job is opened without loading the site again, and waited for anew.
      const went = await p.js((src) => {
        const heard = [];
        addEventListener("popstate", (e) => heard.push(e.state.idx));
        history.replaceState({ idx: 4 }, "", "/home"); window.__same = 1; performance.now = () => 24000;
        (0, eval)(src.replace("__TO__", JSON.stringify(location.origin + "/jobs/details?jid=2&juuid=u2")));
        performance.now = () => 25000;
        return { heard, at: location.pathname + location.search, idx: history.state.idx, same: window.__same };
      }, GO);
      assert.deepEqual(went, { heard: [5], at: "/jobs/details?jid=2&juuid=u2", idx: 5, same: 1 });
      assert.equal((await page(p, `<nav>Home Jobs</nav>`)).loading, true, "it has only just been opened");
      await p.js(() => history.replaceState({}, "", "/"));
      const empty = await page(p, `<div>0 Jobs Listed</div><table><tr><th>Title</th></tr></table><p>No jobs found</p>`);
      assert.equal(empty.loading || empty.busy, false);
    },
    "haveloc: a sync shows the jobs at once, newest first": async () => {
      const p = await open(false, { before: on(), haveloc: { start: list } });
      await p.says("College placements (Haveloc)");
      await p.click("Sync now");
      await p.says("Same Day Last");
      assert.deepEqual((await rows(p)).slice(0, 3), ["Same Day Last", "Same Day First", "Old Role"]);
      await p.until("the postings are read", () => window.t.haveloc.saved.length === 3);
      assert.match(await p.js(() => window.t.haveloc.reads[0]), /sort=jobPostedDate%2Cdesc/);
      assert.match(await p.js(() => window.t.haveloc.saved[0]), /jid=3$/, "the newest is read first");
      await p.says("Last synced");
      await p.until("the hidden window is closed", () => window.t.haveloc.done >= 1);
    },
    "haveloc: signing in is noticed, and the jobs come by themselves": async () => {
      const p = await open(false, { before: on({ signedIn: false }), haveloc: { signedIn: false, start: list } });
      await p.click("Sign in");
      await p.says("Waiting for you to sign in");
      assert.equal(await p.has("Same Day Last"), false);
      await p.js(() => { window.t.haveloc.signedIn = true; window.t.haveloc.at = "https://placements.haveloc.com/jobs"; });
      await p.says("Signed in to Haveloc");
      await p.says("Same Day Last");
    },
    "haveloc: a new job, and one that opens, reach the person": async () => {
      const status = { "https://placements.haveloc.com/jobs/details?jid=1": "Yet to Open" };
      const p = await open(false, { before: on({ status }), haveloc: { known: [1], start: [[1, "Waited For", "2026-12-20"], [2, "Brand New", "2026-12-27"]] } });
      await p.js(() => { Document.prototype.hasFocus = () => false; });
      await p.click("Sync now");
      await p.until("the computer's notification", () => window.t.notices.length === 1);
      const [n] = await p.js(() => window.t.notices);
      assert.match(n.title, /1 new Haveloc job, 1 now open/);
      assert.match(n.body, /Brand New at Firm 2/); assert.match(n.body, /Waited For at Firm 1/);
      await p.click("See them");
      await p.until("the Haveloc jobs on their own", () => !document.body.innerText.includes("Analyst"));
      await p.click("Sync now");
      await p.says("No new Haveloc jobs");
      assert.equal(await p.js(() => window.t.notices.length), 1, "nothing is told twice");
    },
    "haveloc: an unreadable page is said, never shown as no jobs": async () => {
      const p = await open(false, { before: on(), haveloc: { problem: "Haveloc could not load its job list. Try again in a few minutes." } });
      await p.click("Sync now");
      await p.says("The last sync didn't finish. Haveloc could not load its job list.");
      assert.equal(await p.has("No new Haveloc jobs"), false);
    },
    "haveloc: a check reads the posting first, and never gives the AI the link": async () => {
      const mine = [{ url: "https://placements.haveloc.com/jobs/details?jid=7", company: "Firm 7", role: "Early Bird", done: false }];
      const p = await open(false, { before: on(), haveloc: { mine, slow: 300 } });
      await p.says("Early Bird");
      await p.click("Check fit"); await p.click("Check fit");
      await p.says("Reading Firm 7 on Haveloc");
      await p.until("the check", () => window.t.runs.length === 1);
      const [ran] = await p.ran();
      assert.equal(ran.input, "local:jds/7.md"); assert.match(ran.sourceUrl, /jid=7$/);
      assert.equal((await p.ran()).length, 1, "two presses are one check");
      assert.equal(await p.js(() => window.t.haveloc.reads.length), 1);
    },
    "haveloc: a posting that can't be read starts no check, and says why": async () => {
      const mine = [{ url: "https://placements.haveloc.com/jobs/details?jid=7", company: "Firm 7", role: "Early Bird", done: false }];
      const p = await open(false, { before: on(), haveloc: { mine, why: "signin" } });
      await p.says("Early Bird");
      await p.click("Check fit");
      await p.says("Could not check Firm 7");
      await p.says("Haveloc signed you out");
      await p.says("Sign in on the Haveloc card in Find jobs");
      assert.equal((await p.ran()).length, 0);
      await p.until("the card asks for the sign-in", () => [...document.querySelectorAll("button")].some((b) => b.textContent.trim() === "Sign in"));
    },
    "haveloc: what a check saw instead of the posting is said, and a sync that can't read any stops": async () => {
      const p = await open(false, { before: on(), haveloc: { why: "moved", with: { at: "/student-payments" }, start: [...Array(9)].map((_, i) => [i + 1, `Role ${i + 1}`, "2026-12-20"]) } });
      await p.click("Sync now");
      await p.says("Last synced");
      await p.until("the sync ends", () => !document.body.innerText.includes("Reading job"));
      assert.equal(await p.js(() => window.t.haveloc.tried), 3);
      await p.click("Check fit");
      await p.says("such as a payment or a form, then check the job again. (It opened /student-payments.)");
      assert.equal((await p.ran()).length, 0);
    },
    "haveloc: jobs that can't be read don't hold back the others": async () => {
      const p = await open(false, { before: on(), haveloc: { why: "failed", bad: [9, 8, 7], start: [...Array(9)].map((_, i) => [i + 1, `Role ${i + 1}`, "2026-12-20"]) } });
      await p.click("Sync now");
      await p.until("three tries", () => window.t.haveloc.tried === 3 && !document.body.innerText.includes("Reading job"));
      assert.equal(await p.js(() => window.t.haveloc.saved.length), 0);
      await p.click("Sync now");
      await p.until("the others", () => window.t.haveloc.saved.length === 6);
    },
    "haveloc: signed out while the jobs are read is said": async () => {
      const p = await open(false, { before: on(), haveloc: { why: "signin", start: list } });
      await p.click("Sync now");
      await p.says("Sign in to Haveloc again");
      await p.says("Same Day Last");
      assert.equal(await p.js(() => window.t.haveloc.tried), 1);
    },
    "haveloc: a job can be checked while the others are being read": async () => {
      const p = await open(false, { before: on(), haveloc: { slow: 400, start: [...Array(12)].map((_, i) => [i + 1, `Role ${i + 1}`, "2026-12-20"]) } });
      await p.click("Sync now");
      await p.says("Reading job 2 of 12");
      // The oldest is read last by the sync.
      await p.js(() => { const row = [...document.querySelectorAll(".item")].find((e) => /Firm 1(?!\d)/.test(e.textContent)); [...row.querySelectorAll("button")].find((b) => /Check fit/.test(b.textContent)).click(); });
      await p.until("the check", () => window.t.runs.length === 1);
      assert.equal((await p.ran())[0].input, "local:jds/1.md");
      assert.ok(await p.js(() => window.t.haveloc.saved.length) < 10, "it did not wait for the whole sync");
      await p.until("the sync goes on to its end", () => window.t.haveloc.saved.length >= 12);
    },
    "haveloc: someone who never chose is asked about checking by itself": async () => {
      const p = await open(false, { before: { "haveloc.asha": { on: true, auto: 0, signedIn: true, last: 1 } }, haveloc: {} });
      await p.click("Check every hour and tell me");
      await p.says("Checked every hour while Job Desk is open");
      assert.deepEqual(await p.js(() => { const x = JSON.parse(localStorage.getItem("jd.haveloc.asha")); return [x.auto, x.chosen]; }), [1, true]);
    },
  };
};
