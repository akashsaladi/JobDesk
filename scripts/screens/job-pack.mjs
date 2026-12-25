// The preparation for one job: made with one button, then what to do tonight comes first.
export function pretend(t, o) {
  if (!o.pack) return;
  const PACK = {
    company: "Example Labs", role: "Data Intern", date: "2026-12-20", changed: o.pack === "old", leftOut: 1, handed: { questions: true, test: true },
    skills: [
      { name: "Docker", need: "must", quote: "Experience with Docker is required", from: "posting", have: "none", evidence: "", gap: "Put the route planner in one small container." },
      { name: "Python", need: "must", quote: "clean data with Python", from: "posting", have: "strong", evidence: "- **Route planner** -- Python.", gap: "" },
    ],
    questions: [
      { q: "Why did you use Python for the route planner?", points: ["Say what you needed first.", "Say what you tried."], topic: "Python", level: "medium", why: "The posting asks for Python." },
      { q: "What does Docker do?", points: ["Say what a container is.", "Say when you would use one."], topic: "Docker", level: "basic", why: "The posting asks for Docker." },
    ],
    test: [{ section: "Python", q: "What is a list?", options: ["a", "b", "c", "d"], right: 0, why: "It is." }],
    ask: ["What does a new intern do in the first week?"],
    tonight: [
      { do: "learn", skill: "Docker", have: "none", gap: "Put the route planner in one small container." },
      { do: "practise", project: "Route planner", questions: ["Why did you use Python for the route planner?", "What does Docker do?"] },
      { do: "test", count: 1 },
    ],
  };
  t.pack = o.pack === "none" ? null : PACK;
  t.more.push((m, ok, say) => {
    const a = m.latex?.action;
    if (a === "kit-pack") { ok({ pack: t.pack }); return true; }
    if (a !== "kit-pack-make") return false;
    t.packAsked = m.latex;
    say({ id: m.id, status: 200, event: { type: "status", label: "Reading your resume and the job…" } });
    t.packReady = () => { t.pack = PACK; ok({ pack: PACK }); };
    return true;
  });
}

export const cases = ({ open, assert }) => {
  /** Interview prep, with the preparation for one job over it, drawn by the app's own modules. */
  const show = async (o) => {
    const p = await open(false, { start: "Interview prep", resumes: true, ...o });
    await p.js(async () => {
      const main = await (await fetch("/src/main.tsx")).text();
      const dep = async (name) => { const m = await import(new RegExp(`"([^"]*/${name}\\.js[^"]*)"`).exec(main)[1]); return m.default ?? m; };
      const { createElement } = await dep("react"), { createRoot } = await dep("react-dom_client");
      const { AppProvider } = await import("/src/state.tsx"), { default: JobPack } = await import("/src/pages/prep/JobPack.tsx");
      const box = document.body.appendChild(document.createElement("div"));
      box.id = "pack";
      box.style.cssText = "position: fixed; inset: 0; z-index: 60; overflow: auto; padding: 16px; background: var(--bg)";
      const job = { n: "7", date: "2026-12-20", company: "Example Labs", role: "Data Intern", score: "4.1/5", status: "Interview", pdf: "", report: "[007](../reports/007-example-labs-2026-12-20.md)", notes: "", url: "" };
      createRoot(box).render(createElement(AppProvider, null, createElement(JobPack, { job })));
    });
    return p;
  };
  const tab = (p, name) => p.until(`the tab "${name}"`, (x) => document.querySelector(".tab.on")?.textContent === x, name);
  return {
    "job pack: one button makes it, and tonight comes first": async () => {
      const p = await show({ pack: "none" });
      await p.says("uses your AI plan once");
      await p.click("Prepare me for this job");
      await p.until("the run to start", () => !!window.t.packReady);
      assert.equal(await p.js(() => window.t.packAsked.report), "reports/007-example-labs-2026-12-20.md");
      await p.says("Preparing you…");
      await p.js(() => window.t.packReady());
      await p.says("Close the biggest gap: Docker");
      assert.match(await p.js(() => document.querySelector("#pack .jp").firstElementChild.innerText), /^tonight/i);
      assert.equal(await p.js(() => document.querySelectorAll("#pack .jp-tonight li").length), 3);
      assert.match(await p.js(() => document.querySelector("#pack .proof").textContent), /^Route planner -- Python\.$/);
    },
    "job pack: its buttons open the practice, the test and the daily questions": async () => {
      const p = await show({ pack: "ready" });
      await p.click("Practise these");
      await tab(p, "Practice interview");
      await p.click("Take the test");
      await tab(p, "Online tests");
      await p.click("Practise a few each day");
      await tab(p, "Questions");
    },
    "job pack: a changed resume is said, and it fits a phone": async () => {
      const p = await show({ pack: "old", phone: true, start: "" });
      await p.says("Your resume changed since this was made");
      assert.equal(await p.js(() => { const b = document.getElementById("pack"); return b.scrollWidth > b.clientWidth; }), false, "nothing is wider than the screen");
    },
  };
};
