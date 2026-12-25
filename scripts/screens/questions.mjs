// The day's questions, a practice test, and every page with nothing odd on it.
export function pretend(t) {
  const card = (id, q, o = {}) => ({ id, q, points: ["It has rows", "It is fast"], topic: "sql", level: "basic", label: "", notes: [], removable: false, jobs: [], state: "new", said: null, ...o });
  const cards = [card("a", "What is an index?"), card("b", "What is a join?")];
  const problems = { patterns: [{ id: "arrays", name: "Arrays", cue: "A repeat.", word: null, problems: [{ id: "two", title: "Two Sum", level: "easy", url: "https://leetcode.com/problems/two-sum/", hint: "Use a dictionary.", state: "new" }] }], today: { done: [], next: ["two"] }, solved: 0, helped: 0, total: 1 };
  t.more.push((m, ok) => {
    const a = m.latex;
    if (a?.action === "kit-questions") return ok({ topics: [{ id: "sql", name: "SQL", on: true, total: 2, known: 0, learning: 0, fresh: 2 }], questions: cards, today: ["a", "b"], more: [], job: null }), true;
    if (a?.action === "kit-question-answer") { cards.find((c) => c.id === a.id).said = a.said; return ok({}), true; }
    if (a?.action === "kit-mock-home") return ok({ sections: [{ id: "quant", name: "Quantitative", about: "Percent", count: 9, last: null }], tests: [], made: [], problems, job: null }), true;
    if (a?.action === "kit-mock-make") return ok({ names: { quant: "Quantitative" }, questions: [{ id: "1", section: "quant", q: "What is 10% of 50?", options: ["5", "10", "15", "50"], right: 0, why: "50 / 10 = 5." }, { id: "2", section: "quant", q: "What is 2 + 2?", options: ["3", "4", "5", "6"], right: 1, why: "Count it." }] }), true;
    if (a?.action === "kit-mock-save") { t.kept = a.test; return ok({ saved: true }), true; }
    if (a?.action === "kit-mock-problem") return ok({ problems: { ...problems, solved: 1 } }), true;
    if (a?.action === "kit-tests") return ok({ tests: [] }), true;
    return false;
  });
}
const ODD = /\bundefined\b|\bNaN\b|\[object Object\]|Invalid Date/;
export const cases = ({ open, assert }) => ({
  "questions: answered with the keyboard, one after the other": async () => {
    const p = await open(false, { start: "Interview prep", resumes: true });
    await p.click("Questions");
    await p.says("What is an index?");
    await p.js(() => document.activeElement?.blur());
    await p.key("Enter", 13);
    await p.says("It is fast");
    await p.key("3", 51);
    await p.says("What is a join?");
    assert.deepEqual((await p.calls("kit-question-answer")).map((c) => c.said), ["knew"]);
    await p.click("Show the answer"); await p.click("Didn't know");
    await p.says("Done for today");
  },
  "practice test: it goes on after leaving the page, and the result is kept": async () => {
    const p = await open(false, { start: "Interview prep", resumes: true });
    await p.click("Online tests"); await p.click("Practice test"); await p.click("Start the test");
    await p.says("What is 10% of 50?");
    await p.js(() => document.querySelector(".mock-options input").click());
    await p.click("Next"); await p.says("What is 2 + 2?");
    await p.click("My jobs"); await p.click("Interview prep");
    await p.click("Online tests"); await p.click("Practice test");
    await p.says("What is 2 + 2?");
    await p.click("Finish the test"); await p.says("1 of 2 right"); await p.says("Count it.");
    assert.deepEqual(await p.js(() => window.t.kept.answers.map((x) => x.ok)), [true, false]);
    await p.click("Coding problems"); await p.says("Two Sum");
  },
  "every page: nothing odd shows": async () => {
    const p = await open(false, { start: "My jobs", resumes: true });
    for (const name of ["Home", "Find jobs", "My jobs", "Resume shelf", "Interview prep", "My profile", "Insights", "Settings", "Help", "More tools"]) {
      const there = await p.js((n) => { const b = [...document.querySelectorAll("button")].find((e) => (e.textContent.trim().startsWith(n) || e.title === n || e.getAttribute("aria-label") === n) && e.offsetParent); b?.click(); return !!b; }, name);
      if (!there) continue;
      await new Promise((r) => setTimeout(r, 700));
      const text = await p.js(() => document.body.innerText);
      assert.ok(!ODD.test(text), `${name}: ${ODD.exec(text)?.[0]}`);
    }
    for (const tab of ["Guides", "Questions", "Practice interview", "My stories", "Online tests", "Plan and calendar", "After an interview"]) {
      if (tab === "Guides") await p.click("Interview prep");
      await p.click(tab);
      await new Promise((r) => setTimeout(r, 500));
      const text = await p.js(() => document.querySelector(".main, main")?.innerText ?? document.body.innerText);
      assert.ok(!ODD.test(text), `${tab}: ${ODD.exec(text)?.[0]}`);
      assert.ok(text.length > 120, `${tab} is empty`);
    }
  },
});
