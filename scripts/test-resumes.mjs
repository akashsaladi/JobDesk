#!/usr/bin/env node
// Checks resume templates and resume use through the real engine bridge, with a made-up
// person in a throwaway folder: the template list and the default, which resume a job uses,
// what an application was sent with, and making a resume in the picked template. The AI is a
// small script that prints a ready-made answer; no real one is ever started.
//
//   node scripts/test-resumes.mjs             no LaTeX and no browser is started (--part=lists,archive
//                                             or stopped for some of it)
//   node scripts/test-resumes.mjs --latex     only the parts that compile with pdfLaTeX, about a
//                                             minute (--latex=job or --latex=main for one half)
//   node scripts/test-resumes.mjs --browser   only the parts that print a web page
//
// It runs the engine code in career-ops/, which needs `npm run engine:deps` once.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import readline from "node:readline";

const app = path.resolve(import.meta.dirname, "..");
const code = path.join(app, "career-ops");
const bridge = path.join(app, "engine", "bridge.mjs");
const part = (flag, which) => process.argv.some((a) => a === flag || (which ? a === `${flag}=${which}` : a.startsWith(`${flag}=`)));
const win = process.platform === "win32";
const read = (f) => fs.readFileSync(f, "utf8");
const json = (f) => JSON.parse(read(f));
const put = (f, text) => { fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, text); };
const has = (dir, exe) => (win ? [".exe", ".cmd", ".bat"] : [""]).some((x) => fs.existsSync(path.join(dir, exe + x)));

let failed = 0;
const test = async (name, fn) => {
  const t = Date.now();
  try { await fn(); console.log(`ok    ${name} (${Date.now() - t} ms)`); } catch (e) { failed++; console.log(`FAIL  ${name}\n      ${String(e?.message ?? e).split("\n").slice(0, 14).join("\n      ")}\n      ${String(e?.stack).split("\n").find((l) => /test-resumes/.test(l))?.trim() ?? ""}`); }
};

const root = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), "job desk resumes-")));
const engines = [];

/* ===== The made-up person ===== */

const CV = `# Asha Rao

## Professional Summary

Final year student who builds small, useful software.

## Education

- **B.Tech in Computer Science**, Example University, 2022 - 2026

## Experience

### Example Labs -- Pune

**Software Intern**
May 2025 - Jul 2025

- Built a stock counter in Python and SQLite that 40 shops use every day.
- Wrote the tests and the setup guide the next intern started from.

### Sample Works -- Pune

**Data Intern**
May 2024 - Jul 2024

- Cleaned the sales tables and drew the weekly charts in Python.

## Projects

- **Sales dashboard** (2024) -- Built a dashboard in Python and SQL. https://github.com/asharao-example/sales

## Research

- **Rain patterns** (2025) -- Compared ten years of rain records in Python.

## Skills

- **Languages:** Python, SQL
- **Tools:** Git, Excel

## Certifications

- Python Basics (Example Academy) (2024) https://example.com/cert/1
`;
const PROFILE = `candidate:
  full_name: "Asha Rao"
  email: "asha.rao@example.com"
  phone: "+91 90000 00000"
  location: "Pune, India"
  linkedin: "linkedin.com/in/asha-rao-example"
  github: "github.com/asharao-example"
`;
const JOBS = [["Acme", "Data Analyst"], ["Birch", "Data Analyst"], ["Cedar", "Software Engineer"], ["Dune", "Backend Engineer"], ["Elm", "Data Engineer"]];
const nameOf = (n) => `Asha_Rao_${JOBS[n - 1][0]}_${JOBS[n - 1][1].replace(" ", "_")}_Resume`;

// What the AI hands back for a job. Roles are oldest first and too much is bold, on purpose.
const WORDS = {
  lang: "en", candidate: { name: "Asha Rao", email: "asha.rao@example.com", phone: "+91 90000 00000", location: "Pune, India" },
  summary: "Final year student who builds small, useful software.", competencies: ["Python", "SQL"],
  experience: [
    { company: "Sample Works", role: "Data Intern", location: "Pune", dates: "May 2024 - Jul 2024", bullets: ["Cleaned the **sales tables** and drew the **weekly charts** in **Python**."] },
    { company: "Example Labs", role: "Software Intern", location: "Pune", dates: "May 2025 - Jul 2025", bullets: ["Built a **stock counter** in **Python** and SQLite that **40 shops** use every day.", "**Wrote the tests and the setup guide the next intern started from.**"] },
  ],
  projects: [{ name: "Sales dashboard", url: "https://github.com/asharao-example/sales", tech: "Python, SQL", description: "Built a **dashboard** in Python and SQL." }],
  education: [{ title: "B.Tech in Computer Science", org: "Example University", year: "2022 - 2026" }],
  certifications: [{ title: "Python Basics", org: "Example Academy", year: "2024" }],
  skills: [{ category: "Languages", items: "Python, SQL" }, { category: "Tools", items: ["Git", "Excel"] }],
};
// What it hands back for the main resume.
const MAIN = {
  name: "Asha Rao", summary: "Final year student who builds small, useful software.",
  education: [{ institution: "Example University", degree: "B.Tech in Computer Science", dates: "2022 - 2026" }],
  experience: WORDS.experience.map((e) => ({ ...e, bullets: e.bullets.map((b) => b.replace(/\*\*/g, "")) })).reverse(),
  projects: [{ name: "Sales dashboard", context: "Python, SQL", dates: "2024", bullets: ["Built a dashboard in Python and SQL."], url: "https://github.com/asharao-example/sales" }],
  sections: [{ title: "Research", entries: [{ name: "Rain patterns", dates: "2025", bullets: ["Compared ten years of rain records in Python."] }] }],
  certifications: [{ title: "Python Basics", org: "Example Academy", year: "2024", url: "https://example.com/cert/1" }],
  skills: WORDS.skills.map((k) => ({ category: k.category, items: [k.items].flat().join(", ") })),
};
const reply = (data, tag = '<<cv-json format="a4">>') => `${tag}\n${JSON.stringify(data)}\n<</cv-json>>\n`;

/** A person's folder with five jobs, each with its report. */
function person(id) {
  const at = path.join(root, id, "people", "asha");
  put(path.join(at, "cv.md"), CV);
  put(path.join(at, "config", "profile.yml"), PROFILE);
  put(path.join(at, "data", "applications.md"), `# Applications Tracker\n\n| # | Date | Company | Role | Score | Status | PDF | Report | Notes |\n|---|------|---------|------|-------|--------|-----|--------|-------|\n${JOBS.map(([c, r], i) => `| ${i + 1} | 2026-01-05 | ${c} | ${r} | 4.2/5 | Evaluated | ❌ | [00${i + 1}](../reports/00${i + 1}-${c.toLowerCase()}-2026-01-05.md) | |\n`).join("")}`);
  JOBS.forEach(([c, r], i) => put(path.join(at, "reports", `00${i + 1}-${c.toLowerCase()}-2026-01-05.md`), `# ${c} - ${r}\n\n**Score:** 4.2/5\n\n## Summary\n\nA ${r} role that uses Python and SQL.\n`));
  const f = (...p) => path.join(at, ...p);
  return {
    at, f, out: (n) => f("output", n), tex: (n) => f("output", "latex", `${n}.tex`),
    store: () => json(f("data", "resumes.json")),
    index: () => read(f("data", "pdf-index.tsv")).split("\n").filter((l) => l && !l.startsWith("#")).map((l) => l.split("\t")),
    row: (n) => read(f("data", "applications.md")).split("\n").find((l) => l.startsWith(`| ${n} |`)),
    pages: () => fs.readdirSync(f("output")).filter((x) => x.endsWith(".html")),
  };
}

/* ===== The engine, and an AI that only repeats a file ===== */

const ai = path.join(root, "ai");
put(path.join(ai, "said.mjs"), `import fs from "node:fs";\nconst here = new URL("./", import.meta.url);\nfs.appendFileSync(new URL("calls.txt", here), "x");\nprocess.stdout.write(fs.readFileSync(new URL("reply.txt", here), "utf8"));\n`);
if (win) { put(path.join(ai, "qwen.cmd"), "@echo off\r\n"); put(path.join(ai, "qwen.ps1"), `& node "$basedir/said.mjs" $args\r\n`); }
else { put(path.join(ai, "qwen"), `#!/bin/sh\nexec "${process.execPath}" "${ai}/said.mjs" "$@"\n`); fs.chmodSync(path.join(ai, "qwen"), 0o755); }
const says = (text) => { put(path.join(ai, "reply.txt"), text); fs.rmSync(path.join(ai, "calls.txt"), { force: true }); };
const asked = () => { try { return read(path.join(ai, "calls.txt")).length; } catch { return 0; } };

// A pdflatex that starts and makes nothing: Node itself, which doesn't know LaTeX's options.
const brokenTex = path.join(root, "broken tex");
function breakTex() {
  const to = path.join(brokenTex, win ? "pdflatex.exe" : "pdflatex");
  fs.mkdirSync(brokenTex, { recursive: true });
  if (!win) { fs.writeFileSync(to, "#!/bin/sh\nexit 1\n", { mode: 0o755 }); return; }
  try { fs.linkSync(process.execPath, to); } catch { fs.copyFileSync(process.execPath, to); }
}

/** An engine for a person. `tex`: "real", "broken" or "none". */
function start(p, tex = "none") {
  const dirs = (process.env.PATH ?? "").split(path.delimiter).filter((d) => d && (tex === "real" || !["pdflatex", "tectonic"].some((x) => has(d.replace(/^"|"$/g, ""), x))));
  const env = { ...process.env, CAREER_OPS_CODE_ROOT: code, CAREER_OPS_ROOT: p.at, CAREER_OPS_BROWSER_AUTODETECT: "1", JOBDESK_ENGINE_IDLE_MS: "600000" };
  for (const k of Object.keys(env)) if (/^path$/i.test(k)) delete env[k];
  env.PATH = [path.dirname(process.execPath), ai, ...(tex === "broken" ? [brokenTex] : []), ...dirs].join(path.delimiter);
  const child = spawn(process.execPath, ["--no-warnings", bridge], { env, stdio: ["pipe", "pipe", "pipe"], windowsHide: true });
  engines.push(child);
  let errors = "";
  child.stderr.on("data", (d) => { errors = (errors + d).slice(-3000); });
  const waiting = new Map();
  let nextId = 1;
  const failAll = (why) => { for (const w of waiting.values()) w.reject(new Error(`${why}\n${errors}`)); waiting.clear(); };
  readline.createInterface({ input: child.stdout }).on("line", (l) => {
    const m = JSON.parse(l);
    if (m.fatal) return failAll(m.fatal);
    const w = waiting.get(m.id);
    if (!w) return;
    if (m.event) { w.events.push(m.event); return w.onEvent(m.event); }
    waiting.delete(m.id);
    if (m.error) w.reject(new Error(m.error)); else w.resolve({ ...m, events: w.events });
  });
  child.on("exit", (c) => failAll(`the engine stopped (${c})`));
  child.on("error", (e) => failAll(e.message));
  const write = (msg) => child.stdin.write(JSON.stringify(msg) + "\n");
  const ask = (msg, onEvent) => new Promise((resolve, reject) => { const id = nextId++; waiting.set(id, { resolve, reject, events: [], onEvent: (ev) => onEvent?.(ev, () => write({ id, cancel: true })) }); write({ id, ...msg }); });
  return {
    latex: async (action, args = {}) => (await ask({ latex: { action, ...args } })).json,
    /** A tailoring run: its last event, all of them, and an answer that came instead. */
    run: async (body, onEvent) => { const r = await ask({ route: "run", method: "POST", body: { kind: "pdf", cliId: "qwen", ...body }, query: {}, params: {} }, onEvent); return { ...r, last: r.events.findLast((e) => e.type === "done" || e.type === "error"), said: r.events.map((e) => e.text ?? e.label ?? "").join("\n") }; },
    status: async (n, status, more = {}) => { const r = await ask({ route: "status", method: "POST", body: { n: String(n), status, ...more }, query: {}, params: {} }); assert.ok(r.status < 400, `status ${n} ${status}: ${JSON.stringify(r.json)}`); return r.json; },
    stop: () => new Promise((r) => { if (child.exitCode !== null) return r(); child.on("exit", r); child.stdin.end(); setTimeout(() => child.kill(), 5000).unref(); }),
  };
}

const TEX = (body) => `\\documentclass{article}\n\\begin{document}\n${body}\n\\end{document}\n`;
const refused = (p, re) => assert.rejects(p, (e) => { assert.match(e.message, re); return true; });

/* ===== Without LaTeX or a browser ===== */

async function lists() {
  const p = person("lists");
  const e = start(p);
  await test("the templates, One page first", async () => {
    const t = await e.latex("resume-templates");
    assert.equal(t.default, "one-page");
    assert.equal(t.latex, false);
    assert.deepEqual(t.templates.slice(0, 2).map((x) => [x.id, x.name, x.type, x.own]), [["one-page", "One page", "LaTeX", false], ["classic", "Classic", "LaTeX", false]]);
    const web = t.templates.slice(2);
    assert.ok(web.length >= 5 && web.every((x) => x.id.startsWith("web-") && x.type === "Web page" && x.about && !("file" in x)));
    assert.ok(web.some((x) => x.id === "web-standard" && x.name === "Standard"));
  });
  await test("another default stays and comes first", async () => {
    const t = await e.latex("resume-default", { template: "web-modern" });
    assert.equal(t.default, "web-modern");
    assert.equal(t.templates[0].id, "web-modern");
    assert.equal((await e.latex("resume-templates")).default, "web-modern");
    assert.equal(p.store().template, "web-modern");
    await refused(e.latex("resume-default", { template: "nope" }), /isn't there/);
    await refused(e.latex("resume-default"), /isn't there/);
    assert.equal((await e.latex("resume-default", { template: "one-page" })).default, "one-page");
  });
  await test("the person's own template is listed as their own", async () => {
    put(p.f("data", "templates", "cv-template.mine.html"), read(path.join(code, "templates", "cv-template.html")));
    const mine = (await e.latex("resume-templates")).templates.find((x) => x.id === "web-mine");
    assert.deepEqual([mine?.own, mine?.type], [true, "Web page"]);
    fs.rmSync(p.f("data", "templates"), { recursive: true });
  });
  await test("a broken resumes.json counts as empty, and is kept aside", async () => {
    put(p.f("data", "resumes.json"), "{ not json");
    assert.equal((await e.latex("resume-templates")).default, "one-page");
    assert.deepEqual((await e.latex("resumes")).jobs, {});
    await e.latex("resume-default", { template: "one-page" });
    assert.equal(read(p.f("data", "resumes.broken.json")), "{ not json");
    assert.equal(p.store().version, 1);
  });

  // Two LaTeX resumes that say the same, one that doesn't, a web page, and files that are no resumes.
  const [a, b, c] = [nameOf(1), nameOf(2), nameOf(3)];
  put(p.tex(a), TEX("Asha Rao \\hfill 100\\% % a note\n\nPython"));
  put(p.tex(b), TEX("Asha Rao   \\hfill 100\\%\n% another note\nPython"));
  put(p.tex(c), TEX("Asha Rao \\hfill 90\\%\n\nPython"));
  for (const n of [a, b, c]) put(p.out(`${n}.pdf`), `%PDF-1.4 ${n}`);
  put(p.out("Asha Rao.pdf"), "%PDF-1.4 main");
  put(p.out("cv-asha-rao-004-dune-2026-01-06.pdf"), "%PDF-1.4 old");
  put(p.out("cv-asha-rao-004-dune-2026-01-06.html"), "<html><style>x{}</style><body>Asha</body></html>");
  put(p.out("cover-acme.pdf"), "%PDF-1.4 cover");
  put(p.out("Letter for Birch.pdf"), "%PDF-1.4 cover");
  put(p.out(`${a}.overflow.pdf`), "%PDF-1.4 long");
  put(p.f("data", "pdf-index.tsv"), `# report\tpdf\thtml\tformat\tdate\tkind\n001\toutput/${a}.pdf\t\ta4\t2026-01-06\tcv\n002\toutput/Letter for Birch.pdf\t\ta4\t2026-01-06\tcover\n004\toutput/cv-asha-rao-004-dune-2026-01-06.pdf\toutput/cv-asha-rao-004-dune-2026-01-06.html\ta4\t2026-01-06\tcv\n`);
  const items = async () => (await e.latex("resumes")).items;
  const by = async (n) => (await items()).find((i) => i.name === n);
  await test("every resume, and nothing else", async () => {
    const all = await items();
    assert.deepEqual(all.map((i) => i.name).sort(), [a, b, c, "Asha Rao", "cv-asha-rao-004-dune-2026-01-06"].sort());
    const one = all.find((i) => i.name === a), old = all.find((i) => i.name.startsWith("cv-"));
    assert.deepEqual([one.type, one.pdf, one.tex, one.html, one.template, one.reports], ["LaTeX", p.out(`${a}.pdf`), p.tex(a), null, null, ["1"]]);
    assert.deepEqual([old.type, old.html !== null, old.reports], ["Web page", true, ["4"]]);
    assert.ok(all.every((i) => i.mtime > 0 && i.same));
  });
  await test("the same words are the same resume", async () => {
    assert.equal((await by(a)).same, (await by(b)).same);
    assert.notEqual((await by(a)).same, (await by(c)).same);
  });
  await test("a job takes a resume that is there", async () => {
    assert.deepEqual(await e.latex("resume-use", { report: "002", resume: a }), { ok: true });
    assert.equal((await e.latex("resumes")).jobs["2"].resume, a);
    assert.deepEqual((await by(a)).reports, ["1", "2"]);
    // Both jobs keep their line, so assisted apply finds the file for either. The cover letter stays.
    assert.deepEqual(p.index().filter((r) => r[1] === `output/${a}.pdf`).map((r) => [r[0], r[5]]).sort(), [["001", "cv"], ["002", "cv"]]);
    assert.ok(p.index().some((r) => r[0] === "002" && r[5] === "cover"));
    assert.match(p.row(2), /✅/);
    await refused(e.latex("resume-use", { report: "2", resume: "Nobody" }), /isn't there/);
    await refused(e.latex("resume-use", { report: "77", resume: a }), /isn't in your list/);
  });
  await test("a job gets its own copy", async () => {
    const name = `${nameOf(2)}_2`;
    const r = await e.latex("resume-copy", { report: "2", from: a, name });
    assert.deepEqual([r.name, r.pdf, r.tex], [name, p.out(`${name}.pdf`), p.tex(name)]);
    assert.equal(read(p.tex(name)), read(p.tex(a)));
    assert.equal((await by(name)).same, (await by(a)).same);
    assert.equal((await e.latex("resumes")).jobs["2"].resume, name);
    assert.deepEqual((await by(a)).reports, ["1"]);
    fs.appendFileSync(p.tex(name), "\n% only a note\n");
    assert.equal((await by(name)).same, (await by(a)).same);
    fs.writeFileSync(p.tex(name), read(p.tex(name)).replace("Python", "Python, SQL"));
    assert.notEqual((await by(name)).same, (await by(a)).same);
    await refused(e.latex("resume-copy", { report: "2", from: a, name: a }), /name of its own/);
    await refused(e.latex("resume-copy", { report: "2", from: a, name: "Asha Rao" }), /main resume/);
    await refused(e.latex("resume-copy", { report: "2", from: "cv-asha-rao-004-dune-2026-01-06", name: "X" }), /web page/);
  });

  const sent = async (n) => (await e.latex("resumes")).jobs[n]?.sent?.resume;
  await test("applying notes the resume the job uses", async () => {
    await e.status(1, "Applied", { expectStatus: "Evaluated" });
    assert.equal(await sent(1), a);
    // Named for the job, though nothing was ever picked for it.
    await e.status(3, "Interview");
    assert.equal(await sent(3), c);
    // Made for the job by an older version.
    await e.status(4, "Applied");
    assert.equal(await sent(4), "cv-asha-rao-004-dune-2026-01-06");
    // None of its own: the main resume went out.
    await e.status(5, "Applied");
    assert.equal(await sent(5), "Asha Rao");
    assert.ok(Math.abs(Date.now() - (await e.latex("resumes")).jobs["5"].sent.at) < 60_000);
  });
  await test("the next step doesn't change it, Undo and Evaluated take it back", async () => {
    await e.latex("resume-use", { report: "1", resume: c });
    await e.status(1, "Interview");
    assert.equal(await sent(1), a);
    await e.status(5, "Evaluated", { undo: true, expectStatus: "Applied" });
    assert.equal(await sent(5), undefined);
    await e.status(3, "Evaluated");
    assert.equal(await sent(3), undefined);
    await e.status(3, "Discarded");
    assert.equal(await sent(3), undefined);
  });
  await test("a status change works when the resumes can't be written down", async () => {
    const file = p.f("data", "resumes.json"), was = read(file);
    fs.rmSync(file); fs.mkdirSync(path.join(file, "in the way"), { recursive: true });
    try { assert.equal((await e.status(3, "Applied")).ok, true); } finally { fs.rmSync(file, { recursive: true }); fs.writeFileSync(file, was); }
    assert.match(p.row(3), /Applied/);
  });
  await test("deleting a resume keeps who it was sent to", async () => {
    const r = await e.latex("trash", { paths: [p.out(`${c}.pdf`), p.tex(c)], sent: { resume: c, reports: ["003", "1"] } });
    assert.equal(r.trashed.length, 2, JSON.stringify(r.failed));
    assert.equal(await by(c), undefined);
    assert.equal(await sent(3), c);
    assert.equal(await sent(1), a, "what is known already stays");
    // A new resume that gets the free name is not the one that went out.
    await e.latex("resume-copy", { report: "3", from: a, name: c });
    assert.equal(await sent(3), `${c} (deleted)`);
  });
  await e.stop();
}

/** Resumes that were put out of the way. */
async function archived() {
  const p = person("archive");
  const [a, b, d] = [nameOf(1), nameOf(2), nameOf(4)];
  for (const n of [a, b, d]) { put(p.tex(n), TEX(`Asha Rao for ${n}`)); put(p.out(`${n}.pdf`), `%PDF-1.4 ${n}`); }
  put(p.out("Asha Rao.pdf"), "%PDF-1.4 main");
  // Job 4 was applied to before Job Desk wrote down what with.
  const list = p.f("data", "applications.md");
  put(list, read(list).replace(/(\| 4 \|.*\| )Evaluated/, "$1Applied"));
  const e = start(p);
  const items = async () => (await e.latex("resumes")).items;
  const away = async () => (await items()).filter((i) => i.archived).map((i) => i.name).sort();
  const job = async (n) => (await e.latex("resumes")).jobs[n];
  await test("a resume goes to the archive and back, and its job still uses it", async () => {
    await e.latex("resume-use", { report: "1", resume: a });
    await e.status(1, "Applied");
    assert.deepEqual(await away(), []);
    assert.deepEqual(await e.latex("resume-archive", { resumes: [a, b], archived: true }), { ok: true });
    assert.deepEqual(await away(), [a, b].sort());
    assert.ok(p.store().archived[a].at > 0);
    assert.ok([p.out(`${a}.pdf`), p.tex(a)].every((f) => fs.existsSync(f)), "the files stay where they are");
    assert.deepEqual([(await job(1)).resume, (await job(1)).sent.resume, p.index()[0][1]], [a, a, `output/${a}.pdf`]);
    await e.latex("resume-archive", { resumes: [b], archived: false });
    assert.deepEqual(await away(), [a]);
  });
  await test("the main resume and one that isn't there are refused, and nothing changes", async () => {
    await refused(e.latex("resume-archive", { resumes: [b, "Asha Rao"], archived: true }), /main resume can't be archived/);
    await refused(e.latex("resume-archive", { resumes: [b, "Nobody"], archived: true }), /isn't there/);
    await refused(e.latex("resume-archive", { archived: true }), /No resume/);
    assert.deepEqual(await away(), [a]);
  });
  await test("a copy with an archived resume's name gets the next free one", async () => {
    const was = read(p.tex(a));
    const r = await e.latex("resume-copy", { report: "1", from: b, name: a });
    assert.deepEqual([r.name, r.pdf], [`${a}_2`, p.out(`${a}_2.pdf`)]);
    assert.equal(read(p.tex(a)), was);
    assert.deepEqual([(await job(1)).resume, (await job(1)).sent.resume], [`${a}_2`, a]);
    assert.deepEqual(await away(), [a]);
  });
  await test("an older application keeps the resume it went out with", async () => {
    await e.latex("resume-use", { report: "4", resume: b });
    assert.deepEqual([(await job(4)).resume, (await job(4)).sent], [b, { resume: d, at: 0 }]);
  });
  await test("deleting an archived resume takes it out of the archive", async () => {
    const r = await e.latex("trash", { paths: [p.out(`${a}.pdf`), p.tex(a)], sent: { resume: a, reports: ["1"] } });
    assert.equal(r.trashed.length, 2, JSON.stringify(r.failed));
    assert.deepEqual(p.store().archived, {});
    assert.equal((await job(1)).sent.resume, a);
    // The name is free again.
    assert.equal((await e.latex("resume-copy", { report: "1", from: b, name: a })).name, a);
    assert.deepEqual(await away(), []);
  });
  await e.stop();
}

/** A tailoring run on a computer without LaTeX, then with a LaTeX that fails. */
async function stopped() {
  const p = person("stopped");
  const e = start(p);
  await test("a template or name that can't be used is refused before the AI is asked", async () => {
    says(reply(WORDS));
    for (const [body, re] of [[{ template: "nope" }, /isn't there/], [{ name: "Asha Rao" }, /main resume/], [{ name: "../.." }, /not allowed/]]) {
      const r = await e.run({ input: "1", ...body });
      assert.equal(r.status, 400, r.said);
      assert.match(r.json.error, re);
    }
    assert.equal(asked(), 0);
  });
  await test("a finished HTML page cannot replace the chosen template", async () => {
    says('<<cv-html format="a4">>\n<html><body>Asha Rao</body></html>\n<</cv-html>>\n');
    const r = await e.run({ input: "3" });
    assert.equal(r.last.type, "error");
    assert.match(r.last.msg, /One page template/);
    assert.deepEqual((await e.latex("resumes")).items, []);
    assert.ok(!fs.existsSync(p.out(`${nameOf(3)}.html`)));
  });
  await test("no LaTeX: the words are kept and the reason is said", async () => {
    // The default is a web page here, so this also shows the picked template reaches the run.
    await e.latex("resume-default", { template: "web-modern" });
    // One role has its dates under another name, the other has none: cv.md knows them.
    const [old, recent] = WORDS.experience.map(({ dates, ...x }) => x);
    says(reply({ ...WORDS, experience: [{ ...old, period: "May 2024 - Jul 2024" }, recent] }));
    const r = await e.run({ input: "1", template: "one-page", name: nameOf(1) });
    assert.equal(asked(), 1, r.said + JSON.stringify(r));
    assert.equal(r.last.type, "error");
    assert.match(r.last.msg, /^LaTeX isn't installed .* is saved\. /);
    assert.equal((await e.latex("resumes")).jobs["1"].content, true);
    const kept = json(p.f("output", "latex", "content", "001.json")).payload;
    assert.deepEqual(kept.experience.map((x) => [x.company, x.dates]), [["Example Labs", "May 2025 - Jul 2025"], ["Sample Works", "May 2024 - Jul 2024"]], "newest first");
    assert.deepEqual(await e.latex("resumes").then((x) => x.items), []);
    assert.deepEqual(p.pages(), [], "no web page was made on the way");
    assert.match(p.row(1), /❌/);
  });
  await test("bold stays rare", async () => {
    const { payload } = json(p.f("output", "latex", "content", "001.json"));
    const marks = JSON.stringify(payload).match(/\*\*[^*]+\*\*/g);
    assert.deepEqual(marks?.sort(), ["**dashboard**", "**sales tables**", "**stock counter**"], "one in an entry, three in all");
  });
  await test("no LaTeX: laying it out and the main resume say so, without the AI", async () => {
    says(reply(MAIN, "<<cv-json>>"));
    const t = await e.latex("tailored", { report: "1", name: nameOf(1), template: "classic" });
    assert.deepEqual([t.ok, t.type, t.template], [false, "LaTeX", "classic"]);
    assert.match(t.errors[0].msg, /^LaTeX isn't installed/);
    const m = await e.latex("write", { source: { kind: "cv", cli: "qwen" }, name: "Asha Rao", template: "one-page" });
    assert.match(m.errors[0].msg, /^LaTeX isn't installed/);
    assert.equal(asked(), 0);
    await refused(e.latex("tailored", { report: "2", name: nameOf(2) }), /before Job Desk kept its text/);
  });
  await e.stop();

  breakTex();
  const f = start(p, "broken");
  await test("a failed compile keeps the words and leaves the earlier resume alone", async () => {
    says(reply(WORDS));
    const name = nameOf(2);
    put(p.tex(name), TEX("Edited by hand"));
    put(p.out(`${name}.pdf`), "%PDF-1.4 earlier");
    const r = await f.run({ input: "2", template: "classic", name });
    assert.equal(r.last.type, "error", r.said);
    assert.match(r.last.msg, /^The PDF could not be made, but the text of the resume is saved: pdfLaTeX/);
    assert.equal(read(p.out(`${name}.pdf`)), "%PDF-1.4 earlier");
    assert.match(read(p.tex(name)), /Edited by hand/);
    const { items, jobs } = await f.latex("resumes");
    assert.deepEqual([items.length, jobs["2"].content, jobs["2"].resume], [1, true, undefined]);
    assert.deepEqual(p.pages(), []);
    assert.ok(!fs.existsSync(p.f("data", "pdf-index.tsv")));
    assert.deepEqual(fs.readdirSync(p.f("output", "latex", ".build")), [], "nothing is left behind");
  });
  await test("words the AI never sent are an error", async () => {
    says("I could not do it.\n");
    const r = await f.run({ input: "3" });
    assert.equal(r.last.type, "error");
    assert.ok(!(await f.latex("resumes")).jobs["3"]);
  });
  await f.stop();
}

/* ===== With pdfLaTeX ===== */

async function latex() {
  const p = person("latex");
  const e = start(p, "real");
  const name = nameOf(1);
  await test("a job's resume in the default template", async () => {
    says(reply(WORDS));
    const r = await e.run({ input: "1", name });
    assert.equal(r.last?.type, "done", JSON.stringify(r.last ?? r.json) + r.said);
    assert.match(r.said, /newest-first/);
    const { items, jobs } = await e.latex("resumes");
    assert.deepEqual(items.map((i) => [i.name, i.type, i.template, i.html, i.reports]), [[name, "LaTeX", "one-page", null, ["1"]]]);
    assert.deepEqual([jobs["1"].resume, jobs["1"].content], [name, true]);
    assert.deepEqual(p.pages(), [], "no web page was made on the way");
    assert.deepEqual(p.index().map((r) => [r[0], r[1], r[5]]), [["001", `output/${name}.pdf`, "cv"]]);
    assert.match(p.row(1), /✅/);
    const tex = read(p.tex(name));
    assert.ok(tex.indexOf("Example Labs") < tex.indexOf("Sample Works"), "newest first");
    assert.ok(!tex.includes("**"));
    assert.ok(fs.statSync(p.out(`${name}.pdf`)).size > 5000);
  });
  await test("the editor can follow it, and an edit is in the history after a rebuild", async () => {
    const lines = read(p.tex(name)).split("\n");
    assert.equal((await e.latex("sync-view", { name, line: lines.findIndex((l) => l.includes("Example Labs")) + 1 }))?.page, 1);
    fs.writeFileSync(p.tex(name), read(p.tex(name)).replace("Example Labs", "Example Labs edited"));
    const r = await e.latex("tailored", { report: "1", name, template: "classic" });
    assert.ok(r.ok, JSON.stringify(r.errors) + r.log);
    assert.deepEqual([r.type, r.template, r.pages], ["LaTeX", "classic", 1]);
    assert.equal(r.tex, read(p.tex(name)));
    assert.ok(!r.tex.includes("edited") && !r.tex.includes("**"));
    assert.match(r.tex, /Rain patterns/, "a section of the person's own is there too");
    const versions = await e.latex("versions", { name });
    const texts = await Promise.all(versions.map((v) => e.latex("version", { name, id: v.id })));
    assert.ok(texts.some((v) => v.content.includes("Example Labs edited")));
    assert.equal(p.store().made[name].template, "classic");
  });
  const before = () => [read(p.tex(name)), fs.statSync(p.out(`${name}.pdf`)).mtimeMs];
  await test("a run that is stopped changes nothing", async () => {
    const was = before();
    says(reply(WORDS));
    await e.run({ input: "1", name, template: "one-page" }, (ev, cancel) => { if (/Compiling/.test(ev.label ?? "")) cancel(); });
    // The compile that had started ends by itself, one at a time with the next.
    const r = await e.latex("compile", { name });
    assert.ok(r.ok, JSON.stringify(r.errors));
    assert.equal(read(p.tex(name)), was[0]);
    assert.equal(p.store().made[name].template, "classic");
  });
  await test("something that isn't in the resume is refused, and the earlier one stays", async () => {
    const was = before();
    says(reply({ ...WORDS, experience: WORDS.experience.map((x) => ({ ...x, bullets: ["Raised sales by 870% for 12 million people."] })) }));
    const r = await e.run({ input: "1", name, template: "one-page" });
    assert.equal(r.last.type, "error", r.said);
    assert.match(r.last.msg, /fact check/);
    assert.deepEqual(before(), was);
  });
  await test("a run never writes over an archived resume", async () => {
    const was = before();
    await e.latex("resume-archive", { resumes: [name], archived: true });
    says(reply(WORDS));
    const r = await e.run({ input: "1", name });
    assert.equal(r.last?.type, "done", JSON.stringify(r.last) + r.said);
    assert.match(r.said, /is in your archive and stays as it is/);
    assert.deepEqual(before(), was);
    const { items, jobs } = await e.latex("resumes");
    assert.deepEqual(items.map((i) => [i.name, i.template, i.archived]), [[`${name}_2`, "one-page", false], [name, "classic", true]]);
    assert.equal(jobs["1"].resume, `${name}_2`);
  });
  await e.stop();
}

async function mainResume() {
  const p = person("main");
  const e = start(p, "real");
  const source = { kind: "cv", cli: "qwen" };
  await test("the main resume, and another template without the AI", async () => {
    says(reply(MAIN, "<<cv-json>>"));
    const r = await e.latex("write", { source, name: "Asha Rao" });
    assert.ok(r.ok, JSON.stringify(r.errors) + r.log);
    assert.deepEqual([r.type, r.template, r.pages, r.notes], ["LaTeX", "one-page", 1, []]);
    assert.match(r.tex, /example\.com\/cert\/1/);
    assert.equal(asked(), 1);
    const c = await e.latex("write", { source, name: "Asha Rao", template: "classic" });
    assert.ok(c.ok, JSON.stringify(c.errors) + c.log);
    assert.match(c.tex, /example\.com\/cert\/1/);
    assert.match(c.tex, /Rain patterns/);
    assert.equal(asked(), 1, "the kept words were used");
    assert.deepEqual((await e.latex("resumes")).items.map((i) => [i.name, i.template]), [["Asha Rao", "classic"]]);
  });
  await test("Classic for someone with no phone, city or links in the profile", async () => {
    put(p.f("config", "profile.yml"), 'candidate:\n  full_name: "Asha Rao"\n  email: "asha.rao@example.com"\n');
    const r = await e.latex("write", { source, name: "Asha Rao", template: "classic" });
    assert.ok(r.ok, JSON.stringify(r.errors));
    assert.ok(!r.tex.includes("\\href{}{"), "no icons without an address");
    put(p.f("config", "profile.yml"), PROFILE);
  });
  await test("a changed cv.md asks the AI again, and a long one says how long it is", async () => {
    const more = Array.from({ length: 60 }, (_, i) => `Kept shop ledger number ${i + 1} in order with Python scripts.`);
    fs.writeFileSync(p.f("cv.md"), CV.replace("- Cleaned the sales", `${more.map((m) => `- ${m}\n`).join("")}- Cleaned the sales`));
    says(reply({ ...MAIN, experience: MAIN.experience.map((x, i) => (i ? { ...x, bullets: [...more, ...x.bullets] } : x)) }, "<<cv-json>>"));
    const r = await e.latex("write", { source, name: "Asha Rao", template: "one-page" });
    assert.equal(asked(), 1);
    assert.ok(r.ok, JSON.stringify(r.errors) + r.log);
    assert.equal(r.pages, 2);
    assert.match(r.notes[0], /2 pages and your limit is 1/);
    assert.equal(r.warnings[0].msg, r.notes[0]);
    assert.match(r.tex, /ledger number 60/);
  });
  await e.stop();
}

/* ===== With a browser ===== */

async function browser() {
  const p = person("browser");
  const e = start(p);
  const name = nameOf(3);
  await test("a job's resume in a web page template", async () => {
    says(reply(WORDS));
    put(p.tex(name), TEX("An older LaTeX one"));
    const r = await e.run({ input: "3", template: "web-compact", name });
    assert.equal(r.last?.type, "done", JSON.stringify(r.last ?? r.json) + r.said);
    const { items, jobs } = await e.latex("resumes");
    assert.deepEqual(items.map((i) => [i.name, i.type, i.template, i.tex, i.reports]), [[name, "Web page", "web-compact", null, ["3"]]]);
    assert.deepEqual([jobs["3"].resume, jobs["3"].content], [name, true]);
    assert.deepEqual(p.pages(), [`${name}.html`]);
    assert.ok((read(p.out(`${name}.html`)).match(/<(?:strong|b)>|\*\*/g) ?? []).length <= 6);
    assert.deepEqual(p.index().map((r) => r.slice(0, 3)), [["003", `output/${name}.pdf`, `output/${name}.html`]]);
    assert.match(p.row(3), /✅/);
    assert.match(r.said, /no place for Research, so it is left out/);
    assert.equal((await e.latex("versions", { name })).length, 1, "the LaTeX one is in the history");
  });
  await test("the same words in another web page template, for a job that shares the file too", async () => {
    await e.latex("resume-use", { report: "4", resume: name });
    const r = await e.latex("tailored", { report: "3", name, template: "web-jake" });
    assert.ok(r.ok, JSON.stringify(r.errors));
    assert.deepEqual([r.type, r.template, r.pdf], ["Web page", "web-jake", p.out(`${name}.pdf`)]);
    assert.deepEqual(p.index().map((x) => x[0]).sort(), ["003", "004"]);
    assert.match(r.notes[0], /no place for Research/);
  });
  await test("the person's own template, for a job whose resume is archived", async () => {
    put(p.f("data", "templates", "cv-template.mine.html"), read(path.join(code, "templates", "cv-template.html")).replace("{{CERTIFICATIONS}}", ""));
    await e.latex("resume-archive", { resumes: [name], archived: true });
    const was = fs.statSync(p.out(`${name}.pdf`)).mtimeMs;
    const r = await e.latex("tailored", { report: "3", name, template: "web-mine" });
    assert.ok(r.ok, JSON.stringify(r.errors));
    assert.deepEqual([r.name, r.pdf, r.template], [`${name}_2`, p.out(`${name}_2.pdf`), "web-mine"]);
    assert.match(r.notes[0], /is in your archive/);
    assert.match(r.notes[1], /no place for Certifications, Research, so they are left out/);
    assert.equal(fs.statSync(p.out(`${name}.pdf`)).mtimeMs, was);
  });
  await test("the main resume as a web page says what it leaves out", async () => {
    says(reply(MAIN, "<<cv-json>>"));
    const r = await e.latex("write", { source: { kind: "cv", cli: "qwen" }, name: "Asha Rao", template: "web-standard" });
    assert.ok(r.ok, JSON.stringify(r.errors));
    assert.match(r.notes[0], /no place for Research/);
    const page = read(p.out("Asha Rao.html"));
    assert.match(page, /Sample Works/);
    assert.match(page, /example\.com\/cert\/1/);
    assert.equal((await e.latex("resumes")).items.find((i) => i.name === "Asha Rao").template, "web-standard");
  });
  await e.stop();
}

try {
  if (part("--latex")) { if (part("--latex", "job")) await latex(); if (part("--latex", "main")) await mainResume(); }
  else if (part("--browser")) await browser();
  else {
    const parts = { lists, archive: archived, stopped };
    for (const name of process.argv.find((a) => a.startsWith("--part="))?.slice(7).split(",") ?? Object.keys(parts)) {
      if (!parts[name]) throw new Error(`There is no part "${name}". There are ${Object.keys(parts).join(", ")}.`);
      await parts[name]();
    }
  }
} finally {
  await Promise.all(engines.map((c) => new Promise((r) => { if (c.exitCode !== null || c.signalCode) return r(); c.on("exit", r); c.stdin.end(); setTimeout(() => c.kill(), 3000).unref(); })));
  fs.rmSync(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
}
if (failed) { console.log(`\n${failed} failed.`); process.exit(1); }
console.log("\nAll good.");
