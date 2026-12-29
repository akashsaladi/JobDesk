// Checks that stop on purpose before a score: one alone, and one among all shortlisted.
// The companies are made up.
export function pretend(t, o) {
  if (!o.checks) return;
  t.asked = [];
  t.more.push((m, _ok, say) => {
    if (m.route !== "run") return false;
    t.asked.push({ url: m.body.input, say: (rest) => say({ id: m.id, status: 200, ...rest }) });
    t.asked.at(-1).say({ event: { type: "status", label: "Reading the job…" } });
    return true;
  });
  /** Ends the check that waits, with these events. */
  t.answer = (...events) => {
    const { url, say } = t.asked.shift();
    for (const event of events) {
      // As the engine does: a finished check leaves the inbox.
      if (event.type === "done") t.inbox = t.inbox.filter((j) => j.url !== url);
      say({ event });
    }
    say({ end: true });
  };
}

export const cases = ({ open, assert }) => {
  const GATED = { type: "gated", reason: "dealbreaker", message: "You said no night shifts, and this job has them. Say if you want it scored anyway", confirmationRequired: true, tokens: 900, costUsd: 0.01 };
  const DONE = { type: "done", tokens: 900, costUsd: 0.01, reportN: 9 }, BAD = { type: "error", msg: "The page could not be read." };
  const asked = (p, url) => p.until(`the check of ${url}`, (u) => window.t.asked[0]?.url === u, url);
  const answer = (p, ...events) => p.js((l) => window.t.answer(...l), events);
  const notes = (p) => p.js(() => [...document.querySelectorAll(".notes .note:not(.work)")].map((n) => ({ kind: n.className, title: n.querySelector(".nt").textContent, text: n.querySelector(".nd")?.textContent ?? "" })));
  const short = (p) => p.js(() => JSON.parse(localStorage.getItem("jd.shortlist.asha") ?? "[]").map((j) => j.url));
  const url = (n) => `https://example.com/${n}`;
  const list = (n) => Array.from({ length: n }, (_, i) => ({ url: url(i + 1), company: `Firm ${i + 1}`, role: "Analyst" }));
  const all = async (n) => {
    const p = await open(false, { start: "Find jobs", checks: true, inbox: Array(n).fill("Analyst"), before: { "shortlist.asha": list(n) } });
    await p.click("Check all shortlisted");
    return p;
  };

  return {
    "check: one that stops on purpose says why, and is neither done nor an error": async () => {
      const p = await open(false, { start: "Find jobs", checks: true });
      await p.click("Check fit");
      await asked(p, url(1));
      await answer(p, { type: "text", text: "Stopped." }, GATED);
      await p.says("Not scored: Firm 1");
      const said = await notes(p);
      assert.equal(said.length, 1);
      assert.match(said[0].kind, /\binfo\b/);
      assert.equal(said[0].text, "Stopped before scoring: The job goes against one of your dealbreakers. You said no night shifts, and this job has them. Say if you want it scored anyway. No score was made, and the job is still in your inbox.");
      assert.equal(await p.has("Checked: Firm 1"), false);
      assert.equal(await p.has("Could not check"), false);
      assert.equal(await p.js(() => !!document.querySelector(".bell.busy")), false, "nothing goes on any more");
    },
    "check: among all shortlisted, one that stops stays on the shortlist and the rest go on": async () => {
      const p = await all(3);
      await asked(p, url(1));
      await answer(p, GATED);
      await asked(p, url(2));
      await answer(p, DONE);
      await asked(p, url(3));
      await answer(p, { ...GATED, reason: "needs_confirmation", message: "The posting is closed." });
      await p.says("Checked 1 of 3");
      await p.says("2 checks stopped before scoring, so those jobs are still on your shortlist.");
      await p.says("The checked ones are in My jobs now");
      assert.equal(await p.has("could not be checked"), false);
      assert.deepEqual(await short(p), [url(1), url(3)]);
    },
    "check: one that stops doesn't count towards the two failures that hold the rest": async () => {
      const p = await all(4);
      for (const [i, event] of [BAD, GATED, BAD, DONE].entries()) { await asked(p, url(i + 1)); await answer(p, event); }
      await p.says("Checked 1 of 4 · 2 could not be checked");
      await p.says("1 check stopped before scoring, so that job is still on your shortlist.");
      assert.equal(await p.has("Two checks in a row failed"), false);
      assert.deepEqual(await short(p), [url(1), url(2), url(3)]);
    },
  };
};
