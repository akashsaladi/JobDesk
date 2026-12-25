// Settings: the model and the effort of each AI assistant. The model names are made up.
export function pretend(t) {
  const all = ["low", "medium", "high", "max"];
  t.ai = {
    claude: {
      name: "Claude Code", auto: "Large Two, medium effort", canType: false, efforts: all, chosen: { model: null, effort: null },
      models: [{ id: "large-2", name: "Large Two", note: "for hard work", efforts: all, effort: "medium" }, { id: "small-2", name: "Small Two", note: "quick", efforts: [], effort: null }],
    },
    codex: { name: "Codex", auto: "the model in its own settings", canType: true, efforts: ["low", "high"], chosen: { model: "north-1", effort: "high" }, models: [{ id: "north-1", name: "North One", efforts: ["low", "high"], effort: "low" }] },
    kimi: { name: "Kimi", auto: "its usual model", canType: false, efforts: [], chosen: { model: null, effort: null }, models: [], problem: "Kimi is not signed in" },
  };
  t.more.push((m, ok, say) => {
    const a = m.latex;
    if (a?.action !== "ai-models" && a?.action !== "ai-choose") return false;
    const one = t.ai[a.cli];
    if (!one || t.aiBroken === a.action) { say({ id: m.id, error: "The program did not answer." }); return true; }
    if (a.action === "ai-choose") { one.chosen = { model: a.model, effort: a.effort }; ok({ chosen: one.chosen }); } else ok({ cli: a.cli, ...one });
    return true;
  });
}

export const cases = ({ open, assert }) => {
  /** The row of one assistant: its words, and what its two lists offer. */
  const row = (p, name) => p.js((n) => { const e = document.querySelector(`.aim-row[aria-label="${n}"]`); return { text: e.innerText.replace(/\s+/g, " "), open: e.querySelector(".aim-head").getAttribute("aria-expanded"), lists: [...e.querySelectorAll("select")].map((s) => ({ label: s.labels[0]?.textContent, value: s.value, options: [...s.options].map((o) => o.textContent) })) }; }, name);
  const pick = (p, name, label, value) => p.until(`"${value}" for ${label} of ${name}`, (n, l, v) => {
    const s = [...document.querySelectorAll(`.aim-row[aria-label="${n}"] select`)].find((e) => e.labels[0]?.textContent === l);
    if (!s || s.disabled || ![...s.options].some((o) => o.value === v)) return false;
    s.value = v;
    s.dispatchEvent(new Event("change", { bubbles: true }));
    return true;
  }, name, label, value);
  const saved = async (p) => (await p.calls("ai-choose")).map((c) => [c.cli, c.model, c.effort]);
  const show = (p, name) => p.until(`the row of ${name}`, (n) => { const b = document.querySelector(`.aim-row[aria-label="${n}"] .aim-head`); b?.click(); return !!b; }, name);

  return {
    "ai model: each assistant keeps its own model and effort, saved at once": async () => {
      const p = await open(false, { start: "Settings" });
      await p.says("Automatic now means: Large Two, medium effort.");
      const first = await row(p, "Claude Code");
      assert.match(first.text, /In use/);
      assert.deepEqual(first.lists, [
        { label: "Model", value: "", options: ["Automatic", "Large Two: for hard work", "Small Two: quick"] },
        { label: "Effort", value: "", options: ["Automatic", "Low", "Medium", "High", "Max"] },
      ]);
      await pick(p, "Claude Code", "Model", "large-2");
      await p.says("Saved.");
      assert.equal((await row(p, "Claude Code")).lists[1].options[0], "Automatic (medium)");
      await pick(p, "Claude Code", "Effort", "max");
      await p.says("Large Two, max effort");
      // A model without levels drops the one that was chosen, and says so.
      await pick(p, "Claude Code", "Model", "small-2");
      await p.says("Small Two doesn't take max effort, so effort is automatic again.");
      await p.says("This model has no effort to choose.");
      assert.deepEqual(await saved(p), [["claude", "large-2", null], ["claude", "large-2", "max"], ["claude", "small-2", null]]);
      // Another one, without switching the assistant in use.
      await p.says("North One, high effort");
      await show(p, "Codex");
      await pick(p, "Codex", "Effort", "low");
      await p.says("North One, low effort");
      assert.deepEqual((await saved(p)).at(-1), ["codex", "north-1", "low"]);
      assert.match((await row(p, "Claude Code")).text, /In use Small Two/);
      assert.doesNotMatch((await row(p, "Codex")).text, /In use/);
      assert.ok([null, '"claude"'].includes(await p.js(() => localStorage.getItem("jd.cli"))), "the assistant in use is the same");
    },
    "ai model: a typed name, a problem said plainly, and a list that can't be read": async () => {
      const p = await open(false, { start: "Settings", before: { cli: "codex" } });
      await pick(p, "Codex", "Model", "?type");
      await p.click("Use it");
      await p.says("Enter a model name.");
      assert.deepEqual(await saved(p), []);
      await p.js(() => { const e = document.querySelector(".aim-type input"); Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set.call(e, " north-2 "); e.dispatchEvent(new Event("input", { bubbles: true })); });
      await p.click("Use it");
      await p.says("Codex doesn't have this name in its list.");
      assert.deepEqual(await saved(p), [["codex", "north-2", "high"]]);
      assert.equal((await row(p, "Codex")).lists[0].value, "north-2");
      await show(p, "Kimi");
      await p.says("Kimi is not signed in. You can leave it on Automatic, or look again.");
      assert.deepEqual((await row(p, "Kimi")).lists[0].options, ["Automatic"]);
      // One that can't be saved goes back to what the engine still has.
      await p.js(() => { window.t.aiBroken = "ai-choose"; });
      await show(p, "Codex");
      await pick(p, "Codex", "Model", "");
      await p.says("That could not be saved, so the last choice still counts.");
      assert.equal((await row(p, "Codex")).lists[0].value, "north-2");
      // And with no list at all, Automatic is still there.
      await p.click("Home");
      await p.js(() => { window.t.aiBroken = "ai-models"; });
      await p.click("Settings");
      await p.says("The models of Codex could not be read.");
      await p.click("Use Automatic");
      await p.says("Saved.");
      assert.deepEqual((await saved(p)).at(-1), ["codex", null, null]);
    },
    "ai model: the phone sets the same choice and nothing is cut off": async () => {
      const p = await open(false, { start: "More", phone: true, resumes: true });
      await p.until("Settings", () => { const c = [...document.querySelectorAll(".card.tool")].find((e) => e.innerText.startsWith("Settings")); c?.click(); return !!c; });
      await p.says("This is saved on your computer");
      await pick(p, "Claude Code", "Model", "large-2");
      await p.says("Saved.");
      assert.deepEqual(await saved(p), [["claude", "large-2", null]]);
      assert.ok(await p.js(() => { const m = document.querySelector(".main"); return m.scrollWidth <= m.clientWidth && [...document.querySelectorAll(".aim select, .aim button")].every((e) => e.getBoundingClientRect().right <= innerWidth); }), "it fits 390 px");
    },
  };
};
