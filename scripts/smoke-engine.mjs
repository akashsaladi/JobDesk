#!/usr/bin/env node
// Starts the bundled engine the way Job Desk does and checks it really works on this
// system: a new person, the resume templates, their job list, a status change, files and
// the Trash, and (with --latex) compiled resumes. Uses a throwaway data folder.
//
//   node scripts/smoke-engine.mjs [folder with engine/, engine-core/ and node/] [--latex] [--browser]
import assert from "node:assert/strict";
import { execFile, spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import readline from "node:readline";
import { pathToFileURL } from "node:url";
import { promisify } from "node:util";

const run = promisify(execFile);

const app = path.resolve(import.meta.dirname, "..");
const at = process.argv.slice(2).find((a) => !a.startsWith("--"));
const want = (f) => process.argv.includes(f);
const base = at ? path.resolve(at) : path.join(app, "src-tauri");
const engine = at ? path.join(base, "engine") : path.join(app, "engine");
const node = path.join(base, "node", process.platform === "win32" ? "node.exe" : "node");
const code = path.join(base, "engine-core");

const homes = [];
const engines = [];

/** A throwaway data folder with one person in it, and an engine of its own. */
function start() {
  const home = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "job desk smoke-")));
  homes.push(home);
  const person = path.join(home, "people", "asha");
  fs.mkdirSync(person, { recursive: true });
  const env = { ...process.env, CAREER_OPS_CODE_ROOT: code, CAREER_OPS_ROOT: person, CAREER_OPS_BROWSER_AUTODETECT: "1", PATH: path.dirname(node) + path.delimiter + process.env.PATH };
  const child = spawn(node, ["--no-warnings", path.join(engine, "bridge.mjs")], { env, stdio: ["pipe", "pipe", "pipe"] });
  engines.push(child);
  let errors = "";
  child.stderr.on("data", (d) => { errors = (errors + d).slice(-4000); });
  const waiting = new Map();
  let nextId = 1;
  const failAll = (why) => { for (const w of waiting.values()) w.reject(new Error(`${why}\n${errors}`)); waiting.clear(); };
  readline.createInterface({ input: child.stdout }).on("line", (l) => {
    const m = JSON.parse(l);
    if (m.fatal) return failAll(m.fatal);
    const w = waiting.get(m.id);
    if (!w || m.event) return;
    waiting.delete(m.id);
    if (m.error) w.reject(new Error(m.error)); else w.resolve(m);
  });
  child.on("exit", (c) => failAll(`the engine stopped (${c})`));
  child.on("error", (e) => failAll(e.message));
  const ask = (msg) => new Promise((resolve, reject) => { const id = nextId++; waiting.set(id, { resolve, reject }); child.stdin.write(JSON.stringify({ id, ...msg }) + "\n"); });
  const latex = async (args) => (await ask({ latex: args })).json;
  const route = async (name, method = "GET", body = null) => { const r = await ask({ route: name, method, body, query: {}, params: {} }); assert.ok(r.status < 400, `${name}: ${r.status} ${JSON.stringify(r.json)}`); return r.json; };
  return { home, person, env, ask, latex, route };
}

const step = async (name, fn) => { const t = Date.now(); await fn(); console.log(`ok  ${name} (${Date.now() - t} ms)`); };
const CV = "# Asha Rao\n\n## Professional Summary\n\nData analyst who builds reports in SQL and Python.\n\n## Education\n\n- B.Tech Computer Science, Example University, 2025\n\n## Projects\n\n- **Sales dashboard** (2024) -- Built a dashboard in Python and SQL.\n\n## Skills\n\n- Python, SQL, Excel\n";
const NEW_PERSON = { action: "new-person", name: "Asha Rao", email: "asha@example.com", city: "Pune", country: "India", roles: "Data Analyst", salary: "", currency: "INR", timezone: "Asia/Kolkata", cv: CV };

// A resume as the AI's tailoring leaves it: words only, in the shape career-ops asks for.
const JOB_CV = CV.replace("## Projects", "## Work Experience\n\n### Data Analyst Intern -- Example Traders, Pune\n\nMay 2024 - Jul 2024\n\n- Wrote SQL checks that find missing orders before the weekly report.\n\n## Projects");
const JOB_WORDS = {
  candidate: { name: "Asha Rao", email: "asha@example.com", location: "Pune, India" },
  summary: "Data analyst who builds reports in SQL and Python.",
  experience: [{ company: "Example Traders", role: "Data Analyst Intern", location: "Pune", period: "May 2024 - Jul 2024", bullets: ["Wrote SQL checks that find missing orders before the weekly report."] }],
  projects: [{ name: "Sales dashboard", tech: "Python, SQL", bullets: ["Built a dashboard in Python and SQL."] }],
  education: [{ title: "B.Tech Computer Science", org: "Example University", year: "2025" }],
  skills: [{ category: "Tools", items: ["Python", "SQL", "Excel"] }],
};

const TRACKER = "# Applications Tracker\n\n| # | Date | Company | Role | Score | Status | PDF | Report | Notes |\n|---|------|---------|------|-------|--------|-----|--------|-------|\n";

// Each part has its own person and engine, so they run side by side.
const parts = [
async () => {
  const { person, latex } = start();
  await step("a new person", async () => {
    await latex(NEW_PERSON);
    assert.ok(fs.existsSync(path.join(person, "config", "profile.yml")));
    assert.equal(fs.readFileSync(path.join(person, "cv.md"), "utf8").trim(), CV.trim());
  });
  await step("the resume templates", async () => {
    const t = await latex({ action: "resume-templates" });
    assert.equal(t.default, "one-page");
    assert.equal(t.templates[0].id, "one-page");
    assert.equal(t.templates.find((x) => x.id === "classic")?.type, "LaTeX");
    assert.ok(t.templates.some((x) => x.id.startsWith("web-") && x.type === "Web page"), "the web page ones are listed");
    assert.equal(typeof t.latex, "boolean");
  });
},
async () => {
  const { person, ask, route } = start();
  await step("the job list and a status change", async () => {
    fs.mkdirSync(path.join(person, "data"), { recursive: true });
    fs.writeFileSync(path.join(person, "data", "applications.md"), TRACKER + "| 1 | 2026-01-05 | Acme | Data Analyst | 4.2/5 | Evaluated | ❌ | | Smoke test |\n");
    const before = await route("pipeline");
    assert.equal(before.applications.length, 1);
    assert.equal(before.applications[0].company, "Acme");
    await route("status", "POST", { n: "1", status: "Applied", expectStatus: "Evaluated" });
    assert.equal((await route("pipeline")).applications[0].status, "Applied");
    // A change made against an old status is refused: phone sync relies on this.
    const late = await ask({ route: "status", method: "POST", body: { n: "1", status: "Rejected", expectStatus: "Evaluated" }, query: {}, params: {} });
    assert.equal(late.status, 409);
  });
  await step("the engine's own check", async () => { assert.ok(await route("doctor")); });
},
async () => {
  const { home, person, latex } = start();
  await step("files and the Trash", async () => {
    const f = path.join(person, "output", "Old résumé #1.pdf");
    fs.mkdirSync(path.dirname(f), { recursive: true });
    fs.writeFileSync(f, "%PDF-1.4 smoke");
    const l = await latex({ action: "files" });
    assert.ok(l.files.some((x) => x.path === f && x.rel === "output/Old résumé #1.pdf"), "the file is listed");
    const out = await latex({ action: "trash", paths: [f] });
    assert.deepEqual(out, { trashed: [f], failed: [] });
    assert.ok(!fs.existsSync(f));
    const outside = path.join(home, "keep.txt");
    fs.writeFileSync(outside, "keep");
    assert.equal((await latex({ action: "trash", paths: [outside] })).failed.length, 1);
    assert.ok(fs.existsSync(outside), "a file outside the person's folder stays");
  });
},
// One after the other: pdfLaTeX is heavy enough on its own.
want("--latex") && (async () => {
  const { person, latex } = start();
  await step("a LaTeX resume", async () => {
    const tex = "\\documentclass[letterpaper,11pt]{article}\n\\usepackage[T1]{fontenc}\n\\usepackage{lmodern}\n\\usepackage[empty]{fullpage}\n\\usepackage{titlesec}\n\\usepackage{marvosym}\n\\usepackage{enumitem}\n\\usepackage[hidelinks]{hyperref}\n\\usepackage{fancyhdr}\n\\usepackage{tabularx}\n\\usepackage{fontawesome}\n\\usepackage{multicol}\n\\begin{document}\nAsha Rao \\faGithub\n\n\\section{Skills}\nPython, SQL, Excel\n\\end{document}\n";
    const r = await latex({ action: "compile", name: "Asha Rao", content: tex });
    assert.ok(r.ok, JSON.stringify(r.errors) + r.log);
    assert.equal(r.pages, 1);
    assert.ok(r.synctex && fs.statSync(r.pdf).size > 3000);
    const spot = await latex({ action: "sync-view", name: "Asha Rao", line: 18 });
    assert.equal(spot?.page, 1);
  });
  await step("a resume for a job, in the one-page template", async () => {
    const name = "Asha_Rao_Acme_Data_Analyst_Resume";
    await latex({ ...NEW_PERSON, cv: JOB_CV });
    const keep = (rel, text) => { const f = path.join(person, rel); fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, text); };
    keep("data/applications.md", TRACKER + "| 1 | 2026-01-05 | Acme | Data Analyst | 4.2/5 | Evaluated | ❌ | [1](reports/001-acme-2026-01-05.md) | Smoke test |\n");
    keep("reports/001-acme-2026-01-05.md", "# Evaluation: Acme -- Data Analyst\n\n**Score:** 4.2/5\n");
    keep("output/latex/content/001.json", JSON.stringify({ savedAt: Date.now(), report: "001", payload: JOB_WORDS }));
    const r = await latex({ action: "tailored", report: "1", name, template: "one-page" });
    assert.ok(r.ok, JSON.stringify(r.errors) + r.log);
    assert.deepEqual([r.type, r.template, r.pages], ["LaTeX", "one-page", 1]);
    assert.equal(r.pdf, path.join(person, "output", `${name}.pdf`));
    // The words read back from the PDF, with the engine's own reader.
    process.env.CAREER_OPS_CODE_ROOT = code;
    const { pdfText } = await import(pathToFileURL(path.join(engine, "scripts.mjs")).href);
    const { clean, pages } = await pdfText(r.pdf);
    assert.equal(pages, 1);
    const text = clean.replace(/\s+/g, " ");
    for (const words of ["Asha Rao", "asha@example.com", "Example University", "Example Traders", "Data Analyst Intern", "find missing orders before the weekly report", "Sales dashboard", "Excel"]) {
      assert.ok(text.includes(words), `"${words}" can't be read back from the PDF: ${text}`);
    }
    const { items, jobs } = await latex({ action: "resumes" });
    assert.equal(jobs["1"]?.resume, name);
    assert.deepEqual(items.find((i) => i.name === name)?.reports, ["1"]);
    assert.match(fs.readFileSync(path.join(person, "data", "applications.md"), "utf8"), /✅/, "the job list says the resume is ready");
  });
}),
want("--browser") && (async () => {
  const { person, env } = start();
  await step("a PDF printed by the browser", async () => {
    const html = path.join(person, "output", "print.html"), pdf = path.join(person, "output", "print.pdf");
    fs.mkdirSync(path.dirname(html), { recursive: true });
    fs.writeFileSync(html, "<!doctype html><meta charset=utf-8><title>Asha Rao</title><h1>Asha Rao</h1><p>Python, SQL, Excel</p>");
    await run(node, [path.join(code, "generate-pdf.mjs"), html, pdf], { cwd: code, timeout: 90_000, env });
    assert.ok(fs.readFileSync(pdf).subarray(0, 5).toString() === "%PDF-");
  });
}),
].filter(Boolean);

const failed = (await Promise.allSettled(parts.map((p) => p()))).filter((r) => r.status === "rejected");
await Promise.all(engines.map((c) => new Promise((r) => { if (c.exitCode !== null) return r(); c.on("exit", r); c.stdin.end(); setTimeout(() => c.kill(), 5000).unref(); })));
for (const h of homes) fs.rmSync(h, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
for (const f of failed) console.error(`\nFAILED: ${f.reason.stderr ?? ""}${f.reason.stack}`);
if (failed.length) process.exit(1);
console.log("The engine works on this system.");
