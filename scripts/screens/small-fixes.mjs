// Small things on many screens: the job list, My files, search, what happened with a job, the
// resume checks and adding an internship. The person, the files and the results are made up.
export function pretend(t, o) {
  if (!o.small) return;
  const root = "/r/people/asha";
  const f = (rel, mtime) => { const name = rel.split("/").pop(), dot = name.lastIndexOf("."); return { path: `${root}/${rel}`, rel, name, ext: dot > 0 ? name.slice(dot + 1).toLowerCase() : "", bytes: 2048, mtime }; };
  t.fileList = [
    ...Array.from({ length: 30 }, (_, i) => f(`data/cache/http/${String(i).padStart(2, "0")}a9f3c4d5e6.json`, 9000 - i)),
    f("config/profile.yml", 500), f("data/applications.md", 400), f("cv.md.bak-2026", 350), f("output/Asha_Rao_Resume.pdf", 300), f("output/Asha_Rao_Resume.html", 299), f("reports/001-acme.md", 200), f("jds/nimbus-intern.md", 100), f("cv.md", 50),
  ];
  if (o.cv) t.cv = o.cv;
  t.more.push((m, ok) => {
    const a = m.latex;
    if (a?.action === "files") { ok({ root, files: t.fileList, cut: false, limit: 3000 }); return true; }
    if (a?.action === "checks" && a.check === "ats") {
      ok({ score: 99, grade: "A", pass: true, from: "pdf", file: "x.pdf", issues: o.clean ? [] : [
        { level: "info", text: "No phone number found. Many application forms expect one." },
        { level: "warn", text: "Icons come out as stray characters when an ATS reads the PDF." },
      ] });
      return true;
    }
    if (a?.action === "checks" && a.check === "all") { ok({ items: [], counts: { fail: 0, warn: 0 }, ats: null, keywords: null, resume: "x.pdf", cover: null }); return true; }
    return false;
  });
}

export const cases = ({ open, assert }) => {
  const start = (o = {}) => open(false, { small: true, resumes: true, start: "My jobs", ...o });
  const checks = (p) => p.js(() => window.t.calls.filter((c) => c.latex?.action === "checks").map((c) => c.latex));
  const search = async (p, text) => {
    await p.click("Search or jump to");
    await p.until("the search box", (v) => { const e = document.querySelector(".palette input"); if (!e) return false; Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set.call(e, v); e.dispatchEvent(new Event("input", { bubbles: true })); return true; }, text);
    await p.until(`only "${text}"`, (v) => { const all = [...document.querySelectorAll(".palette .pi")]; return all.length > 0 && all.every((e) => e.textContent.toLowerCase().includes(v)); }, text.toLowerCase());
  };
  const section = (p) => p.js(() => document.querySelector("[role=dialog] form select").value);
  const addEntry = async (cv) => {
    const p = await start({ start: "My profile", cv });
    await p.click("Add a project or internship");
    await p.says("What you did");
    return p;
  };
  const tab = (p, name) => p.until(`the ${name} form`, (n) => { const b = [...document.querySelectorAll("[role=dialog] [role=tab]")].find((e) => e.textContent === n); b?.click(); return b?.getAttribute("aria-selected") === "true"; }, name);

  return {
    "small: the line above the jobs follows the order, and the buttons say what is on": async () => {
      const p = await start({ size: [1024, 576] });
      await p.says("newest first");
      const on = () => p.js(() => [...document.querySelectorAll(".filter[aria-pressed=true], .seg [aria-pressed=true]")].map((e) => e.textContent.replace(/ \d+$/, "")));
      assert.deepEqual(await on(), ["All", "Newest"]);
      await p.click("Best fit");
      await p.says("best fit first");
      assert.equal(await p.has("newest first"), false);
      assert.deepEqual(await on(), ["All", "Best fit"]);
      const lines = await p.js(() => [...document.querySelectorAll(".seg button")].map((e) => { const r = document.createRange(); r.selectNodeContents(e); return r.getClientRects().length; }));
      assert.deepEqual(lines, [1, 1], "each label is on one line");
    },
    "small: My files opens with documents, and the technical ones are one press away": async () => {
      const p = await start();
      await search(p, "My files");
      await p.key("Enter", 13);
      await p.says("Asha_Rao_Resume.pdf");
      const names = () => p.js(() => [...document.querySelectorAll(".frow .t")].map((e) => e.textContent));
      assert.deepEqual(await names(), ["Asha_Rao_Resume.pdf", "001-acme.md", "nimbus-intern.md", "cv.md"]);
      await p.says("Saved postings");
      await p.click("Technical files");
      await p.until("the technical files", () => document.querySelectorAll(".frow").length === 34);
      assert.equal((await names()).includes("profile.yml"), true);
      await p.click("Documents");
      await p.until("the documents", () => document.querySelectorAll(".frow").length === 4);
      await p.js(() => { const e = document.querySelector(".files-search input"); Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set.call(e, "profile.yml"); e.dispatchEvent(new Event("input", { bubbles: true })); });
      await p.says("1 found under Technical files");
      await p.click("Show it");
      await p.until("the settings file", () => document.querySelector(".frow .t")?.textContent === "profile.yml");
    },
    "small: search finds the LaTeX editor and the health check, and starts nothing": async () => {
      const p = await start();
      await search(p, "health");
      await p.key("Enter", 13);
      await p.says("Everything else Job Desk can do.");
      assert.equal(await p.js(() => window.t.calls.some((c) => c.route === "doctor")), false, "the check is not started");
      await search(p, "latex");
      assert.deepEqual(await p.js(() => [...document.querySelectorAll(".palette .pi span:first-child")].map((e) => e.textContent)), ["LaTeX editor"]);
    },
    "small: nothing is chosen for what happened, and the arrow keys choose": async () => {
      const p = await start();
      await p.job("Acme");
      await p.click("Record what happened");
      await p.says("What happened?");
      const now = () => p.js(() => ({ on: [...document.querySelectorAll("[role=dialog] [role=radio][aria-checked=true] b")].map((e) => e.textContent), off: [...document.querySelectorAll("[role=dialog] button")].find((e) => e.textContent === "Save").disabled }));
      assert.deepEqual(await now(), { on: [], off: true });
      await p.until("the first choice to have the focus", () => document.activeElement?.getAttribute("role") === "radio");
      await p.key("End", 35);
      await p.until("the last choice", () => document.activeElement?.getAttribute("aria-checked") === "true");
      assert.deepEqual(await now(), { on: ["Closed"], off: false });
      await p.key("ArrowUp", 38);
      await p.until("the one above", () => /^Not selected/.test(document.querySelector("[role=dialog] [aria-checked=true]")?.textContent ?? ""));
      await p.click("Cancel");
      await p.click("Record what happened");
      await p.says("What happened?");
      assert.deepEqual(await now(), { on: [], off: true }, "it starts empty each time");
      await p.until("Not selected", () => { const b = [...document.querySelectorAll("[role=dialog] [role=radio]")].find((e) => e.textContent.startsWith("Not selected")); b?.click(); return b?.getAttribute("aria-checked") === "true"; });
      await p.click("Save");
      await p.until("the status to be saved", () => window.t.apps.find((a) => a.n === "1").status === "Rejected");
    },
    "small: a resume check says what it does, and problems come before the number": async () => {
      const p = await start();
      await p.job("Acme");
      await p.click("Tailored resume");
      await p.says("ATS-style check");
      assert.deepEqual(await checks(p), [], "nothing runs by itself");
      assert.equal(await p.js(() => document.querySelector(".rc-opt input").checked), false, "links are only opened when asked");
      const run = () => p.until("the ATS-style check's button", () => { const b = document.querySelector('.rc-row [aria-label$=": ATS-style check"]:not(:disabled)'); b?.click(); return !!b; });
      await run();
      await p.says("1 thing to look at in this file");
      await p.says("Other systems can read the file differently.");
      const said = await p.js(() => document.querySelector(".scrim.on [role=dialog]").innerText);
      assert.ok(said.indexOf("Icons come out") < said.indexOf("No phone number"), "problems before notes");
      assert.ok(said.indexOf("Icons come out") < said.indexOf("99 out of 100"), "problems before the number");
      assert.match(said, /every PDF gets them/);
      await p.click("Done");
      assert.match(await p.js(() => document.querySelector(".rc-rows").innerText), /1 to look at/);
      assert.equal(await p.js(() => /99/.test(document.querySelector(".rc-rows").innerText)), false);
      await p.click("Run all checks");
      await p.says("No problems found");
      assert.equal((await checks(p)).find((c) => c.check === "all").links, false);
    },
    "small: an internship goes under Internships, not work experience": async () => {
      const p = await addEntry("# Asha Rao\n\n## Projects\n- **Route planner** -- Python.\n\n## Work Experience\n\n### Example Shop\n");
      assert.equal(await section(p), "Projects");
      await tab(p, "Internship");
      await p.says("Your resume has no Internships section yet");
      assert.equal(await section(p), "Internships");
      assert.deepEqual(await p.js(() => [...document.querySelectorAll("[role=dialog] form select option")].map((e) => e.value)), ["Internships", "Projects", "Work Experience"], "another can be chosen");
      await tab(p, "Job");
      await p.until("work experience", () => document.querySelector("[role=dialog] form select").value === "Work Experience");
    },
    "small: an internships section the resume has is used": async () => {
      const p = await addEntry("# Asha Rao\n\n## Internship Experience\n\n### Example Labs\n\n## Projects\n- **Route planner** -- Python.\n");
      await tab(p, "Internship");
      await p.until("its own section", () => document.querySelector("[role=dialog] form select").value === "Internship Experience");
      await tab(p, "Job");
      await p.until("not the internships", () => document.querySelector("[role=dialog] form select").value === "Work Experience");
    },
  };
};
