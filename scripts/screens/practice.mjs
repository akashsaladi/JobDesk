// A practice interview with all the feedback at the end.
export function pretend(t) {
  t.more.push((m, ok) => {
    const a = m.latex;
    if (a?.action === "kit-practice-ready") return ok({ about: "This interview is about your route planner.", note: null, projects: ["Route planner"], project: "Route planner", questions: ["Why Python?", "What failed?", "What would you change?"].slice(0, a.count) }), true;
    if (a?.action === "kit-practice-review") return ok({ file: "interview-prep/sessions/x.md", summary: "Say the result first.", items: a.turns.filter((x) => x.a).map(() => ({ feedback: "Good start.", rating: "solid", tags: [] })) }), true;
    if (a?.action === "kit-practice-end") return ok({ file: "interview-prep/sessions/x.md", answered: a.turns.filter((x) => x.a).length }), true;
    return false;
  });
}
export const cases = ({ open, assert }) => ({
  "practice: all answers first, then one run for the feedback": async () => {
    const p = await open(false, { start: "Interview prep", resumes: true });
    await p.click("Practice interview"); await p.click("My resume"); await p.click("3"); await p.click("All at the end");
    await p.says("about your route planner");
    await p.click("Start practice");
    for (const q of ["Why Python?", "What failed?", "What would you change?"]) {
      await p.says(q);
      await p.until("the answer box", (x) => { const b = document.querySelector(".kit textarea"); if (!b || !document.body.innerText.includes(x)) return false; Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value").set.call(b, `I tested it. ${x}`); b.dispatchEvent(new Event("input", { bubbles: true })); return true; }, q);
      await p.click("Send answer");
    }
    await p.says("Pick one to see the feedback");
    assert.equal(await p.has("Good start."), false, "the person judges first");
    await p.click("Show all the feedback now");
    await p.says("Say the result first.");
    assert.equal((await p.calls("kit-practice")).length, 0);
    assert.equal((await p.calls("kit-practice-review")).length, 1);
  },
});
