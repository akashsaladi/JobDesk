// Haveloc: signing in is noticed, jobs come in at once with the newest first, news reaches the
// person, and a page that is still loading is never read as "no jobs". The portal is made up.
import fs from "node:fs";
import path from "node:path";

const READER = fs.readFileSync(path.join(import.meta.dirname, "../../src-tauri/src/haveloc_read.js"), "utf8");

export function pretend(t, o) {
  if (!o.haveloc) return;
  const base = "https://placements.haveloc.com", h = (t.haveloc = { signedIn: true, at: null, reads: [], saved: [], jobs: [], ...o.haveloc });
  const link = (n) => `${base}/jobs/details?jid=${n}`;
  const known = new Set((h.known ?? []).map(link));
  h.add = (n, role, posted, status = "Open For Applications") => h.jobs.unshift({ link: link(n), company: `Firm ${n}`, role, posted, status, applyBy: "" });
  for (const j of h.start ?? []) h.add(...j);
  t.native = (cmd, args) => {
    if (cmd === "haveloc_open") { if (args.show) h.at = h.signedIn ? `${base}/jobs` : `${base}/login`; return { base }; }
    if (cmd === "haveloc_where") return h.at;
    if (cmd === "haveloc_done") { h.done = (h.done ?? 0) + 1; return null; }
    if (cmd === "haveloc_read") { h.reads.push(args.url); return { ok: true, url: args.url, text: "x" }; }
  };
  t.more.push((m, ok) => {
    const a = m.latex;
    if (a?.action !== "haveloc") return false;
    if (a.step === "list") ok(h.signedIn ? { signin: "", problem: h.problem ?? "", jobs: h.problem ? [] : h.jobs, total: h.jobs.length } : { signin: "signin", problem: "", jobs: [], total: null });
    else if (a.step === "rows") {
      const added = a.jobs.filter((j) => !known.has(j.link));
      for (const j of [...added].reverse()) { known.add(j.link); t.inbox = [...t.inbox, { url: j.link, company: j.company, role: j.role, done: false, postedAt: j.posted }]; }
      const answer = () => ok({ added, already: a.jobs.length - added.length, changed: 0, unread: added.map((j) => j.link) });
      answer();
    } else if (a.step === "posting") { h.saved.push(a.job.link); ok({ saved: true }); }
    else ok({ ref: null });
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
    "haveloc: someone who never chose is asked about checking by itself": async () => {
      const p = await open(false, { before: { "haveloc.asha": { on: true, auto: 0, signedIn: true, last: 1 } }, haveloc: {} });
      await p.click("Check every hour and tell me");
      await p.says("Checked every hour while Job Desk is open");
      assert.deepEqual(await p.js(() => { const x = JSON.parse(localStorage.getItem("jd.haveloc.asha")); return [x.auto, x.chosen]; }), [1, true]);
    },
  };
};
