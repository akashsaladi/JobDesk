#!/usr/bin/env node
// Takes the pictures in docs/images for the README: the real screens in a hidden Chrome or
// Edge, with a pretend engine and a made-up person (Asha Rao, made-up companies).
//   node scripts/readme-shots.mjs            all of them
//   node scripts/readme-shots.mjs hero       only the ones whose name has this text
//   node scripts/readme-shots.mjs --list     their names
// The resume in the editor is made with the Simple template and pdfLaTeX, so that picture
// needs LaTeX on this computer.
import { execFile, spawn, spawnSync } from "node:child_process";
import fs from "node:fs";
import { register } from "node:module";
import os from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { createServer } from "vite";

const app = path.resolve(import.meta.dirname, "..");
const out = path.join(app, "docs", "images");
const LIMIT = 250 * 1024;
const BROWSER = [process.env.CHROME_PATH, "/usr/bin/google-chrome", "/usr/bin/chromium", "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
  "C:/Program Files/Google/Chrome/Application/chrome.exe", "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe"].find((p) => p && fs.existsSync(p));
const WINDOWS = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36";
const PHONE = "Mozilla/5.0 (Linux; Android 15; Pixel 8 Build/AP3A; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/140.0.0.0 Mobile Safari/537.36";
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
/** Nothing here may wait for ever: a lost answer would leave a hidden browser running. */
const within = (ms, what, p) => { let t; return Promise.race([p, new Promise((_, no) => { t = setTimeout(() => no(new Error(`${what} took more than ${ms / 1000} s`)), ms); })]).finally(() => clearTimeout(t)); };
/** Asks a server on this computer, and once more if it wasn't quite there yet. */
const get = async (url, ms, o = {}) => {
  const once = () => fetch(url, { ...o, signal: AbortSignal.timeout(ms) });
  return once().catch(async () => { await sleep(1500); return once(); }).catch((e) => { throw new Error(`No answer from ${url}: ${e.cause?.message || e.cause?.code || e.message}`); });
};

/* ===== The made-up job search ===== */
const day = (back) => { const d = new Date(); d.setDate(d.getDate() - back); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`; };
const slug = (s) => s.toLowerCase().replace(/[^a-z0-9]+/g, "-");
const link = (company, role) => `https://${slug(company)}.example.com/jobs/${slug(role)}`;

// Company, role, place, status, score, days ago, notes. Oldest first, like the tracker.
const applications = [
  ["Lanternpay", "Backend Engineer", "Bengaluru", "Rejected", 4.0, 41, "Payments experience asked for in the last round"],
  ["Orbitleaf", "Platform Engineer", "Remote", "Applied", 4.1, 27, "Sent through their careers page"],
  ["Mapleroute", "Backend Engineer", "Pune", "Interview", 4.5, 20, "Second round with the route planning team"],
  ["Tallybird", "Data Engineer", "Hyderabad", "Applied", 4.2, 15, "Good match on Python and SQL"],
  ["Cobaltwing", "Software Engineer", "Bengaluru", "Assessment", 4.1, 12, "Take-home task, two hours"],
  ["Pixelmoor", "Frontend Engineer", "Mumbai", "SKIP", 2.8, 10, "Mostly design work"],
  ["Nimbusfold", "Data Engineer", "Remote", "Applied", 4.3, 9, "Good match on pipelines"],
  ["Fernbyte", "Python Developer", "Pune", "Responded", 4.4, 7, "The recruiter asked for a call"],
  ["Saffron Grid", "API Engineer", "Chennai", "Applied", 4.0, 5, "Good match on API design"],
  ["Harborlane", "Site Reliability Engineer", "Bengaluru", "Evaluated", 4.0, 3, "Good match, asks for more Kubernetes"],
  ["Quillstack", "Backend Engineer", "Remote", "Evaluated", 4.4, 1, "Strong match on Python and queues"],
  ["Bluefern Health", "Data Platform Engineer", "Pune", "Evaluated", 4.7, 0, "Strong match on Python, SQL and pipelines"],
].map(([company, role, location, status, score, ago, notes], i) => {
  const n = String(i + 1), num = n.padStart(3, "0");
  return { n, date: day(ago), company, role, location, score: `${score}/5`, status, pdf: "", report: `[${num}](reports/${num}-${slug(company)}-${day(ago)}.md)`, notes, url: link(company, role) };
});
const numberOf = (company) => applications.find((a) => a.company === company).n;

const inbox = [
  ["Marigold Transit", "Data Engineer", "Pune, India", "₹14 to 18 lakh a year", 0],
  ["Cedarpost", "Backend Engineer", "Remote, India", "", 1],
  ["Papertrail Foods", "Platform Engineer", "Pune, India", "", 2],
  ["Juniper Lane", "Backend Engineer, Payments", "Bengaluru, India", "₹16 to 22 lakh a year", 1],
  ["Willowdesk", "Data Engineer, Reporting", "Hyderabad, India", "", 4],
  ["Riverbend Energy", "Python Developer", "Remote", "", 3],
  ["Tinsmith Studio", "Software Engineer", "Chennai, India", "", 6],
].map(([company, role, location, compensation, ago]) => ({ url: link(company, role), company, role, location, compensation, done: false, postedAt: day(ago) }));
const targets = { roles: ["Backend Engineer", "Data Engineer", "Platform Engineer", "Python Developer"], places: ["Pune", "India"], wantsRemote: true, payFloor: null, currency: null };

const nameFor = (company) => `Asha_Rao_${company}_${applications.find((a) => a.company === company).role}_Resume`.replace(/\s+/g, "_");
/** The shelf: the main resume, ones made for a job, and an old one in the archive. */
function shelf() {
  const dir = "/home/asha/JobDesk/people/asha/output";
  const item = (name, template, company, o = {}) => {
    const web = template.startsWith("web-");
    return { name, pdf: `${dir}/${name}.pdf`, tex: web ? null : `${dir}/latex/${name}.tex`, html: web ? `${dir}/${name}.html` : null, type: web ? "Web page" : "LaTeX", template, mtime: 1, same: name, reports: company ? [numberOf(company)] : [], archived: false, ...o };
  };
  const items = [
    item("Asha Rao", "one-page", null, { mtime: 9 }),
    item(nameFor("Bluefern Health"), "one-page", "Bluefern Health", { mtime: 8 }),
    item(nameFor("Mapleroute"), "one-page", "Mapleroute", { mtime: 7 }),
    item(nameFor("Tallybird"), "classic", "Tallybird", { mtime: 6 }),
    item(nameFor("Quillstack"), "web-modern", "Quillstack", { mtime: 5 }),
    item(nameFor("Lanternpay"), "classic", "Lanternpay", { mtime: 2, archived: true }),
  ];
  // Which resume each application went out with: one job, two jobs and four jobs.
  const sent = { "Asha Rao": ["Orbitleaf"], [nameFor("Mapleroute")]: ["Mapleroute", "Cobaltwing", "Fernbyte", "Saffron Grid"], [nameFor("Tallybird")]: ["Tallybird", "Nimbusfold"], [nameFor("Lanternpay")]: ["Lanternpay"] };
  const jobs = {};
  for (const [resume, companies] of Object.entries(sent)) for (const c of companies) jobs[numberOf(c)] = { ...(resume === "Asha Rao" ? {} : { resume, content: true }), sent: { resume, at: 1 } };
  for (const c of ["Bluefern Health", "Quillstack"]) jobs[numberOf(c)] = { resume: nameFor(c), content: true };
  return { items, jobs };
}

// Laid out the way career-ops writes a fit report (career-ops/modes/oferta.md).
const report = `# Evaluation: Bluefern Health, Data Platform Engineer

**Date:** ${day(0)}
**URL:** ${link("Bluefern Health", "Data Platform Engineer")}
**Archetype:** Data Engineer
**Score:** 4.7/5
**Decision:** Apply
**Legitimacy:** High Confidence

---

## A) Role Summary

| | |
|---|---|
| **Team** | Data platform, six people |
| **Level** | One to three years of experience |
| **Place** | Pune, two days a week in the office |
| **In short** | Builds the pipelines that bring clinic records into one place, and keeps them running |

## B) Match with CV

| Requirement | Importance | Match |
|---|---|---|
| Python in production | critical (stated) | ✅ Strong |
| SQL and modelling | critical (stated) | ✅ Strong |
| Scheduled pipelines | high (structural) | ✅ Strong |
| Airflow | high (stated) | ⚠️ Partial |
| Health data rules | preferred (stated) | ❌ Missing |

**Gaps.** The posting asks for Airflow. Your resume shows a job queue you built and ran, which is close. Say so in the first interview.

## C) Level and Strategy

The level fits your two years of work. Lead with the reporting service at Example Labs, since the team has the same problem.

## D) Comp and Demand

The posting gives no pay. Ask for the range before the first interview.

## E) Customization Plan

1. Put the reporting service first under Experience.
2. Name PostgreSQL and the queue in the same line as the result.
3. Move the seed library project below the route planner.

## G) Posting Legitimacy

**High Confidence.** The posting is on the company's own careers page and names the team and the manager.
`;

const profile = { candidate: { full_name: "Asha Rao", phone: "+91 90000 00000", email: "asha.rao@example.com", linkedin: "linkedin.com/in/asharao-example", github: "github.com/asharao-example", portfolio_url: "https://asharao.example.com", location: "Pune, India" } };
/** What a tailoring run would give for Bluefern Health. */
const tailored = {
  lang: "en", page_format: "a4",
  candidate: { name: "Asha Rao", phone: profile.candidate.phone, email: profile.candidate.email, location: "Pune, India" },
  education: [
    { title: "B.Tech in Computer Science and Engineering", org: "Example Institute of Technology, Pune", year: "2020 - 2024", description: "CGPA: 8.9/10" },
    { title: "Class XII", org: "Example Junior College, Pune", year: "2018 - 2020", description: "93.4%" }],
  experience: [
    { company: "Example Labs", role: "Software Engineer, Data", location: "Pune", dates: "Jul 2024 - Present", bullets: [
      "Built the reporting service in Python and PostgreSQL that the support team opens every morning.",
      "Moved 40 nightly jobs to a queue, so a slow one no longer holds up the rest; **the run now ends by 2 am**.",
      "Wrote checks that stop a bad file before it reaches the reports, and a page that says which file it was.",
      "Went through three years of slow queries with the team and rewrote the twelve that mattered."] },
    { company: "Example Transit Office", role: "Data Intern", location: "Pune", dates: "Jan 2024 - Jun 2024", bullets: [
      "Joined ticket and timetable data from two systems into one table that planners can search.",
      "Documented every column, with the owner and the day it is refreshed."] }],
  projects: [
    { name: "Route Planner", tech: "Python, FastAPI, PostgreSQL", year: "2024", url: "https://github.com/asharao-example/route-planner", bullets: ["Finds bus routes with fewer changes from open timetable data.", "Answers in under 200 ms for a city with 4,000 stops."] },
    { name: "Seed Library", tech: "TypeScript, React, SQLite", year: "2023", url: "https://github.com/asharao-example/seed-library", bullets: ["A catalogue of local seeds with search, used by two community gardens.", "Works without a network and sends changes later."] },
    { name: "Rain Notes", tech: "Python, pandas", year: "2022", url: "https://github.com/asharao-example/rain-notes", bullets: ["Cleans 30 years of public rainfall records and draws one chart per district."] }],
  skills: [
    { category: "Languages", items: "Python, SQL, TypeScript, Bash" }, { category: "Data", items: "PostgreSQL, SQLite, pandas, dbt, scheduled jobs and queues" },
    { category: "Tools", items: "Docker, Git, GitHub Actions, Linux, Grafana" }, { category: "Web", items: "FastAPI, React" }],
  certifications: [
    { title: "Example Certified Data Engineer", org: "Example Academy", year: "2025", url: "https://example.org/certificates/data-engineer" },
    { title: "Databases in Practice", org: "Example Online School", year: "2023", url: "https://example.org/certificates/databases" }],
  awards: [{ title: "First place, Example City Open Data Day", year: "2023" }, { title: "Best final year project, Example Institute of Technology", year: "2024" }],
};

/** Her resume in the Simple template, compiled here. */
async function makeResume(dir) {
  const { fromTailored, render } = await import(pathToFileURL(path.join(app, "engine", "one-page.mjs")).href);
  const tex = render(fromTailored(tailored, { profile, cv: "# Asha Rao\n" }));
  fs.writeFileSync(path.join(dir, "resume.tex"), tex);
  const at = Date.now();
  const failed = await new Promise((r) => execFile("pdflatex", ["-no-shell-escape", "-interaction=nonstopmode", "resume.tex"], { cwd: dir, windowsHide: true, timeout: 45_000, maxBuffer: 16 << 20 }, (e, log) => r(e && { e, log })));
  const pdf = path.join(dir, "resume.pdf");
  if (failed || !fs.existsSync(pdf)) throw new Error(`pdfLaTeX could not make the resume, and the editor's picture needs it. ${failed?.e.code === "ENOENT" ? "Is LaTeX installed?" : String(failed?.log ?? "").slice(-600)}`);
  return { tex, ms: Date.now() - at, pdf: fs.readFileSync(pdf) };
}

/* ===== The pretend engine. Runs inside the page, before the app does. ===== */
function pretend(d) {
  if (location.protocol !== "http:") return;
  // Always the same time of day: Home says good morning, and nothing depends on when this ran.
  const Real = Date, shift = new Real().setHours(10, 20, 0, 0) - Real.now();
  window.Date = class extends Real { constructor(...a) { if (a.length) super(...a); else super(Real.now() + shift); } static now() { return Real.now() + shift; } };

  const set = (k, v) => localStorage.setItem(`jd.${k}`, JSON.stringify(v));
  const people = [{ id: "asha", name: "Asha Rao", ready: true }], root = "/home/asha/JobDesk";
  localStorage.clear();
  set("appearance", d.dark ? "dark" : "light"); localStorage.setItem("jd.appearance.raw", d.dark ? "dark" : "light");
  set("root", root); set("person", "asha"); set("people", people);

  const callbacks = new Map();
  let nextId = 1, heard = 0;
  const say = (m) => callbacks.get(heard)?.({ event: "engine", id: 0, payload: { person: "asha", gen: 1, line: JSON.stringify(m) } });
  const actions = {
    resumes: () => d.resumes,
    "resume-templates": () => d.templates,
    read: (a) => ({ name: a.name, content: d.tex, pdf: `${root}/people/asha/output/${a.name}.pdf` }),
    compile: (a) => ({ ok: true, name: a.name, pdf: `${root}/people/asha/output/${a.name}.pdf`, ms: d.ms, log: "", errors: [], warnings: [], pages: 1, synctex: true }),
    versions: () => [],
    mode: () => ({}),
    "find-search": () => ({ filters: d.words, seededFrom: [] }),
    "find-list": () => d.follow,
    tracker: (a) => ({
      fit: d.fit, closing: d.closing,
      stale: { metadata: { days: a.days, candidates: 0, closed: 0, noteTag: "" }, candidates: [], skipped: [] },
    })[a.op],
  };
  const answer = (m) => {
    if (m.route === "pipeline") return { applications: d.applications, inbox: d.inbox };
    if (m.route === "documents") return [];
    if (m.route === "followups") return d.followups;
    if (m.route === "clis") return { clis: [{ id: "claude", name: "Claude Code", installed: true }] };
    if (m.lib) return m.lib === "report-header" ? d.report : m.fn === "readReport" ? { content: "report" } : [];
    return actions[m.latex?.action]?.(m.latex) ?? {};
  };
  window.__TAURI_EVENT_PLUGIN_INTERNALS__ = { unregisterListener() {} };
  window.__TAURI_INTERNALS__ = {
    metadata: { currentWindow: { label: "main" }, currentWebview: { label: "main", windowLabel: "main" } },
    transformCallback: (f) => { callbacks.set(nextId, f); return nextId++; },
    unregisterCallback: (id) => callbacks.delete(id),
    convertFileSrc: () => "/pretend.pdf",
    invoke: async (cmd, args) => {
      if (cmd === "plugin:event|listen") { if (args.event === "engine") heard = args.handler; return 1; }
      if (cmd === "engine_send") { const m = JSON.parse(args.line); if (!m.cancel) setTimeout(() => say({ id: m.id, status: 200, json: answer(m) }), 5); return 1; }
      if (cmd === "list_people") return people;
      if (cmd === "check_root" || cmd === "phone_connect") return true;
      if (cmd === "find_tools") return { claude: "/bin/claude", pdflatex: "/bin/pdflatex" };
      if (cmd === "phone_status") return { paired: true, connected: true, name: "Asha's PC", root, seen: 1 };
      if (cmd === "phone_file") return args.path;
      return null;
    },
  };
}

/* ===== The pictures ===== */
const DESK = { width: 1280, height: 800 }, HAND = { width: 390, height: 844 };
const openJob = async (p, company) => { await p.until(`${company} in the list`, (x) => { const b = [...document.querySelectorAll(".item.job")].find((e) => e.innerText.includes(x)); b?.click(); return !!b; }, `${company} ·`); await p.says("Tailored resume"); };
const shots = {
  "hero-light": { go: (p) => p.says("Recent jobs") },
  "hero-dark": { dark: true, go: (p) => p.says("Recent jobs") },
  "find-jobs": { go: async (p) => { await p.click("Find jobs"); await p.says("Strong match"); } },
  "job-report": { go: async (p) => { await p.click("My jobs"); await openJob(p, "Bluefern Health"); await p.says("Role Summary"); } },
  "resume-shelf": { go: async (p) => { await p.click("Resume shelf"); await p.says("used 4 times"); } },
  "template-dialog": { go: async (p) => { await p.click("My jobs"); await openJob(p, "Harborlane"); await p.click("Tailored resume"); await p.says("No tailored resume yet"); await p.click("Make tailored resume"); await p.says("Make resume with Simple"); } },
  "latex-editor": {
    resume: true, go: async (p) => {
      await p.click("My jobs"); await openJob(p, "Bluefern Health"); await p.click("Open LaTeX code");
      await p.until("its code", () => document.querySelectorAll(".cm-line").length > 5);
      await p.click("Compile");
      await p.says("no errors");
      await p.until("the PDF", () => !!document.querySelector(".pdfv-page canvas"));
      // Past the settings at the top of the file, to the words of the resume.
      await p.until("the resume's text", () => {
        const box = document.querySelector(".cm-scroller"), line = [...document.querySelectorAll(".cm-line")].find((e) => e.textContent.startsWith("\\begin{document}"));
        if (!line) { box.scrollTop += 300; return false; }
        const off = line.getBoundingClientRect().top - box.getBoundingClientRect().top;
        box.scrollTop += off - 6;
        return Math.abs(off - 6) < 2;
      });
    },
  },
  "phone-jobs": {
    phone: true, go: async (p) => {
      await p.click("Jobs");
      await p.says("Closing soon");
      // The list is what matters here, so it starts at the search box above it.
      await p.js(() => { const main = document.getElementById("main"); main.scrollTop += document.querySelector(".search-in").getBoundingClientRect().top - main.getBoundingClientRect().top - 8; });
    },
  },
  "phone-job": { phone: true, go: async (p) => { await p.click("Jobs"); await openJob(p, "Bluefern Health"); await p.says("Role Summary"); } },
};

/** Scrolls a little, so that no text or button is cut in half at an edge. Runs in the page. */
function tidy() {
  const box = document.querySelector("[role=dialog] .tpl-body") ?? document.getElementById("main");
  const parts = [...box.querySelectorAll("button, input, select, .chip, .co")].map((e) => ({ r: e.getBoundingClientRect(), space: 4, weight: 1 }));
  const range = document.createRange(), walk = document.createTreeWalker(box, NodeFilter.SHOW_TEXT);
  while (walk.nextNode()) if (walk.currentNode.data.trim()) { range.selectNodeContents(walk.currentNode); for (const r of range.getClientRects()) parts.push({ r, space: 0, weight: 3 }); }
  const { top, bottom } = box.getBoundingClientRect(), from = box.scrollTop;
  // Few cuts first (a cut word is worse than a cut edge), then as little scrolling as possible.
  const cut = ({ r, space }, by) => (r.top - by < top + 1 && r.bottom - by > top + 1) || (r.top - by < bottom - 1 && r.bottom - by > bottom - space);
  const cost = (by) => parts.reduce((sum, p) => sum + (p.r.width && cut(p, by) ? p.weight : 0), 0) + by / 100;
  box.scrollTop = from + Array.from({ length: 70 }, (_, by) => by).reduce((a, b) => (cost(b) < cost(a) ? b : a));
}

const only = process.argv[2] ?? "";
if (only === "--list") { console.log(Object.keys(shots).join("\n")); process.exit(0); }
let wanted = Object.entries(shots).filter(([name]) => name.includes(only));
if (!wanted.length) { console.error(`No picture is called ${only}. There are: ${Object.keys(shots).join(", ")}`); process.exit(1); }
if (!BROWSER) { console.error("Chrome or Edge is needed to take the pictures (or set CHROME_PATH)."); process.exit(1); }

const temp = fs.mkdtempSync(path.join(os.tmpdir(), "job-desk-shots-"));
let chrome, vite, failed = 0;
const stop = async () => {
  chrome?.removeAllListeners("exit");
  // On Windows a browser that is still starting can leave parts of itself behind: end them all.
  if (chrome && process.platform === "win32") spawnSync("taskkill", ["/pid", String(chrome.pid), "/t", "/f"], { stdio: "ignore", timeout: 15_000, windowsHide: true });
  chrome?.kill();
  if (vite) await within(5000, "Closing the server", vite.close()).catch(() => {});
  await sleep(500);
  try { fs.rmSync(temp, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }); } catch { /* the browser still holds a file */ }
};
for (const s of ["SIGINT", "SIGTERM"]) process.on(s, () => stop().finally(() => process.exit(1)));
// Whatever happens, no browser is left running.
setTimeout(() => { console.error("This took more than 8 minutes, so it was stopped."); stop().finally(() => process.exit(1)); }, 8 * 60_000).unref();

try {
  /* ----- What the screens are told ----- */
  const code = (...p) => pathToFileURL(path.join(app, ...p)).href;
  // The engine's own list of templates, so the names and the words on them are the real ones.
  process.env.CAREER_OPS_CODE_ROOT = path.join(app, "career-ops");
  process.env.CAREER_OPS_ROOT = temp;
  register(code("engine", "loader.mjs"), { data: { webSrc: path.join(app, "career-ops", "web", "src") } });
  const { templates } = await import(code("engine", "resumes.mjs"));
  const { scorePosting } = await import(code("career-ops", "web", "src", "lib", "core", "inbox-rank.mjs"));
  const { readReport } = await import(code("career-ops", "web", "src", "lib", "report-header.mjs"));
  const deadline = (company, daysLeft) => { const a = applications.find((x) => x.company === company); return { num: Number(a.n), company, role: a.role, closes: day(-daysLeft), daysLeft }; };
  const upcoming = [["Orbitleaf", 27, 1, 0], ["Tallybird", 15, 1, 1], ["Nimbusfold", 9, 0, 1], ["Saffron Grid", 5, 0, 2]].map(([company, ago, followupCount, daysUntilNext]) => {
    const a = applications.find((x) => x.company === company);
    return { num: Number(a.n), date: a.date, company, role: a.role, status: a.status, daysSinceApplication: ago, followupCount, urgency: daysUntilNext ? "waiting" : "overdue", daysUntilNext };
  });
  const list = await templates();
  const data = {
    applications, inbox, resumes: shelf(), templates: { ...list, latex: true }, report: readReport(report),
    fit: { scores: Object.fromEntries(inbox.map((j) => [j.url, scorePosting({ title: j.role, location: j.location, pay: j.compensation }, targets)]).filter(([, s]) => s)), roles: targets.roles.length, error: null },
    closing: { today: day(0), closingSoon: [deadline("Quillstack", 2), deadline("Bluefern Health", 5)], overdue: [] },
    followups: { available: true, upcoming, entries: upcoming.map((u) => ({ ...u, followups: u.company === "Orbitleaf" ? [{ date: day(13), channel: "Email" }] : u.company === "Tallybird" ? [{ date: day(6), channel: "LinkedIn" }] : [] })) },
    words: { positive: targets.roles, negative: [], allow: ["India", "Remote"], block: [], blockHard: [], alwaysAllow: [], sinceDays: 7, ats: ["greenhouse", "lever", "ashby", "workday"], limitPerAts: 150 },
    follow: { mapOn: false, file: "", missing: false, companies: Array.from({ length: 24 }, (_, index) => ({ index, name: `Company ${index + 1}`, url: "https://example.com", provider: "", on: true })), boards: [{ index: 0, name: "Job board", url: "https://example.com", provider: "", on: true }], india: {} },
  };
  let resume = null;
  if (wanted.some(([, s]) => s.resume)) {
    try { resume = await makeResume(temp); } catch (e) {
      failed++;
      console.log(`FAIL  ${wanted.filter(([, s]) => s.resume).map(([name]) => name).join(", ")}\n      ${e.message}`);
      wanted = wanted.filter(([, s]) => !s.resume);
    }
  }

  /* ----- The browser ----- */
  const servePdf = { name: "pretend-pdf", configureServer: (s) => { s.middlewares.use("/pretend.pdf", (_q, r) => { r.setHeader("Content-Type", "application/pdf"); r.end(resume?.pdf ?? ""); }); } };
  // Its own cache, so a dev server or the screen tests can run at the same time.
  vite = await createServer({ root: app, logLevel: "error", cacheDir: path.join(app, "node_modules", ".vite-shots"), plugins: [servePdf], server: { host: "127.0.0.1", port: 0, strictPort: false, hmr: false } });
  await vite.listen();
  const url = `http://127.0.0.1:${vite.httpServer.address().port}/`;
  // The very first time it gets the app's packages ready, which can take a while.
  for (const file of ["", "src/main.tsx"]) await (await get(url + file, 90_000)).text();
  chrome = spawn(BROWSER, ["--headless=new", "--remote-debugging-port=0", `--user-data-dir=${path.join(temp, "browser")}`, "--no-first-run", "--disable-gpu", "--hide-scrollbars", "--force-color-profile=srgb", ...(process.env.CI ? ["--no-sandbox"] : []), "about:blank"], { stdio: ["ignore", "ignore", "pipe"] });
  const devtools = await within(60_000, "Starting the browser", new Promise((resolve, reject) => {
    let s = "";
    chrome.stderr.on("data", (x) => { const m = /DevTools listening on (ws:\S+)/.exec(s += x); if (m) resolve(m[1]); });
    chrome.on("exit", () => reject(new Error(`The browser closed.\n${s}`)));
  }));

  /** The app in a new tab, on Home. */
  const open = async ({ phone, dark }) => {
    const host = new URL(devtools).host;
    const tab = await (await get(`http://${host}/json/new?about:blank`, 20_000, { method: "PUT" })).json();
    const ws = new WebSocket(tab.webSocketDebuggerUrl);
    await within(20_000, "Opening a tab", new Promise((r, no) => { ws.onopen = r; ws.onerror = () => no(new Error("The tab could not be reached.")); }));
    const waiting = new Map(), errors = [];
    let id = 0;
    ws.onmessage = ({ data: text }) => {
      const m = JSON.parse(text);
      if (m.method === "Runtime.exceptionThrown") errors.push(m.params.exceptionDetails.exception?.description ?? m.params.exceptionDetails.text);
      waiting.get(m.id)?.(m); waiting.delete(m.id);
    };
    const cdp = (method, params = {}) => within(20_000, `The browser's answer to ${method}`, new Promise((r) => { waiting.set(++id, r); ws.send(JSON.stringify({ id, method, params })); }));
    const js = async (f, ...args) => {
      const { result } = await cdp("Runtime.evaluate", { expression: `(${f})(...${JSON.stringify(args)})`, awaitPromise: true, returnByValue: true });
      if (result.exceptionDetails) throw new Error(result.exceptionDetails.exception?.description ?? result.exceptionDetails.text);
      return result.result.value;
    };
    let patience = 20_000;
    const until = async (what, f, ...args) => {
      for (const end = Date.now() + patience; Date.now() < end; await sleep(40)) if (await js(f, ...args).catch(() => false)) return;
      throw new Error(`Never happened: ${what}. The screen says:\n${(await js(() => document.body.innerText).catch((e) => e.message)).slice(0, 1200)}\n${errors.join("\n").slice(0, 1500)}`);
    };
    await cdp("Page.enable");
    await cdp("Runtime.enable");
    await cdp("Emulation.setUserAgentOverride", { userAgent: phone ? PHONE : WINDOWS });
    await cdp("Emulation.setDeviceMetricsOverride", { ...(phone ? HAND : DESK), deviceScaleFactor: 2, mobile: !!phone });
    await cdp("Emulation.setEmulatedMedia", { features: [{ name: "prefers-reduced-motion", value: "reduce" }] });
    await cdp("Page.addScriptToEvaluateOnNewDocument", { source: `(${pretend})(${JSON.stringify({ ...data, dark: !!dark, tex: resume?.tex ?? "", ms: resume?.ms ?? 0 })})` });
    await cdp("Page.navigate", { url });
    await until("the opening picture to go", () => { const s = document.getElementById("startup-splash"); s?.getAnimations().forEach((x) => x.finish()); return document.body && !s; });
    patience = 60_000;
    await until("the app to start", () => !!document.querySelector(".window .main .page"));
    patience = 20_000;
    return {
      js, until, errors,
      click: (text) => until(`a "${text}" button`, (x) => { const b = [...document.querySelectorAll("button")].find((e) => e.textContent.trim().startsWith(x) && !e.disabled && e.offsetParent); b?.click(); return !!b; }, text),
      says: (text) => until(`"${text}" on the screen`, (x) => document.body.innerText.includes(x), text),
      /** WebP, at the best quality that keeps the file small. */
      picture: async () => {
        for (const quality of [92, 86, 80, 72, 64, 50]) {
          const { result, error } = await cdp("Page.captureScreenshot", { format: "webp", quality });
          if (error) throw new Error(error.message);
          const bytes = Buffer.from(result.data, "base64");
          if (bytes.length <= LIMIT) return { bytes, quality };
        }
        throw new Error("The picture stays over 250 KB.");
      },
      close: () => { ws.close(); return fetch(`http://${host}/json/close/${tab.id}`, { signal: AbortSignal.timeout(5000) }).catch(() => {}); },
    };
  };

  fs.mkdirSync(out, { recursive: true });
  for (const [name, shot] of wanted) {
    const at = Date.now();
    let p;
    try {
      await within(110_000, "This picture", (async () => {
        p = await open(shot);
        await shot.go(p);
        await p.js(() => { document.activeElement?.blur?.(); });
        await p.until("everything to be drawn", () => document.fonts.status === "loaded" && [...document.images].every((i) => i.complete && i.naturalWidth) && ![...document.querySelectorAll(".sk, .shimmer, .spin, .sync-dot")].some((e) => e.offsetParent));
        await p.js(tidy);
        await sleep(600);
        const bad = await p.js(() => (/undefined|NaN|\[object|went wrong|could not/i.exec(document.body.innerText) ?? [])[0]);
        if (bad || p.errors.length) throw new Error(`The screen shows a problem: ${[bad, ...p.errors].filter(Boolean).join("\n").slice(0, 800)}`);
        const { bytes, quality } = await p.picture();
        fs.writeFileSync(path.join(out, `${name}.webp`), bytes);
        console.log(`ok    docs/images/${name}.webp  ${Math.round(bytes.length / 1024)} KB, quality ${quality} (${Date.now() - at} ms)`);
      })());
    } catch (e) { failed++; console.log(`FAIL  ${name}\n      ${e.message.split("\n").slice(0, 40).join("\n      ")}`); }
    await p?.close();
  }
} catch (e) { failed++; console.error(e.message); } finally { await stop(); }
process.exit(failed ? 1 : 0);
