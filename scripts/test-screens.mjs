#!/usr/bin/env node
// Opens the real screens in a hidden Chrome or Edge, with a pretend engine and a made-up
// person, and checks finding jobs, the AI account and resumes the way someone would use them.
//   node scripts/test-screens.mjs [only the cases whose name has this text, or one of these: "a|b"]
//   node scripts/test-screens.mjs --shots <folder> [desk-light]   pictures of the resume screens instead
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { createServer } from "vite";

const args = process.argv.slice(2);
const shots = args.includes("--shots") ? args.splice(args.indexOf("--shots"), 2)[1] ?? "shots" : null;
const only = (args[0] ?? "").split("|");
const BROWSER = [process.env.CHROME_PATH, "/usr/bin/google-chrome", "/usr/bin/chromium", "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
  "C:/Program Files/Google/Chrome/Application/chrome.exe", "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe"].find((p) => p && fs.existsSync(p));
assert.ok(BROWSER, "Chrome or Edge is needed for this test (or set CHROME_PATH)");
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
/** Nothing here may wait for ever: a lost answer would leave a hidden browser running. */
const within = (ms, what, p) => { let t; return Promise.race([p, new Promise((_, no) => { t = setTimeout(() => no(new Error(`${what} took more than ${ms / 1000} s`)), ms); })]).finally(() => clearTimeout(t)); };

/* ===== The pretend engine. Runs inside the page, before the app does. ===== */
/** `jobs`, `files`, `uses`, `without`: more jobs and resumes, or one less. `hold`: actions that wait
 *  for t.release(). `broken`: actions that fail. `badLay`: a layout doesn't compile. `two`: Ben too. */
function pretend({ newest, before, due, dark, latex = true, resumes: own, alsoSent = [], jobs = [], files = [], uses = {}, without = [], hold = [], broken = [], badLay, two, fresh, prefs, noAi = false, badPage = false, noCv = false, report, inbox } = {}) {
  if (location.protocol !== "http:") return;
  const set = (k, v) => localStorage.setItem(`jd.${k}`, JSON.stringify(v));
  const job = (n) => ({ url: `https://example.com/${n}`, company: `Firm ${n}`, role: "Analyst", done: false });
  const t = (window.t = { calls: [], scans: [], inbox: [job(1)], account: { signedIn: true, email: "asha@example.com", plan: "max" } });
  t.job = job;
  // Someone who uses the app has a resume. `noCv`: not this one.
  if (!fresh && !noCv) t.cv = "# Asha Rao\n\n## Projects\n- **Route planner** -- Python. Finds bus routes with fewer changes.\n";
  if (inbox) t.inbox = inbox.map((role, i) => ({ ...job(i + 1), role }));
  t.prefs = prefs;
  t.notices = [];
  // `before`: what the app kept from the last time it was open.
  localStorage.clear();
  for (const [k, v] of Object.entries(before ?? {})) set(k, v);
  t.newest = newest;
  if (dark != null) { set("appearance", dark ? "dark" : "light"); localStorage.setItem("jd.appearance.raw", dark ? "dark" : "light"); }
  const people = [{ id: "asha", name: "Asha Rao", ready: true }, ...(two ? [{ id: "ben", name: "Ben Example", ready: true }] : [])];
  // `fresh`: nobody is here yet, so the app opens its first setup.
  if (!fresh) { set("root", "/r"); set("person", "asha"); set("people", people); }
  t.due = () => set("scanSchedule./r.asha", { hours: 1, next: 1 });
  if (due) t.due();
  // The schedule is looked at once a minute; here, five times a second.
  const every = window.setInterval.bind(window);
  window.setInterval = (f, ms, ...a) => every(f, ms === 60000 ? 200 : ms, ...a);

  const words = { positive: ["Saved Title"], negative: [], allow: [], block: [], blockHard: [], alwaysAllow: [], sinceDays: 7, ats: ["lever"], limitPerAts: 5 };
  const follow = { mapOn: false, file: "", missing: false, companies: [{ index: 0, name: "Acme", url: "https://acme.test", provider: "", on: true }], boards: [], india: { internshala: { name: "Internshala", present: false, on: false } } };

  /* ----- Resumes: the same rules and answers as the engine ----- */
  const out = "/r/people/asha/output";
  const file = (name, type, o = {}) => ({ name, type, template: type === "LaTeX" ? "one-page" : null, pdf: `${out}/${name}.pdf`, tex: type === "LaTeX" ? `${out}/latex/${name}.tex` : null, html: type === "LaTeX" ? null : `${out}/${name}.html`, mtime: 1, same: name, reports: [], ...o });
  const row = (n, company, role, status, score = 4.3) => ({ n, company, role, status, date: `2026-03-0${n}`, score: `${score}/5`, pdf: "", report: `[00${n}](reports/00${n}-${company.toLowerCase()}.md)`, notes: "", url: `https://example.com/jobs/${n}`, location: "Pune" });
  const ACME = "Asha_Rao_Acme_Backend_Engineer_Resume", INITECH = "Asha_Rao_Initech_Data_Engineer_Resume";
  t.apps = own ? [
    row("1", "Acme", "Backend Engineer", "Applied"), row("2", "Globex", "Platform Engineer", "Interview", 4.1), row("3", "Initech", "Data Engineer", "Evaluated"),
    row("4", "Hooli", "Product Engineer", "Evaluated", 4.6), row("5", "Umbrella", "Data Analyst", "Evaluated", 4), row("6", "Stark", "Analyst", "Applied"), row("7", "Wayne", "Analyst", "Applied"),
  ] : [];
  t.items = own ? [
    file("Asha Rao", "LaTeX", { mtime: 9 }), file(ACME, "LaTeX", { mtime: 8, reports: ["1", "2"] }),
    file(INITECH, "Web page", { mtime: 7, template: "web-modern", reports: ["3"] }), file("cv-asha-rao-umbrella-2026-03-05", "Web page", { mtime: 5, reports: ["5"] }),
  ] : [];
  t.uses = own ? {
    1: { resume: ACME, sent: { resume: ACME, at: 1 }, content: true }, 2: { resume: ACME, sent: { resume: ACME, at: 2 } }, 3: { resume: INITECH, content: true },
    6: { sent: { resume: "Asha Rao", at: 3 } }, 7: { sent: { resume: "Asha_Rao_Wayne_Analyst_Resume", at: 4 } },
  } : {};
  // Set before the app reads its list, or it shows the statuses from before.
  for (const n of alsoSent) { t.apps.find((a) => a.n === n).status = "Applied"; t.uses[n] = { sent: { resume: ACME, at: 1 } }; }
  for (const j of jobs) t.apps.push(row(...j));
  for (const [name, type, o] of files) t.items = [file(name, type, o), ...t.items.filter((i) => i.name !== name)];
  t.items = t.items.filter((i) => !without.includes(i.name));
  for (const [n, u] of Object.entries(uses)) { t.uses[n] = u; if (u.sent) t.apps.find((a) => a.n === n).status = "Applied"; }
  Object.assign(t, { hold, broken, held: [] });
  t.release = () => { t.hold = []; t.held.splice(0).forEach((f) => f()); };
  const T = (id, name, type, about) => ({ id, name, type, about, own: false });
  t.templates = { default: "one-page", latex, templates: [
    T("one-page", "Simple", "LaTeX", "Everything on a single page, with thin lines between the sections."), T("classic", "Classic", "LaTeX", "The LaTeX look Job Desk had before."),
    T("web-standard", "Standard", "Web page", "Clean and simple, with a short summary."), T("web-modern", "Modern", "Web page", "A coloured name and tinted skills."),
    T("web-compact", "Compact", "Web page", "Smaller text, for a long history."), T("web-executive", "Executive", "Web page", "Wide margins and a serif face."),
  ] };
  const plain = (n) => String(Number(n));
  /** A resume is on disk now, in this template, for this job. */
  t.lay = (asked, template, report) => {
    // One in the archive is never replaced: the new one gets the next free name.
    let name = asked;
    for (let n = 2; t.items.some((i) => i.name === asked && i.archived) && (name === asked || t.items.some((i) => i.name === name)); n++) name = `${asked}_${n}`;
    const type = t.templates.templates.find((x) => x.id === template)?.type ?? "LaTeX";
    t.items = [file(name, type, { template, mtime: 10 + t.calls.length, same: `${name} ${template}`, reports: report ? [plain(report)] : [] }), ...t.items.filter((i) => i.name !== name)];
    if (report) t.uses[plain(report)] = { ...t.uses[plain(report)], resume: name, content: true };
    return { ok: true, name, pdf: `${out}/${name}.pdf`, ms: 1200, log: "", errors: [], type, template, ...(type === "LaTeX" ? { tex: "\\documentclass{article}" } : {}) };
  };
  /** End a resume run: with the resume, or `error`, with the words kept or not. */
  t.runs = [];
  t.endRun = ({ error, kept } = {}) => {
    const m = t.runs.shift(), say2 = (event) => say({ id: m.id, status: 200, event });
    if (error) { if (kept) t.uses[plain(m.body.input)] = { ...t.uses[plain(m.body.input)], content: true }; say2({ type: "error", msg: error }); }
    else t.lay(m.body.name, m.body.template, m.body.input);
    say2({ type: "done" }); say({ id: m.id, status: 200, end: true });
  };
  const resumes = (m, a, ok) => {
    if (t.broken.includes(a.action)) return say({ id: m.id, error: "The list could not be read." }), true;
    if (t.hold.includes(a.action)) return t.held.push(() => resumes(m, a, ok)), true;
    const use = (n) => (t.uses[plain(n)] ??= {});
    if (a.action === "resumes") return ok({ items: t.items, jobs: t.uses }), true;
    if (a.action === "resume-templates") return ok(t.templates), true;
    if (a.action === "resume-default") return ok(t.templates = { ...t.templates, default: a.template }), true;
    if (a.action === "resume-use") { use(a.report).resume = a.resume; t.items.find((i) => i.name === a.resume).reports.push(plain(a.report)); return ok({ ok: true }), true; }
    if (a.action === "resume-archive") {
      if (a.resumes.some((n) => n === "Asha Rao" || !t.items.some((i) => i.name === n))) return say({ id: m.id, error: "That resume can't be archived." }), true;
      t.items = t.items.map((i) => (a.resumes.includes(i.name) ? { ...i, archived: a.archived } : i));
      return ok({ ok: true }), true;
    }
    if (a.action === "resume-label") { t.items = t.items.map((i) => (a.resumes.includes(i.name) ? { ...i, label: a.label || undefined } : i)); return ok({ ok: true }), true; }
    if (a.action === "resume-words") return ok({ name: `${a.name}.tex`, text: "\\documentclass{article}...", words: "Asha Rao" }), true;
    if (a.action === "resume-make-main") {
      const from = t.items.find((i) => i.name === a.name), main = t.items.find((i) => i.name === "Asha Rao"), twin = main && t.items.find((i) => i !== main && i.same === main.same);
      const old = main && !twin ? { ...file("Asha Rao old main", main.type, { template: main.template, own: main.own, mtime: main.mtime, same: main.same }), label: "Old main" } : null;
      t.items = [file("Asha Rao", from.type, { template: from.template, own: from.own, mtime: 50, same: from.same }), ...(old ? [old] : []), ...t.items.filter((i) => i !== main)];
      return ok({ name: "Asha Rao", old: old?.name ?? null }), true;
    }
    if (a.action === "resume-new") { t.items = [file(a.name, "LaTeX", { pdf: null, own: true, template: null, mtime: 30, same: `own:${a.name}` }), ...t.items]; return ok({ name: a.name }), true; }
    if (a.action === "resume-rename") { const i = t.items.find((x) => x.name === a.from); t.items = [{ ...file(a.to, i.type), own: i.own, template: i.template, reports: i.reports, pdf: i.pdf && `${out}/${a.to}.pdf`, mtime: i.mtime }, ...t.items.filter((x) => x !== i)]; for (const u of Object.values(t.uses)) { if (u.resume === a.from) u.resume = a.to; if (u.sent?.resume === a.from) u.sent.resume = a.to; } return ok({ name: a.to }), true; }
    if (a.action === "resume-copy") {
      const from = t.items.find((i) => i.name === a.from), copy = { ...file(a.name, "LaTeX"), template: from.template, same: from.same, reports: [plain(a.report)], mtime: 20 };
      t.items = [copy, ...t.items]; use(a.report).resume = a.name;
      return ok({ name: a.name, pdf: copy.pdf, tex: copy.tex }), true;
    }
    if (a.action === "tailored" || (a.action === "write" && a.source.kind === "cv")) {
      say({ id: m.id, status: 200, event: { type: "status", label: "Building the page…" } });
      if (badLay) return ok({ ok: false, name: t.items.some((i) => i.name === a.name && i.archived) ? `${a.name}_2` : a.name, pdf: null, ms: 900, log: "", errors: [{ msg: "Undefined control sequence." }], tex: "Half made" }), true;
      return ok(t.lay(a.name, a.template ?? t.templates.default, a.action === "tailored" ? a.report : null)), true;
    }
    if (a.action === "read") return ok({ name: a.name, content: t.items.find((i) => i.name === a.name)?.tex ? "\\documentclass{article}\n\\begin{document}\nAsha\n\\end{document}\n" : null, pdf: `${out}/${a.name}.pdf` }), true;
    if (a.action === "trash") {
      for (const n of a.sent?.reports ?? []) use(n).sent ??= { resume: a.sent.resume, at: 5 };
      t.items = t.items.filter((i) => !a.paths.includes(i.pdf));
      return ok({ trashed: a.paths, failed: [] }), true;
    }
    return false;
  };

  const callbacks = new Map();
  let nextId = 1, heard = 0;
  const say = (m) => callbacks.get(heard)?.({ event: "engine", id: 0, payload: { person: "asha", gen: 1, line: JSON.stringify(m) } });
  /** End a company scan with what it found. */
  t.finish = (s, r = {}) => { t.scans = t.scans.filter((x) => x !== s); say({ id: s.id, status: 200, json: { scanned: 1, found: 5, filtered: 0, duplicates: 0, added: 0, addedUrls: [], failed: [], skipped: 0, ...r } }); };
  // Files in scripts/screens add answers of their own: t.more.push((m, ok, say) => true when it answered).
  t.more = [];
  const answer = (m) => {
    const ok = (json) => setTimeout(() => say({ id: m.id, status: 200, json }), 5);
    const a = m.latex;
    if (!m.cancel && t.more.some((f) => f(m, ok, say))) return;
    if (m.cancel) { const s = t.scans.find((x) => x.id === m.id); if (s) t.finish(s, { stopped: true }); return; }
    if (m.route === "pipeline") return ok({ applications: t.apps, inbox: t.inbox });
    if (m.route === "documents") return ok([]);
    if (a?.action === "new-person") { t.made = a; if (a.cv) t.cv = a.cv; people.push({ id: m.person ?? "asha", name: a.name, ready: true }); return ok({ written: [] }); }
    if (a?.action === "profile" && a.op === "file") return ok({ name: a.path.split("/").pop(), kind: "latex", text: "\\documentclass{article}...", words: "Asha Rao\n\n## Projects\n- Route planner, which finds bus routes with fewer changes." });
    if (a?.action === "profile" && a.op === "prefs") return ok(t.prefs);
    if (a?.action === "profile" && a.op === "save-prefs") { t.savedPrefs = a.prefs; return ok({ written: ["portals.yml"], prefs: t.prefs = { ...t.prefs, ...a.prefs } }); }
    if (a?.action === "resume-main-file") { t.items = [file("Asha Rao", "LaTeX", { template: null, own: true, mtime: 40, same: "own:main" }), ...t.items.filter((i) => i.name !== "Asha Rao")]; return ok({ ok: true, name: "Asha Rao", pdf: `${out}/Asha Rao.pdf`, ms: 900, errors: [], log: "" }); }
    // The resume text: t.cv, null when there is none. The engine's own rule says what may be saved.
    if (m.route === "cv") {
      const hash = async (s) => [...new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s)))].map((b) => b.toString(16).padStart(2, "0")).join("");
      return (async () => {
        const disk = { exists: t.cv != null, hash: t.cv != null ? await hash(t.cv) : "" };
        if (m.method !== "POST") return ok({ content: t.cv ?? "", ...disk });
        window.Buffer ??= { byteLength: (s) => new TextEncoder().encode(s).length };
        const may = (await import("/career-ops/web/src/lib/cv-write.mjs")).decideCvWrite(disk, m.body);
        if (!may.ok) return say({ id: m.id, status: may.status, json: { error: may.error } });
        t.cv = m.body.content;
        return ok({ ok: true, backedUp: disk.exists, hash: await hash(t.cv) });
      })();
    }
    if (m.route === "status" && m.body) { Object.assign(t.apps.find((x) => x.n === m.body.n), { status: m.body.status }); return ok({ ok: true }); }
    if (m.route === "run") { say({ id: m.id, status: 200, event: { type: "status", label: "Reading the job…" } }); return t.runs.push(m); }
    if (m.lib) return ok(m.fn === "readReport" && m.lib === "career-ops" ? { content: "x" } : m.lib === "report-header" ? { title: "Fit", fields: [], body: report ?? "## Summary\n\nA good match for the role." } : []);
    if (a && resumes(m, a, ok)) return;
    if (a?.action === "versions") return ok([{ id: "20260301-101010-000", time: 1772340000000, bytes: 9, lines: 4, name: "Before Acme" }]);
    if (a?.action === "version") return ok({ id: a.id, content: "\\documentclass{article}\n\\begin{document}\nAsha before\n\\end{document}\n" });
    if (a?.action === "ai-check") return ok({ ok: true, said: "READY" });
    if (a?.action === "compile") return ok({ ok: true, name: a.name, pdf: `${out}/${a.name}.pdf`, ms: 900, log: "", errors: [], warnings: [], pages: 1, synctex: true });
    if (noAi && m.route === "clis") return ok({ clis: [{ id: "claude", name: "Claude Code", installed: false }] });
    if (badPage && m.route === "followups") return ok({ available: true, entries: 5 });
    if (m.route === "clis") return ok({ clis: [{ id: "claude", name: "Claude Code", installed: true }, { id: "codex", name: "Codex", installed: true }, { id: "kimi", name: "Kimi", installed: true }] });
    if (m.route === "explore") return setTimeout(() => { say({ id: m.id, status: 200, event: { kind: "done", offers: [] } }); say({ id: m.id, status: 200, end: true }); }, 20);
    if (a?.action === "find-search") return ok({ filters: words, seededFrom: [] });
    if (a?.action === "find-list") return ok(follow);
    if (a?.action === "find-board") { t.board = a; return ok({ ...follow, india: { internshala: { name: "Internshala", present: true, on: a.on } } }); }
    if (a?.action === "find-directory") return ok({ total: 90, hits: Array.from({ length: 30 }, (_, i) => ({ name: `Board ${a.offset + i + 1}`, url: `https://b${a.offset + i}.test`, ats: "lever", jobs: null })) });
    if (a?.action === "find-scan") {
      // The engine's own rule: one company scan at a time.
      if (t.scans.length) return setTimeout(() => say({ id: m.id, error: "A company scan is already running for this profile, maybe from another device. Its new jobs will appear in your inbox." }), 5);
      t.scans.push({ id: m.id, since: a.since });
      return setTimeout(() => { say({ id: m.id, status: 200, event: { kind: "start", total: 10 } }); say({ id: m.id, status: 200, event: { kind: "progress", done: 3, total: 10 } }); }, 5);
    }
    if (a?.action === "tracker" && a.op === "closing") return ok({ today: "2026-12-23", closingSoon: [], overdue: [] });
    if (a?.action === "tracker" && a.op === "stale") return ok({ metadata: { days: a.days, candidates: 0, closed: 0, noteTag: "" }, candidates: [], skipped: [] });
    // Anything else: nothing there yet.
    ok({ scores: {}, roles: 0, error: null, items: [], jobs: [], files: [] });
  };
  window.__TAURI_EVENT_PLUGIN_INTERNALS__ = { unregisterListener() {} };
  window.__TAURI_INTERNALS__ = {
    metadata: { currentWindow: { label: "main" }, currentWebview: { label: "main", windowLabel: "main" } },
    transformCallback: (f) => { callbacks.set(nextId, f); return nextId++; },
    unregisterCallback: (id) => callbacks.delete(id),
    convertFileSrc: (p) => `/pretend.pdf?${encodeURIComponent(p)}`,
    invoke: async (cmd, args) => {
      if (cmd === "plugin:event|listen") { if (args.event === "engine") heard = args.handler; if (args.event === "update") t.progress = (done, total) => callbacks.get(args.handler)?.({ event: "update", id: 0, payload: { done, total } }); return 1; }
      if (cmd === "engine_send") { const m = JSON.parse(args.line); t.calls.push(m); answer(m); return 1; }
      const own = t.native?.(cmd, args); // a case's own answer
      if (own !== undefined) return own;
      if (cmd === "list_people") return fresh && !t.made ? [] : people;
      if (cmd === "default_home") return "/home/asha/JobDesk";
      if (cmd === "plugin:dialog|open") return t.pick ?? null;
      if (cmd === "check_root") return true;
      if (noAi && cmd === "find_tools") return { node: null, claude: null, antigravity: t.hasAi ? "/bin/agy" : null, codex: null, pdflatex: null, browser: null };
      if (cmd === "find_tools") return { claude: "/bin/claude", pdflatex: latex ? "/bin/pdflatex" : null };
      if (cmd === "ai_account") { t.asked = args.cli; return args.cli === "kimi" ? null : t.account; }
      if (cmd === "open_setup_terminal") { t.opened = args.kind; return null; }
      if (cmd === "plugin:app|version") return t.version ?? "0.3.7";
      // Updates: t.newest is what GitHub says, t.phoneWaits a phone that wants an answer.
      if (cmd === "update_check") { t.looked = (t.looked ?? 0) + 1; if (t.newest === "off") throw new Error("no internet"); return t.newest ?? null; }
      if (cmd === "notice_show") { t.notices.push(args); return null; }
      if (cmd === "update_busy") return !!t.phoneWaits;
      if (cmd === "update_get") return new Promise((done, no) => { t.got = done; t.gotNot = no; });
      if (cmd === "update_install") { t.installed = JSON.parse(localStorage.getItem("jd.updating")); if (t.cantInstall) throw new Error(t.cantInstall); return new Promise(() => {}); }
      if (cmd === "plugin:opener|open_url") { t.link = args.url; return null; }
      // On a phone: paired, with its computer there.
      if (cmd === "phone_status") return { paired: true, connected: true, name: "Asha's PC", root: "/r", seen: 1 };
      if (cmd === "phone_connect") return true;
      if (cmd === "phone_file") return args.path;
      return null;
    },
  };
}

/* ===== The browser ===== */
/** A one-page resume, for the places that show a PDF. */
function samplePdf() {
  const text = (x, y, size, t, bold) => `BT /${bold ? "F2" : "F1"} ${size} Tf ${x} ${y} Td (${t}) Tj ET`;
  const section = (y, t, lines) => [text(56, y, 12, t, true), `0.6 w 56 ${y - 5} m 556 ${y - 5} l S`, ...lines.map((l, i) => text(64, y - 22 - i * 15, 9.5, l))];
  const body = [text(258, 740, 20, "Asha Rao", true), text(196, 722, 9.5, "Pune  |  asha@example.com  |  github.com/asha-example"),
    ...section(690, "Education", ["B.Tech in Computer Science, Example Institute of Technology, 2022 to 2026"]),
    ...section(640, "Experience", ["Software Intern, Example Labs", "Built a reporting service in Python that the support team uses each day.", "Moved nightly jobs to a queue, so a slow one no longer holds up the rest."]),
    ...section(560, "Projects", ["Route planner: finds bus routes with fewer changes.", "Seed library: a catalogue of local seeds, with search."]),
    ...section(494, "Technical Skills", ["Languages: Python, TypeScript, SQL", "Tools: PostgreSQL, Docker, Git"])].join("\n");
  const parts = ["<< /Type /Catalog /Pages 2 0 R >>", "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
    "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 5 0 R /F2 6 0 R >> >> /Contents 4 0 R >>", `<< /Length ${body.length} >>\nstream\n${body}\nendstream`,
    "<< /Type /Font /Subtype /Type1 /BaseFont /Times-Roman >>", "<< /Type /Font /Subtype /Type1 /BaseFont /Times-Bold >>"];
  let out = "%PDF-1.4\n";
  const at = parts.map((p, i) => { const o = out.length; out += `${i + 1} 0 obj\n${p}\nendobj\n`; return o; });
  return `${out}xref\n0 ${parts.length + 1}\n0000000000 65535 f \n${at.map((o) => `${String(o).padStart(10, "0")} 00000 n \n`).join("")}trailer\n<< /Size ${parts.length + 1} /Root 1 0 R >>\nstartxref\n${out.length}\n%%EOF\n`;
}
const servePdf = { name: "pretend-pdf", configureServer: (s) => { s.middlewares.use("/pretend.pdf", (_q, r) => { r.setHeader("Content-Type", "application/pdf"); r.end(samplePdf()); }); } };
const vite = await createServer({ logLevel: "error", plugins: [servePdf], server: { port: 0, strictPort: false, hmr: false } });
await vite.listen();
const url = `http://localhost:${vite.httpServer.address().port}/`;
const profile = fs.mkdtempSync(path.join(os.tmpdir(), "job desk screens-"));
const chrome = spawn(BROWSER, ["--headless=new", "--remote-debugging-port=0", `--user-data-dir=${profile}`, "--no-first-run", "--disable-gpu", "--window-size=1300,900", ...(process.env.CI ? ["--no-sandbox"] : []), "about:blank"], { stdio: ["ignore", "ignore", "pipe"] });
const stopChrome = () => { chrome.removeAllListeners("exit"); chrome.kill(); };
for (const s of ["SIGINT", "SIGTERM"]) process.on(s, () => { stopChrome(); process.exit(1); });
const devtools = await within(60_000, "Starting the browser", new Promise((resolve, reject) => {
  let s = "";
  chrome.stderr.on("data", (d) => { const m = /DevTools listening on (ws:\S+)/.exec(s += d); if (m) resolve(m[1]); });
  chrome.on("exit", () => reject(new Error(`The browser closed.\n${s}`)));
})).catch((e) => { stopChrome(); throw e; });

const PHONE = "Mozilla/5.0 (Linux; Android 15; Pixel 8 Build/AP3A; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/140.0.0.0 Mobile Safari/537.36";
// The tabs that are open, and what was asked last, to name a wait that went on too long.
const tabs = new Set();
let last = "";
/** Asks the browser and not the tab: a tab that is closing doesn't always get to answer. */
const closeTab = async (id) => { tabs.delete(id); await fetch(`http://${new URL(devtools).host}/json/close/${id}`, { signal: AbortSignal.timeout(5000) }).catch(() => {}); };
/** The app in a new tab, opened at `start`. `o` is for pretend(); `phone` shows the phone's app; `size` is [width, height]. */
async function open(due, { start = "Find jobs", phone, size, ...o } = {}) {
  const { host } = new URL(devtools);
  const tab = await (await fetch(`http://${host}/json/new?about:blank`, { method: "PUT", signal: AbortSignal.timeout(20_000) })).json();
  tabs.add(tab.id);
  const ws = new WebSocket(tab.webSocketDebuggerUrl);
  await within(20_000, "Opening a tab", new Promise((r, no) => { ws.onopen = r; ws.onerror = () => no(new Error("The tab could not be reached.")); }));
  const waiting = new Map();
  const errors = [];
  let id = 0;
  ws.onmessage = ({ data }) => {
    const m = JSON.parse(data);
    if (m.method === "Runtime.exceptionThrown") errors.push(m.params.exceptionDetails.exception?.description ?? m.params.exceptionDetails.text);
    waiting.get(m.id)?.(m); waiting.delete(m.id);
  };
  const gone = new Promise((_, no) => { ws.onclose = () => no(new Error("The tab closed.")); });
  gone.catch(() => {});
  const cdp = (method, params = {}) => within(45_000, `The browser's answer to ${method}`, Promise.race([gone, new Promise((r) => { waiting.set(++id, r); ws.send(JSON.stringify({ id, method, params })); })]));
  const js = async (f, ...args) => {
    const { result } = await cdp("Runtime.evaluate", { expression: `(${f})(...${JSON.stringify(args)})`, awaitPromise: true, returnByValue: true });
    if (result.exceptionDetails) throw new Error(result.exceptionDetails.exception?.description ?? result.exceptionDetails.text);
    return result.result.value;
  };
  const until = async (what, f, ...args) => {
    last = what;
    for (const end = Date.now() + 30_000; Date.now() < end; await sleep(40)) if (await js(f, ...args).catch(() => false)) return;
    throw new Error(`Never happened: ${what}. The screen says:\n${(await js(() => document.body.innerText).catch((e) => e.message)).slice(0, 1500)}\n${errors.join("\n").slice(0, 1500)}`);
  };
  await cdp("Page.enable");
  await cdp("Runtime.enable");
  if (phone) {
    await cdp("Emulation.setUserAgentOverride", { userAgent: PHONE });
    await cdp("Emulation.setDeviceMetricsOverride", { width: 390, height: 844, deviceScaleFactor: 2, mobile: true });
  } else if (size) await cdp("Emulation.setDeviceMetricsOverride", { width: size[0], height: size[1], deviceScaleFactor: 1, mobile: false });
  else if (shots) await cdp("Emulation.setDeviceMetricsOverride", { width: 1300, height: 900, deviceScaleFactor: 1, mobile: false });
  await cdp("Page.addScriptToEvaluateOnNewDocument", { source: `(${pretend})(${JSON.stringify({ due, ...o })})` });
  for (const x of extra) if (x.pretend) await cdp("Page.addScriptToEvaluateOnNewDocument", { source: `if (window.t) (${x.pretend})(window.t, ${JSON.stringify(o)})` });
  await cdp("Page.navigate", { url });
  const page = {
    js, until,
    click: (text) => until(`a "${text}" button`, (x) => { const b = [...document.querySelectorAll("button")].find((e) => e.textContent.trim().startsWith(x) && !e.disabled && e.offsetParent); b?.click(); return !!b; }, text),
    says: (text) => until(`"${text}" on the screen`, (x) => document.body.innerText.includes(x), text),
    has: (text) => js((x) => document.body.innerText.includes(x), text),
    type: (label, text) => js((l, v) => { const e = [...document.querySelectorAll("[role=dialog] textarea")][l]; Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value").set.call(e, v); e.dispatchEvent(new Event("input", { bubbles: true })); }, label, text),
    /** A template or a resume in the dialog, by the words on it. */
    choose: (text) => until(`"${text}" to choose`, (x) => { const l = [...document.querySelectorAll("[role=dialog] label")].find((e) => e.querySelector("input[type=radio]:not(:disabled)") && e.innerText.includes(x)); l?.click(); return !!l; }, text),
    /** A button on a card of the shelf, by words on that card. */
    onCard: (text, button) => until(`"${button}" on the card with "${text}"`, (x, b) => { const e = [...document.querySelectorAll(".shelf .doc:not(.new)")].find((d) => d.innerText.includes(x)); const hit = [...(e?.querySelectorAll("button") ?? [])].find((q) => q.textContent.trim() === b); hit?.click(); return !!hit; }, text, button),
    /** What a card on the shelf says, by a word in it. */
    card: (text) => js((x) => [...document.querySelectorAll(".shelf .doc:not(.new)")].filter((e) => e.innerText.includes(x)).map((e) => e.innerText.replace(/\s+/g, " ").trim()), text),
    calls: (action) => js((x) => window.t.calls.filter((c) => c.latex?.action === x).map((c) => c.latex), action),
    ran: () => js(() => window.t.calls.filter((c) => c.route === "run").map((c) => c.body)),
    key: async (key, code) => { for (const type of ["keyDown", "keyUp"]) await cdp("Input.dispatchKeyEvent", { type, key, code: key, windowsVirtualKeyCode: code, ...(key === "Enter" && type === "keyDown" ? { text: "\r" } : {}) }); },
    job: async (company) => { await page.click(phone ? "Jobs" : "My jobs"); await until(`${company} in the list`, (x) => { const b = [...document.querySelectorAll(".item.job")].find((e) => e.innerText.includes(x)); b?.click(); return !!b; }, `${company} ·`); await page.says("Tailored resume"); },
    shot: async (name) => { await sleep(450); fs.writeFileSync(path.join(shots ?? process.env.SHOTS, `${name}.png`), Buffer.from((await cdp("Page.captureScreenshot", { format: "png" })).result.data, "base64")); },
    close: () => closeTab(tab.id),
  };
  // The opening picture covers the app for five seconds, and nothing under it takes the keyboard.
  await until("the opening picture to go", () => { const s = document.getElementById("startup-splash"); s?.getAnimations().forEach((x) => x.finish()); return document.body && !s; });
  if (start) await page.click(start);
  return page;
}

/* ===== What someone does ===== */
// Parts with a file of their own: { pretend(t, o), cases({ open, assert, sleep }) }.
const partsDir = path.join(import.meta.dirname, "screens");
const extra = await Promise.all(fs.readdirSync(partsDir).filter((f) => f.endsWith(".mjs")).sort().map((f) => import(pathToFileURL(path.join(partsDir, f)).href)));
const cases = {
  ...Object.assign({}, ...extra.map((x) => x.cases?.({ open, assert, sleep }) ?? {})),
  "update: it downloads by itself, asks, waits for work that goes on and installs": async () => {
    const p = await open(false, { start: "My jobs", newest: { version: "0.3.8", notes: "## New\n\n- **Faster lists** on every page." }, resumes: true });
    await p.until("the download to start", () => !!window.t.got && !!window.t.progress);
    assert.equal(await p.has("0.3.8"), false, "nothing is said until it can be installed");
    await p.js(() => { window.t.progress(40, 100); window.t.got(); });
    await p.says("Job Desk 0.3.8 is ready to install");
    assert.equal(await p.js(() => window.t.installed), undefined, "it asks first");
    await p.click("What's new");
    await p.says("Faster lists");
    assert.equal(await p.has("You have 0.3.7"), true);
    await p.js(() => { window.t.phoneWaits = true; });
    await p.js(() => [...document.querySelectorAll("[role=dialog] .btn.primary, [role=alertdialog] .btn.primary")].find((b) => b.textContent === "Restart to update").click());
    await p.says("something your phone asked for");
    assert.equal(await p.js(() => window.t.installed), undefined, "nothing closes while work goes on");
    await p.js(() => { window.t.phoneWaits = false; });
    await p.says("Installing");
    await p.until("the installer", () => window.t.installed?.to === "0.3.8" && window.t.installed.installing);
    await p.key("Escape", 27);
    assert.equal(await p.has("Installing"), true, "it can't be waved away half way");
  },
  "update: one closed during the download asks before it installs, and typed LaTeX is saved first": async () => {
    const p = await open(false, { start: "Settings", newest: { version: "0.3.10", notes: "" }, resumes: true });
    await p.click("Update to 0.3.10");
    await p.says("Downloading");
    await p.until("the download to start", () => !!window.t.got);
    await p.js(() => window.t.progress(40, 100));
    await p.says("40%");
    await p.click("Keep working");
    await p.click("Resume shelf");
    await p.onCard("Asha Rao", "LaTeX code");
    await p.until("the code", () => !!document.querySelector(".cm-content"));
    await p.js(() => { localStorage.setItem("jobdesk.autoCompile", "0"); });
    await p.js(() => window.t.got());
    await p.says("Job Desk 0.3.10 is ready to install");
    assert.equal(await p.js(() => window.t.installed), undefined, "the app stays open until it is asked to close");
    await p.js(() => { const e = document.querySelector(".cm-content"); e.focus(); document.execCommand("insertText", false, "Typed just now"); });
    await p.click("Restart to update");
    await p.until("the installer", () => !!window.t.installed);
    assert.ok((await p.calls("compile")).at(-1)?.content.includes("Typed just now"), "the new text was saved");
  },
  "update: a failed one says why and can be tried again": async () => {
    const p = await open(false, { start: "Settings", newest: { version: "0.4.0", notes: "x" } });
    await p.click("Update to 0.4.0");
    await p.until("the download to start", () => !!window.t.got);
    // By itself it fails without a word, and can be asked for.
    await p.js(() => { window.t.got = null; window.t.gotNot(new Error("no internet")); });
    await p.click("Update now");
    await p.until("the download that was asked for", () => !!window.t.got);
    await p.js(() => { window.t.gotNot(new Error("The signature could not be checked.")); });
    await p.says("The update stopped: The signature could not be checked.");
    await p.js(() => { window.t.got = null; });
    await p.click("Try again");
    await p.until("a second download", () => !!window.t.got);
    await p.js(() => { window.t.cantInstall = "Job Desk is open in another window. Close that one, then try again."; window.t.got(); });
    await p.says("open in another window");
    await p.click("Download page");
    assert.match(await p.js(() => window.t.link), /JobDesk\/releases\/latest$/);
  },
  "update: the switch stops the asking, and the button still looks": async () => {
    const p = await open(false, { start: "Settings", before: { updates: false }, newest: { version: "0.3.8", notes: "" } });
    await sleep(4500);
    assert.equal(await p.js(() => window.t.looked), undefined, "nobody asked GitHub");
    await p.js(() => { window.t.newest = null; });
    await p.click("Check for updates");
    await p.says("You have the newest version");
    await p.js(() => { window.t.newest = "off"; });
    await p.click("Check for updates");
    await p.says("Could not check for updates");
    await p.js(() => { window.t.newest = { version: "0.3.8", notes: "" }; document.querySelector("[aria-label='Get new versions']").click(); });
    await p.until("the download", () => !!window.t.got);
    await p.js(() => window.t.got());
    await p.says("Job Desk 0.3.8 is ready to install");
    assert.equal(await p.js(() => localStorage.getItem("jd.updates")), "true");
  },
  "update: the same version isn't announced twice in a day, and the last update is reported": async () => {
    const p = await open(false, { start: "Settings", before: { updateTold: { version: "0.3.8", at: Date.now() - 3600_000 }, updating: { to: "0.3.7", installing: true } }, newest: { version: "0.3.8", notes: "" } });
    await p.says("Update to 0.3.8");
    await p.until("the download", () => !!window.t.got);
    await p.js(() => window.t.got());
    await sleep(300);
    assert.equal(await p.has("Job Desk 0.3.8 is ready"), false);
    await p.click("Update to 0.3.8");
    await p.click("Later");
    assert.equal(await p.js(() => localStorage.getItem("jd.updating")), "null");
    const q = await open(false, { start: "Settings", before: { updating: { to: "0.3.8", installing: true } } });
    await q.says("The update didn't finish");
    await q.close();
  },
  "update: a phone gets the APK": async () => {
    const p = await open(false, { start: "Jobs", phone: true, newest: { version: "0.3.8", notes: "- Something new" }, resumes: true });
    await p.says("Job Desk 0.3.8 is out");
    await p.click("Download");
    await p.until("the APK's link", () => window.t.link?.endsWith("/releases/download/v0.3.8/JobDesk_0.3.8_android.apk"));
  },
  "scan: a scheduled scan shows on the page and can be stopped": async () => {
    const p = await open(true);
    await p.says("3 of 10 done");
    assert.equal(await p.has("Search job sites"), true, "job sites can still be searched meanwhile");
    await p.click("Stop");
    await p.until("the scan to stop", () => !window.t.scans.length);
    await p.click("Scan my companies");
    await p.says("Scanning the companies you follow");
    assert.equal(await p.has("already running"), false);
  },
  "scan: an old result isn't lost when a scheduled scan starts, and Retry takes over": async () => {
    const p = await open(false);
    await p.click("Scan my companies");
    await p.until("the scan", () => window.t.scans.length === 1);
    await p.js(() => window.t.finish(window.t.scans[0], { filtered: 5, breakdown: { title: 0, location: 0, date: 5 } }));
    await p.says("No new jobs this time");
    await p.js(() => window.t.due());
    await p.until("the scheduled scan", () => window.t.scans[0]?.since === 7);
    assert.equal(await p.has("No new jobs this time"), true);
    await p.click("Retry all dates");
    await p.until("a scan of all dates", () => window.t.scans[0]?.since === 0);
    await p.says("3 of 10 done");
    assert.equal(await p.has("already running"), false);
  },
  "words: ones that weren't saved are still there on Edit search": async () => {
    const p = await open(false);
    await p.click("Change what to look for");
    await p.until("the saved words", () => document.querySelector("[role=dialog] textarea")?.value === "Saved Title");
    await p.type(0, "Only This Once");
    await p.js(() => document.querySelector("[role=dialog] input[type=checkbox]").click());
    await p.click("Search now");
    await p.click("Edit search");
    await p.until("the words box", () => !!document.querySelector("[role=dialog] textarea"));
    await sleep(150);
    assert.equal(await p.js(() => document.querySelector("[role=dialog] textarea").value), "Only This Once");
    assert.equal(await p.js(() => window.t.calls.some((c) => c.route === "portals")), false, "nothing was saved");
  },
  "companies: the directory keeps its place when new jobs arrive": async () => {
    const p = await open(false);
    await p.click("Follow companies");
    await p.click("Discover companies");
    await p.says("Board 1");
    await p.click("Next");
    await p.says("Board 31");
    const asked = () => p.js(() => window.t.calls.filter((c) => c.latex?.action === "find-directory").length);
    const before = await asked();
    await p.js(() => { const l = document.querySelector("[role=dialog] .co-list"); l.dataset.same = "yes"; l.scrollTop = 200; window.t.at = l.scrollTop; window.t.due(); });
    await p.until("the scheduled scan", () => window.t.scans.length === 1);
    await p.js(() => { window.t.inbox = [window.t.job(1), window.t.job(2)]; window.t.finish(window.t.scans[0], { added: 1 }); });
    await p.until("the new job", () => JSON.parse(localStorage.getItem("jd.data.asha")).inbox.length === 2);
    await sleep(500);
    assert.equal(await asked(), before, "the directory was read again");
    assert.deepEqual(await p.js(() => { const l = document.querySelector("[role=dialog] .co-list"); return [l?.dataset.same, l?.scrollTop === window.t.at && window.t.at > 0]; }), ["yes", true]);
  },
  "new: without an AI, Settings and Help say so and install it": async () => {
    const p = await open(false, { noAi: true, start: "Settings" });
    await p.says("None found. Choose one");
    await p.click("Choose and install");
    await p.says("1. Choose an AI assistant");
    await p.js(() => [...document.querySelectorAll(".ai-cards .choice")].find((e) => e.innerText.includes("Antigravity")).querySelector("input").click());
    await p.click("Install");
    assert.equal(await p.js(() => window.t.opened), "install-antigravity");
    assert.equal(await p.js(() => localStorage.getItem("jd.cli")), '"antigravity"');
    await p.js(() => { window.t.hasAi = true; });
    await p.click("Sign in");
    assert.equal(await p.js(() => window.t.opened), "login-antigravity");
    await p.click("Test it");
    await p.says("Antigravity answered. You're ready.");
  },
  "new: a screen that breaks doesn't empty the window": async () => {
    const p = await open(false, { badPage: true, start: "Follow-ups" });
    await p.says("This screen could not be shown");
    await p.click("Go to Home");
    await p.says("Check a new job");
  },
  "account: Settings says who is signed in to the AI": async () => {
    const p = await open(false);
    await p.click("Settings");
    await p.says("asha@example.com");
    await p.says("Max plan");
    await p.js(() => { window.t.account = { signedIn: false }; });
    await p.click("Home");
    await p.click("Settings");
    await p.says("Not signed in");
    await p.click("Sign in");
    await p.until("the sign-in window", () => window.t.opened === "login-claude");
    await p.js(() => { window.t.account = { signedIn: true, email: "new@example.com" }; window.dispatchEvent(new Event("focus")); });
    await p.says("new@example.com");
    const pick = (id) => p.js((v) => { const s = [...document.querySelectorAll("select")].find((e) => [...e.options].some((o) => o.value === "codex")); s.value = v; s.dispatchEvent(new Event("change", { bubbles: true })); }, id);
    await p.js(() => { window.t.account = { signedIn: true, email: "other@example.com" }; });
    await pick("codex");
    await p.says("other@example.com");
    await pick("kimi");
    await p.says("Kimi doesn't say which account it uses.");
    assert.equal(await p.has("other@example.com"), false, "the last assistant's account is gone");
  },
  "resume: making one asks for the template, and the run gets it with the name": async () => {
    const p = await open(false, { resumes: true });
    await p.job("Hooli");
    await p.click("Make tailored resume");
    await p.says("Make a resume for Hooli");
    await p.says("Make resume with Simple");
    const tiles = await p.js(() => [...document.querySelectorAll(".tpl-card")].map((e) => [e.querySelector("b").textContent, ...[...e.querySelectorAll(".tpl-type")].map((x) => x.textContent), ...(e.querySelector("input").checked ? ["chosen"] : [])]));
    assert.deepEqual(tiles[0], ["Simple", "LaTeX", "Default", "chosen"]);
    assert.deepEqual(tiles[3], ["Modern", "Web page"]);
    assert.equal(tiles.length, 6);
    assert.deepEqual(await p.ran(), [], "nothing runs before the answer");
    await p.choose("Modern");
    await p.js(() => [...document.querySelectorAll("[role=dialog] label")].find((e) => e.textContent.includes("Make this my default")).click());
    await p.click("Make resume with Modern");
    await p.until("the run", () => window.t.runs.length === 1);
    const [run] = await p.ran();
    assert.equal(run.kind, "pdf");
    assert.equal(run.template, "web-modern");
    assert.equal(run.name, "Asha_Rao_Hooli_Product_Engineer_Resume");
    assert.deepEqual((await p.calls("resume-default")).map((c) => c.template), ["web-modern"]);
    await p.js(() => window.t.endRun());
    await p.says("Modern · Web page");
    await sleep(300);
    assert.deepEqual(await p.calls("tailored"), [], "it is made once, with no second step");
    assert.equal(await p.has("Open LaTeX code"), false, "a web page resume has no code to open");
  },
  "resume: the template can be chosen with the keyboard": async () => {
    const p = await open(false, { resumes: true });
    await p.job("Hooli");
    await p.click("Make tailored resume");
    await p.until("the default to have the keyboard", () => document.activeElement?.value === "one-page");
    await p.key("ArrowRight", 39);
    await p.says("Make resume with Classic");
    await p.key("Enter", 13);
    await p.until("the run", () => window.t.runs[0]?.body.template === "classic");
  },
  "resume: filtering out a selection prevents using it by mistake": async () => {
    const p = await open(false, { resumes: true });
    await p.js(() => {
      for (let n = 1; n <= 4; n++) window.t.items.push({ ...window.t.items[0], name: `Extra_${n}`, same: `extra-${n}`, reports: [] });
    });
    await p.job("Hooli");
    await p.click("Make tailored resume");
    await p.click("Use one I have");
    await p.choose("Acme · Backend Engineer");
    const search = (q) => p.js((value) => {
      const field = document.querySelector(".tpl-find");
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set.call(field, value);
      field.dispatchEvent(new Event("input", { bubbles: true }));
    }, q);
    await search("Platform Engineer");
    await p.until("one matching shared resume", () => document.querySelectorAll(".tpl-mine .choice").length === 1 && !!document.querySelector(".tpl-mine input:checked"));
    await search("none here");
    await p.says("No resume matches");
    assert.equal(await p.js(() => document.querySelector("[role=dialog] button[type=submit]").disabled), true);
  },
  "resume: one that is there can be used for another job, with no run": async () => {
    const p = await open(false, { resumes: true });
    await p.job("Hooli");
    await p.click("Make tailored resume");
    await p.click("Use one I have");
    await p.says("Applied to Acme and Globex · used 2 times");
    await p.says("Main resume");
    await p.choose("Acme · Backend Engineer");
    await p.click("Use this resume");
    await p.says("also used for Acme and Globex");
    assert.deepEqual(await p.calls("resume-use"), [{ action: "resume-use", report: "4", resume: "Asha_Rao_Acme_Backend_Engineer_Resume" }]);
    assert.deepEqual(await p.ran(), []);
    // Its code belongs to the other jobs too: ask first, and copy it for this one.
    await p.click("Open LaTeX code");
    await p.says("Acme and Globex use this resume too");
    await p.click("Make a copy for Hooli");
    await p.until("the copy in the editor", () => window.t.calls.some((c) => c.latex?.action === "read" && c.latex.name === "Asha_Rao_Hooli_Product_Engineer_Resume"));
    assert.deepEqual(await p.calls("resume-copy"), [{ action: "resume-copy", report: "4", from: "Asha_Rao_Acme_Backend_Engineer_Resume", name: "Asha_Rao_Hooli_Product_Engineer_Resume" }]);
  },
  "resume: a new template lays the same words out, with no run": async () => {
    const p = await open(false, { resumes: true });
    await p.job("Initech");
    await p.click("Tailored resume");
    await p.says("Modern · Web page");
    await p.click("Change template");
    await p.says("No AI is used");
    await p.choose("Classic");
    await p.click("Change to Classic");
    await p.says("Classic · LaTeX");
    assert.deepEqual(await p.calls("tailored"), [{ action: "tailored", report: "003", name: "Asha_Rao_Initech_Data_Engineer_Resume", template: "classic" }]);
    assert.deepEqual(await p.ran(), []);
  },
  "resume: one that was sent stays as it was when the job gets another look": async () => {
    const p = await open(false, { resumes: true });
    await p.job("Acme");
    await p.click("Tailored resume");
    await p.click("Change template");
    await p.choose("Classic");
    await p.click("Change to Classic");
    await p.says("You applied with an earlier resume for this job, Asha_Rao_Acme_Backend_Engineer_Resume.pdf.");
    assert.equal((await p.calls("tailored"))[0].name, "Asha_Rao_Acme_Backend_Engineer_Resume_2");
    await p.click("Resume shelf");
    await p.says("Applied to Acme and Globex · used 2 times");
    await p.says("Made for Acme · not sent yet");
  },
  "resume: a run that failed after the words were written can be laid out without the AI": async () => {
    const p = await open(false, { resumes: true });
    await p.job("Hooli");
    await p.click("Make tailored resume");
    await p.click("Make resume with Simple");
    await p.until("the run", () => window.t.runs.length === 1);
    await p.js(() => window.t.endRun({ error: "The PDF ran over its pages.", kept: true }));
    await p.click("Tailored resume");
    await p.says("The words are written");
    await p.click("Lay it out without AI");
    await p.says("Simple · LaTeX");
    assert.equal((await p.calls("tailored"))[0].template, "one-page");
    assert.equal((await p.ran()).length, 1, "the AI was not asked twice");
  },
  "resume: Cancel stops it while the default is being saved": async () => {
    const p = await open(false, { resumes: true, hold: ["resume-default"] });
    await p.job("Hooli");
    await p.click("Make tailored resume");
    await p.choose("Modern");
    await p.js(() => [...document.querySelectorAll("[role=dialog] label")].find((e) => e.textContent.includes("Make this my default")).click());
    await p.click("Make resume with Modern");
    await p.until("the default being saved", () => window.t.held.length === 1);
    await p.click("Cancel");
    await p.until("the dialog to close", () => !document.querySelector(".tpl"));
    await p.js(() => window.t.release());
    await sleep(400);
    assert.deepEqual(await p.ran(), []);
  },
  "resume: work on one job leaves the page of another alone": async () => {
    const p = await open(false, { resumes: true, hold: ["tailored"] });
    await p.job("Acme");
    await p.click("Tailored resume");
    await p.click("Change template");
    await p.choose("Classic");
    await p.click("Change to Classic");
    await p.until("the layout", () => window.t.held.length === 1);
    await p.click("Globex");
    await p.says("Platform Engineer");
    await p.says("A good match for the role");
    await p.js(() => window.t.release());
    await p.says("_Resume_2.pdf is ready");
    await sleep(300);
    assert.equal(await p.has("A good match for the role"), true, "Globex still shows its report");
  },
  "resume: a finished note goes back to the person it is about": async () => {
    const p = await open(false, { resumes: true, hold: ["tailored"], two: true });
    await p.job("Initech");
    await p.click("Tailored resume");
    await p.click("Change template");
    await p.choose("Classic");
    await p.click("Change to Classic");
    await p.until("the layout", () => window.t.held.length === 1);
    await p.js(() => [...document.querySelectorAll(".pi")].find((e) => e.textContent.includes("Ben")).click());
    await p.until("Ben", () => document.querySelector(".person .nm").textContent === "Ben Example");
    await p.js(() => window.t.release());
    await p.says("Asha_Rao_Initech_Data_Engineer_Resume.pdf is ready");
    await p.click("Edit");
    await p.until("Asha's resume in the editor", () => document.querySelector(".person .nm").textContent === "Asha Rao" && document.querySelector(".ed-bar :is(b, .ed-name)")?.textContent === "Data Engineer · Initech");
  },
  "resume: a job without one says how to send the main one": async () => {
    const p = await open(false, { resumes: true });
    await p.job("Hooli");
    await p.click("Tailored resume");
    await p.says("To send your main resume instead, press the button and choose Use one I have.");
    const q = await open(false, { resumes: true, without: ["Asha Rao"] });
    await q.job("Hooli");
    await q.click("Tailored resume");
    await q.says("No tailored resume yet");
    assert.equal(await q.has("main resume"), false, "there is none to send");
  },
  "resume: a failed run says what the AI said, cut between two words": async () => {
    const p = await open(false, { resumes: true });
    await p.job("Hooli");
    await p.click("Make tailored resume");
    await p.click("Make resume with Simple");
    await p.until("the run", () => window.t.runs.length === 1);
    await p.js((long) => window.t.endRun({ error: `The AI did not return the resume. It said: ${long}` }), "You have reached your limit for today and can go on tomorrow ".repeat(8));
    await p.says("It said: You have reached your limit");
    const [text, fits] = await p.js(() => { const e = document.querySelector(".note.error .nd"); return [e.textContent, e.scrollWidth <= e.clientWidth]; });
    assert.match(text, / (limit|today|tomorrow|reached|have|You|your|for|and|can|go|on)…$/);
    assert.ok(text.length <= 241 && fits, text);
  },
  "resume: an old web page draft can be made again": async () => {
    const p = await open(false, { resumes: true });
    await p.job("Umbrella");
    await p.click("Tailored resume");
    await p.says("early draft, made as a web page");
    await p.click("Make it again");
    await p.click("Make resume with Simple");
    await p.until("the run", () => window.t.runs[0]?.body.name === "Asha_Rao_Umbrella_Data_Analyst_Resume");
    await p.js(() => window.t.endRun());
    await p.click("Resume shelf");
    await p.says("Made for Umbrella · not sent yet");
    assert.equal((await p.card("Umbrella")).length, 1, "the draft it replaced has no card");
  },
  "resume: without LaTeX only the web page templates work, and it can be installed": async () => {
    const p = await open(false, { resumes: true, latex: false });
    await p.job("Hooli");
    await p.click("Make tailored resume");
    await p.says("Simple needs");
    const off = () => p.js(() => document.querySelector("[role=dialog] button[type=submit]").disabled);
    assert.equal(await off(), true);
    await p.click("Install ");
    await p.until("the install window", () => window.t.opened === "install-latex");
    await p.choose("Compact");
    assert.equal(await off(), false);
    assert.equal(await p.has("Simple needs"), false);
    await p.choose("Simple");
    assert.equal(await off(), true);
    await p.js(() => { window.t.templates = { ...window.t.templates, latex: true }; window.dispatchEvent(new Event("focus")); });
    await p.click("Make resume with Simple");
    await p.until("the run", () => window.t.runs.length === 1);
  },
  "shelf: one card for a resume, with the companies it went to": async () => {
    const p = await open(false, { resumes: true, start: "Resume shelf" });
    await p.says("Applied to Acme and Globex · used 2 times");
    const cards = await p.js(() => [...document.querySelectorAll(".shelf .doc:not(.new)")].map((e) => e.innerText.replace(/\s+/g, " ")));
    assert.equal(cards.length, 4, cards.join("\n"));
    assert.match(cards[0], /^Main resume Asha Rao\.pdf Simple · LaTeX Applied to Stark · used once/);
    assert.match(cards[1], /Simple · LaTeX Applied to Acme and Globex · used 2 times/);
    assert.match(cards[2], /Modern · Web page Made for Initech · not sent yet/);
    await p.says("Sent with a resume that has since been deleted: Wayne.");
    await p.click("Globex");
    await p.says("Platform Engineer");
  },
  "shelf: resumes that say the same share a card, and a changed one has its own": async () => {
    const p = await open(false, { resumes: true });
    await p.js(() => { window.t.items.find((i) => i.name.includes("Initech")).same = "Asha_Rao_Acme_Backend_Engineer_Resume"; });
    await p.click("Resume shelf");
    await p.says("Also for Initech · not sent yet");
    assert.equal(await p.js(() => document.querySelectorAll(".shelf .doc:not(.new)").length), 3);
    await p.js(() => { window.t.items.find((i) => i.name.includes("Initech")).same = "changed"; });
    await p.click("Home");
    await p.click("Resume shelf");
    await p.says("Made for Initech · not sent yet");
    assert.equal(await p.js(() => document.querySelectorAll(".shelf .doc:not(.new)").length), 4);
  },
  "shelf: jobs with one file name, and ones sent with an unknown resume, are kept apart": async () => {
    const CPP = "Asha_Rao_Umbra_C_Developer_Resume";
    const p = await open(false, { resumes: true, start: "Resume shelf", jobs: [["8", "Umbra", "C++ Developer", "Evaluated"], ["9", "Umbra", "C# Developer", "Applied"]],
      files: [[CPP, "LaTeX", { mtime: 6, reports: ["8"] }]], uses: { 4: { sent: { resume: "", at: 1 } }, 5: { sent: { resume: "Asha_Rao_Umbrella_Data_Analyst_Resume (deleted)", at: 0 } } } });
    await p.says("Made for Umbra · not sent yet");
    assert.match((await p.card("Main resume"))[0], /Applied to Stark and Umbra · used 2 times/);
    await p.says("Sent with a resume that has since been deleted: Umbrella and Wayne.");
    assert.deepEqual(await p.card("Hooli"), [], "nobody knows what Hooli got");
    await p.click("Umbra");
    await p.says("C# Developer");
    await p.click("Tailored resume");
    await p.says("You applied with your main resume.");
  },
  "shelf: when the resumes can't be read it says so, and doesn't call them deleted": async () => {
    const p = await open(false, { resumes: true, start: "Resume shelf", broken: ["resumes"] });
    await p.says("The list could not be read.");
    await sleep(200);
    for (const wrong of ["Not made yet", "since been deleted", "0 main resume"]) assert.equal(await p.has(wrong), false, wrong);
    await p.js(() => { window.t.broken = []; });
    await p.click("Try again");
    await p.says("Applied to Acme and Globex · used 2 times");
  },
  "shelf: the main resume is made once, and shows when it is ready": async () => {
    const p = await open(false, { resumes: true, start: "Resume shelf", without: ["Asha Rao"], hold: ["write"] });
    const make = async () => {
      await p.until("the card to make it", () => { const e = document.querySelector(".doc.new"); e?.click(); return !!e; });
      await p.click("Make resume with Simple");
    };
    await make();
    await p.until("the AI at work", () => window.t.held.length === 1);
    await make();
    await p.says("This resume is being made already");
    assert.equal((await p.calls("write")).length, 1, "the AI is asked once");
    await p.click("Home");
    await p.click("Resume shelf");
    await p.says("Not made yet");
    await p.js(() => window.t.release());
    await p.until("the main card", () => [...document.querySelectorAll(".shelf .doc:not(.new)")].some((e) => /^Main resume/.test(e.innerText.trim()) && e.innerText.includes("Simple · LaTeX")));
  },
  "shelf: work from a job page, and Undo from an earlier visit, show right away": async () => {
    const p = await open(false, { resumes: true });
    await p.job("Hooli");
    await p.click("Make tailored resume");
    await p.click("Make resume with Simple");
    await p.until("the run", () => window.t.runs.length === 1);
    await p.click("Resume shelf");
    await p.says("Applied to Acme and Globex · used 2 times");
    await p.js(() => window.t.endRun());
    await p.says("Made for Hooli · not sent yet");
    await p.onCard("Applied to Acme", "Move to archive");
    await p.says("Moved to the archive");
    await p.click("Home");
    await p.click("Resume shelf");
    await p.until("the archive", () => !!document.querySelector(".shelf-away"));
    await p.click("Undo");
    await p.until("the archive to go", () => !document.querySelector(".shelf-away"));
  },
  "shelf: a long list of companies opens": async () => {
    const p = await open(false, { resumes: true, start: "Resume shelf", alsoSent: ["3", "4", "5"] });
    await p.says("Applied to Acme, Globex, Initech +2 more · used 5 times");
    await p.click("+2 more");
    await p.says("Applied to Acme, Globex, Initech, Hooli and Umbrella · used 5 times");
  },
  "shelf: the main resume can change its template": async () => {
    const p = await open(false, { resumes: true, start: "Resume shelf" });
    await p.click("Change template");
    await p.choose("Compact");
    await p.click("Change to Compact");
    await p.says("Compact · Web page");
    const [w] = await p.calls("write");
    assert.deepEqual([w.source.kind, w.name, w.template], ["cv", "Asha Rao", "web-compact"]);
  },
  "shelf: deleting says who has it and remembers them": async () => {
    const p = await open(false, { resumes: true, start: "Resume shelf" });
    await p.until("the card", () => { const b = document.querySelector('[aria-label="Delete Asha_Rao_Acme_Backend_Engineer_Resume.pdf"]'); b?.click(); return !!b; });
    await p.says("You sent it to Acme and Globex.");
    await p.js(() => document.querySelector("[role=dialog] .del-go").click());
    await p.says("Sent with a resume that has since been deleted: Acme, Globex and Wayne.");
    const [t] = await p.calls("trash");
    assert.deepEqual(t.sent, { resume: "Asha_Rao_Acme_Backend_Engineer_Resume", reports: ["1", "2"] });
    assert.deepEqual(t.paths.map((f) => f.split("/").pop()), ["Asha_Rao_Acme_Backend_Engineer_Resume.pdf", "Asha_Rao_Acme_Backend_Engineer_Resume.tex"]);
    assert.match((await p.card("Main resume"))[0], /Applied to Stark · used once/, "they are not put down to the main one");
  },
  "archive: an archived web draft stays separate from its replacement": async () => {
    const p = await open(false, { resumes: true });
    await p.js(() => { window.t.items.find((i) => i.name.includes("umbrella")).archived = true; });
    await p.job("Umbrella");
    await p.click("Tailored resume");
    await p.click("Make it again");
    await p.click("Make resume with Simple");
    await p.until("the run", () => window.t.runs.length === 1);
    await p.js(() => window.t.endRun());
    await p.click("Resume shelf");
    await p.says("Made for Umbrella · not sent yet");
    await p.until("the saved draft in the archive", () => document.querySelector(".shelf-away")?.innerText.includes("cv-asha-rao-umbrella"));
  },
  "archive: a resume that was sent can be put away and taken back": async () => {
    const p = await open(false, { resumes: true, start: "Resume shelf" });
    const ACME = "Asha_Rao_Acme_Backend_Engineer_Resume";
    const away = () => p.js(() => { const s = document.querySelector(".shelf-away"); return s && [s.querySelector("h2").innerText.replace(/\s+/g, " "), ...[...s.querySelectorAll(".doc")].map((e) => e.innerText.replace(/\s+/g, " "))]; });
    await p.says("Applied to Acme and Globex · used 2 times");
    assert.equal(await away(), null, "an empty archive is not shown");
    assert.doesNotMatch((await p.card("Main resume"))[0], /Move to archive/, "the main one stays on the shelf");
    await p.onCard("Applied to Acme", "Move to archive");
    await p.says("Moved to the archive");
    const [heading, ...cards] = await away();
    assert.equal(heading, "Archive 1");
    assert.equal(cards.length, 1);
    assert.match(cards[0], /Applied to Acme and Globex · used 2 times/);
    assert.equal(await p.js(() => document.querySelectorAll(".shelf .doc:not(.new)").length), 4, "it left the others");
    assert.deepEqual(await p.calls("resume-archive"), [{ action: "resume-archive", resumes: [ACME], archived: true }]);
    // The job goes on using it, and no other job is offered it.
    await p.job("Acme");
    await p.click("Tailored resume");
    await p.says("in the archive · also used for Globex");
    await p.job("Hooli");
    await p.click("Make tailored resume");
    await p.click("Use one I have");
    await p.says("Initech · Data Engineer");
    assert.equal(await p.js(() => document.querySelector("[role=dialog]:has(.tpl-mine)").innerText.includes("Acme · Backend Engineer")), false);
    await p.click("Cancel");
    await p.click("Resume shelf");
    await p.onCard("Applied to Acme", "Move back");
    await p.until("the archive to go", () => !document.querySelector(".shelf-away"));
    await p.says("Back on the shelf");
    assert.deepEqual((await p.calls("resume-archive"))[1], { action: "resume-archive", resumes: [ACME], archived: false });
  },
  "archive: files that say the same go together, and a new one gets its own name": async () => {
    const p = await open(false, { resumes: true });
    const ACME = "Asha_Rao_Acme_Backend_Engineer_Resume", INITECH = "Asha_Rao_Initech_Data_Engineer_Resume";
    await p.js((same) => { window.t.items.find((i) => i.name.includes("Initech")).same = same; }, ACME);
    await p.click("Resume shelf");
    await p.onCard("Also for Initech", "Move to archive");
    await p.says("Moved to the archive");
    assert.deepEqual((await p.calls("resume-archive"))[0].resumes.sort(), [ACME, INITECH]);
    // With one of the two back on the shelf, the card is back too.
    await p.js(() => { window.t.items.find((i) => i.name.includes("Acme")).archived = false; });
    await p.click("Home");
    await p.click("Resume shelf");
    await p.says("Also for Initech");
    assert.equal(await p.js(() => !!document.querySelector(".shelf-away")), false);
    await p.job("Initech");
    await p.click("Tailored resume");
    await p.click("Change template");
    await p.choose("Classic");
    await p.click("Change to Classic");
    await p.says("Classic · LaTeX");
    assert.equal((await p.calls("tailored"))[0].name, `${INITECH}_2`);
  },
  "settings: the default template can be changed": async () => {
    const p = await open(false, { resumes: true, start: "Settings" });
    await p.says("Simple (LaTeX)");
    assert.equal(await p.has("Make the PDF automatically"), false);
    await p.until("the row's button", () => { const b = [...document.querySelectorAll(".setting")].find((e) => e.innerText.includes("Resume template"))?.querySelector("button"); b?.click(); return !!b; });
    await p.choose("Executive");
    await p.click("Use Executive");
    await p.says("Executive (Web page)");
  },
  "editor: a job opens the resume it uses, and Rebuild keeps its template": async () => {
    const p = await open(false, { resumes: true });
    await p.js(() => { window.t.items.find((i) => i.name.includes("Acme")).template = "classic"; window.t.uses[2] = {}; window.t.apps[1].status = "Evaluated"; window.t.items.find((i) => i.name.includes("Acme")).reports = ["1"]; });
    await p.job("Acme");
    await p.click("Open LaTeX code");
    await p.until("its code", () => document.querySelector(".cm-content")?.textContent.includes("Asha"));
    await p.click("Rebuild");
    await p.until("the rebuild", () => window.t.calls.some((c) => c.latex?.action === "tailored"));
    assert.deepEqual(await p.calls("tailored"), [{ action: "tailored", report: "001", name: "Asha_Rao_Acme_Backend_Engineer_Resume", template: "classic" }]);
  },
  "editor: the buttons work, and a new PDF is revealed": async () => {
    const p = await open(false, { resumes: true, start: "Resume shelf" });
    await p.click("LaTeX code");
    await p.until("the PDF", () => !!document.querySelector(".pdfv-page canvas"));
    await p.js(() => { window.t.moved = 0; new MutationObserver((l) => { for (const m of l) for (const n of m.addedNodes) if (/pdfv-(glass|old)/.test(n.className ?? "")) window.t.moved++; }).observe(document.querySelector(".pdfv-scroll"), { childList: true, subtree: true }); });
    await p.js(() => document.querySelector('.tx-bar [aria-label="Bold"]').click());
    await p.until("bold", () => document.querySelector(".cm-content").textContent.includes("\\textbf{}"));
    await p.click("Compile");
    await p.until("the reveal", () => window.t.moved > 0);
    await p.until("the old pages gone", () => !document.querySelector(".pdfv-old, .pdfv-glass"));
  },
  "editor: a new PDF is revealed also when the pane changes size as it arrives": async () => {
    const p = await open(false, { resumes: true, start: "Resume shelf" });
    await p.click("LaTeX code");
    await p.until("the PDF", () => !!document.querySelector(".pdfv-page canvas"));
    await sleep(500);
    // The two meet within a few milliseconds, so it is tried at many moments.
    const missed = await p.js(async () => {
      const wait = (t) => new Promise((r) => setTimeout(r, t)), box = document.querySelector(".pdfv"), out = [];
      let seen = 0, delay = 0, narrow = false;
      new MutationObserver((l) => { for (const m of l) for (const n of m.addedNodes) if (/pdfv-(glass|old)/.test(n.className ?? "")) seen++; }).observe(document.querySelector(".pdfv-scroll"), { childList: true, subtree: true });
      const real = window.fetch;
      window.fetch = async (...x) => { const r = await real(...x); if (String(x[0]).includes("pretend.pdf")) { box.style.width = (narrow = !narrow) ? "82%" : "100%"; await wait(delay); } return r; };
      const compile = () => [...document.querySelectorAll("button")].find((b) => b.textContent.trim().startsWith("Compile") && !b.disabled);
      for (delay of [30, 40, 45, 50, 55, 65, 80, 95, 110, 125]) {
        const before = seen;
        for (let i = 0; i < 100 && !compile(); i++) await wait(30);
        compile().click();
        for (let i = 0; i < 60 && seen === before; i++) await wait(40);
        if (seen === before) out.push(delay);
        for (let i = 0; i < 60 && document.querySelector(".pdfv-old, .pdfv-glass"); i++) await wait(40);
      }
      return out;
    });
    assert.deepEqual(missed, [], "no reveal at these moments (ms)");
  },
  "editor: an old version can be compared and named, and another compiler picked": async () => {
    const p = await open(false, { resumes: true, start: "Resume shelf" });
    await p.click("LaTeX code");
    await p.until("its code", () => document.querySelector(".cm-content")?.textContent.includes("Asha"));
    await p.js(() => document.querySelector('[aria-label="History"]').click());
    await p.until("a version", () => { const b = document.querySelector(".ed-hist-list button"); b?.click(); return !!b; });
    await p.click("Compare");
    await p.until("both sides", () => document.querySelectorAll(".ed-compare .cm-editor").length === 2 && !!document.querySelector(".ed-compare .cm-changedLine"));
    await p.click("Close");
    await p.js(() => { const e = document.querySelector(".tx-compiler"); Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, "value").set.call(e, "xelatex"); e.dispatchEvent(new Event("change", { bubbles: true })); });
    await p.until("the line at the top", () => document.querySelector(".cm-line").textContent === "% !TEX program = xelatex");
  },
  "own: a resume can be started, named and renamed": async () => {
    const p = await open(false, { resumes: true, start: "Resume shelf" });
    await p.click("New resume");
    await p.click("Create and open");
    await p.says("Give it a name.");
    const type = (v) => p.js((v) => { const e = document.querySelector("[role=dialog] input.input"); Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set.call(e, v); e.dispatchEvent(new Event("input", { bubbles: true })); }, v);
    await type("asha rao");
    await p.click("Create and open");
    await p.says("A resume with that name is there already.");
    await type("Research resume");
    await p.click("Create and open");
    await p.until("its code", () => document.querySelector(".cm-content")?.textContent.includes("Asha"));
    const [n] = await p.calls("resume-new");
    assert.deepEqual([n.name, n.start], ["Research resume", "one-page"]);
    await p.click("Research resume");
    await type("Lab resume");
    await p.js(() => [...document.querySelectorAll("[role=dialog] button")].find((b) => b.textContent === "Rename").click());
    await p.until("the new name", () => document.querySelector(".ed-name")?.innerText.trim() === "Lab resume");
    await p.click("Shelf");
    await p.says("Your own, not used for a job yet");
    await p.says("1 of your own");
    // Duplicate starts with a copy of that one.
    await p.js(() => [...document.querySelectorAll(".shelf .doc:not(.new)")].find((e) => e.innerText.includes("Lab resume")).querySelectorAll("button").forEach((b) => b.textContent === "Duplicate" && b.click()));
    await p.until("the copy's name", () => document.querySelector("#nr-name")?.value === "Lab resume copy");
  },
  "own: the label on a card can be changed, and changed back": async () => {
    const p = await open(false, { resumes: true, start: "Resume shelf", files: [["Lab resume", "LaTeX", { mtime: 6, own: true, template: null, same: "own:Lab" }]] });
    const tab = (words) => p.js((w) => [...document.querySelectorAll(".shelf .doc:not(.new)")].find((e) => e.innerText.includes(w)).querySelector(".tabl").textContent, words);
    const type = (v) => p.js((v) => { const e = document.querySelector("[role=dialog] input.input"); Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set.call(e, v); e.dispatchEvent(new Event("input", { bubbles: true })); }, v);
    await p.says("Lab resume.pdf");
    assert.equal(await tab("Lab resume"), "My own");
    await p.onCard("Lab resume", "Label");
    await p.until("the word it has now", () => document.querySelector("[role=dialog] input.input")?.value === "My own");
    await type("Research");
    await p.click("Save");
    await p.until("the new label", () => [...document.querySelectorAll(".tabl")].some((e) => e.textContent === "Research"));
    // A click on the label itself opens it too, and doesn't open the PDF under it.
    await p.js(() => [...document.querySelectorAll("button.tabl")].find((e) => e.textContent === "Research").click());
    await p.click('Back to "My own"');
    await p.until("the shelf's own word", () => !document.querySelector(".scrim.on") && ![...document.querySelectorAll(".tabl")].some((e) => e.textContent === "Research"));
    assert.equal(await tab("Lab resume"), "My own");
    assert.deepEqual(await p.calls("resume-label"), [{ action: "resume-label", resumes: ["Lab resume"], label: "Research" }, { action: "resume-label", resumes: ["Lab resume"], label: "" }]);
    // Saving the word that is there already asks nothing of the engine, and the main one has no button.
    await p.onCard("Lab resume", "Label");
    await p.click("Save");
    await p.until("the dialog to close", () => !document.querySelector(".scrim.on"));
    assert.equal((await p.calls("resume-label")).length, 2);
    assert.equal(await p.js(() => [...document.querySelectorAll(".tabl")].find((e) => e.textContent === "Main resume").tagName), "SPAN");
  },
  "profile: a new person's resume can be saved, and changed again": async () => {
    const p = await open(false, { start: null, noCv: true });
    await p.says("Add your resume first");
    await p.click("Later");
    await p.click("My profile");
    await p.until("no dialog", () => !document.querySelector(".scrim.on"));
    const type = (v) => p.js((v) => { const e = document.querySelector("textarea.input"); Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value").set.call(e, v); e.dispatchEvent(new Event("input", { bubbles: true })); }, v);
    const save = () => p.js(() => [...document.querySelectorAll(".btn.primary")].find((b) => b.textContent === "Save").click());
    const text = "# Asha Rao\n\n## Education\n- B.Tech in Computer Science, Example Institute of Technology (2022 - 2026)\n\n## Projects\n- **Route planner** -- Python. Finds bus routes with fewer changes.\n";
    await p.says("Your resume is empty.");
    for (const now of [text, `${text}- **Seed library** -- A catalogue of local seeds, with search.\n`]) {
      await p.click("Edit");
      await type(now);
      await save();
      await p.until("the saved resume", (s) => window.t.cv === s && !document.querySelector("textarea.input"), now);
    }
    // Changed in another program since it was opened: nothing is lost, and it says what to do.
    await p.js(() => { window.t.cv += "- Changed outside.\n"; });
    await p.click("Edit");
    await type(`${text}Mine`);
    await save();
    await p.says("changed somewhere else since you opened it");
    assert.match(await p.js(() => window.t.cv), /Changed outside/);
    assert.match(await p.js(() => document.querySelector("textarea.input").value), /Mine$/);
  },
  "setup: someone new gives their LaTeX resume first, then picks jobs from the list and adds one": async () => {
    const p = await open(false, { fresh: true, start: null });
    const fill = (label, v) => p.js((l, v) => { const e = [...document.querySelectorAll(".fld")].find((f) => f.querySelector(".fld-label")?.textContent.startsWith(l)).querySelector("input, textarea"); Object.getOwnPropertyDescriptor(Object.getPrototypeOf(e), "value").set.call(e, v); e.dispatchEvent(new Event("input", { bubbles: true })); }, label, v);
    const find = (v) => p.js((v) => { const e = document.querySelector(".roles-add input"); Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set.call(e, v); e.dispatchEvent(new Event("input", { bubbles: true })); }, v);
    await p.until("the folder", () => document.body.innerText.includes("/home/asha/JobDesk"));
    await p.click("Continue");
    await p.says("First, your resume");
    await p.click("Continue");
    await p.says("Choose a file, or paste your resume.");
    await p.js(() => { window.t.pick = "/home/asha/resume.tex"; });
    await p.click("Choose your resume");
    await p.says("Taken from your resume");
    await p.until("the name from the resume", () => [...document.querySelectorAll("input")].some((i) => i.value === "Asha Rao"));
    await fill("Email", "asha@example.com"); await fill("Country", "India");
    await p.click("Continue");
    await p.says("What jobs are you looking for?");
    await p.click("Create my profile");
    await p.says("Pick at least one job, or write your own.");
    await p.click("Data Analyst");
    await find("swe");
    await p.until("only what fits", () => document.querySelectorAll(".role").length === 1 && document.querySelector(".role").textContent === "Software Engineer");
    await find("Beekeeper");
    await p.says("Not in the list.");
    await p.click("Add");
    await p.js(() => [...document.querySelectorAll(".pf-checks label")].find((l) => l.textContent === "Internships").querySelector("input").click());
    // Back and forth keeps what was written.
    await p.js(() => [...document.querySelectorAll("button")].find((x) => x.textContent === "Back").click());
    await p.until("the name", () => [...document.querySelectorAll("input")].some((i) => i.value === "Asha Rao"));
    await p.click("Continue");
    await p.until("the two jobs", () => [...document.querySelectorAll(".roles-on li")].map((l) => l.textContent).join() === "Data Analyst,Beekeeper");
    await p.click("Create my profile");
    await p.says("Choose the AI that does the work");
    const m = await p.js(() => window.t.made);
    assert.deepEqual([m.name, m.roles, m.titleWords, m.jobTypes], ["Asha Rao", ["Data Analyst", "Beekeeper"], ["Data Analyst", "Data Analytics", "Beekeeper", "Beekeeper + Intern", "Data + Intern"], ["internship"]]);
    await p.until("the main resume from the same file", () => window.t.calls.some((c) => c.latex?.action === "resume-main-file"));
    assert.match(m.cv, /^Asha Rao\n\n## Projects/, "the words of the file, not its LaTeX");
  },
  "first: someone without a resume is asked for one, again before a check, and it is saved": async () => {
    const p = await open(false, { start: null, noCv: true });
    await p.says("Without one, scores can't be right.");
    await p.click("Later");
    await p.until("no dialog", () => !document.querySelector(".scrim.on"));
    await p.click("Find jobs");
    await p.click("Check fit");
    await p.says("Add your resume first");
    assert.deepEqual(await p.ran(), [], "nothing is scored without a resume");
    await p.click("Save my resume");
    await p.says("Choose a file, or paste your resume.");
    await p.js(() => { window.t.pick = "/home/asha/resume.tex"; });
    await p.click("Choose a file");
    await p.says("resume.tex");
    await p.click("Save my resume");
    await p.says("Your resume is saved");
    assert.match(await p.js(() => window.t.cv), /^Asha Rao\n\n## Projects/);
    assert.equal((await p.calls("resume-main-file")).length, 1, "with no main resume yet, this is it");
    await p.click("Check fit");
    await p.until("the check", () => window.t.runs.length === 1);
  },
  "notes: they leave by themselves, on Esc and with the X, and the bell keeps them": async () => {
    const p = await open(false, { start: "Find jobs" });
    const onScreen = () => p.js(() => [...document.querySelectorAll(".notes .note")].map((n) => n.querySelector(".nt").textContent));
    await p.click("Check fit");
    await p.says("Checking Firm 1");
    await p.key("Escape", 27);
    await p.until("no notes", () => !document.querySelector(".notes .note"));
    assert.equal(await p.js(() => !!document.querySelector(".bell.busy")), true, "the bell shows that work goes on");
    await p.js(() => document.querySelector(".bell").click());
    await p.says("RUNNING NOW");
    assert.match(await p.js(() => document.querySelector(".drawer").innerText), /Checking Firm 1/);
    await p.key("Escape", 27);
    await p.until("the list to close", () => !document.querySelector(".drawer.on"));
    await p.js(() => { window.t.apps = []; const m = window.t.runs[0]; m.body.name = "x"; window.t.endRun({ error: "The page could not be read." }); });
    await p.says("Could not check Firm 1");
    assert.equal(await p.js(() => !!document.querySelector(".bell.busy")), false);
    assert.equal(await p.js(() => getComputedStyle(document.querySelector(".note .x")).opacity), "1", "the X can be seen");
    await p.js(() => document.querySelector(".note .x").click());
    await p.until("no notes", () => !document.querySelector(".notes .note"));
    // One nobody touches, with animations switched off as Windows can have them.
    await p.js(() => { const s = document.createElement("style"); s.textContent = "* { animation: none !important }"; document.head.append(s); });
    await p.js(() => document.querySelector('.item [title="Not interested"]').click());
    await p.says("Skipped");
    assert.deepEqual(await onScreen(), ["Skipped"]);
    await sleep(7200);
    assert.deepEqual(await onScreen(), []);
    await p.js(() => document.querySelector(".bell").click());
    await p.until("both in the list", () => ["Skipped", "Could not check Firm 1"].every((x) => document.querySelector(".drawer").innerText.includes(x)));
  },
  "page: long lines in a report don't move the page sideways": async () => {
    const long = "requirement: \"Programming experience through side projects or classwork, and the ability to learn unfamiliar systems independently and with mentors\"";
    const p = await open(false, { resumes: true, report: `## Machine Summary\n\n\`\`\`yaml\n- ${long}\n  signal: "${"x".repeat(400)}"\n\`\`\`\n\n| A | B |\n|---|---|\n| ${"wide ".repeat(80)} | https://example.com/${"y".repeat(300)} |\n` });
    const wide = () => p.js(() => { const m = document.querySelector(".main"); return m.scrollWidth - m.clientWidth; });
    await p.job("Acme");
    await p.says("Machine Summary");
    assert.ok((await wide()) <= 0, "the report fits the page");
    assert.equal(await p.js(() => { const m = document.querySelector(".main"); m.scrollLeft = 200; return m.scrollLeft; }), 0);
    assert.ok(await p.js(() => { const e = document.querySelector(".md pre"); return e.scrollWidth <= e.clientWidth; }), "long lines wrap");
    for (const s of ["Home", "Find jobs", "My jobs", "Follow-ups", "Resume shelf", "Insights", "My profile", "More tools", "Settings"]) {
      await p.click(s);
      await sleep(250);
      assert.ok((await wide()) <= 0, `${s} is ${await wide()} px too wide`);
    }
  },
  "inbox: jobs in another field or above their level are left out until asked for": async () => {
    const prefs = { roles: ["AI/ML Engineer Intern"], titleWords: ["AI", "New Grad"], places: [], workplace: [], jobTypes: ["internship"] };
    const p = await open(false, { prefs, inbox: ["Electrical Engineer 1 - New Graduate", "AI Intern", "Senior AI Engineer", "Machine Learning Engineer, New Grad"] });
    const rows = () => p.js(() => [...document.querySelectorAll(".item .tk-open")].map((e) => e.textContent).sort());
    await p.says("1 outside your field and 1 that asks for more experience");
    assert.deepEqual(await rows(), ["AI Intern", "Machine Learning Engineer, New Grad"]);
    assert.equal(await p.js(() => [...document.querySelectorAll(".nav")].find((n) => n.textContent.startsWith("Find jobs")).querySelector(".count").textContent), "2");
    await p.js(() => [...document.querySelectorAll('[aria-label="Kind of work"] button')].find((b) => b.textContent === "Internships").click());
    await p.until("internships only", () => document.querySelectorAll(".item .tk-open").length === 1);
    assert.deepEqual(await rows(), ["AI Intern"]);
    await p.js(() => [...document.querySelectorAll('[aria-label="Kind of work"] button')].find((b) => b.textContent === "All").click());
    await p.click("Show them");
    await p.until("every job", () => document.querySelectorAll(".item .tk-open").length === 4);
    await p.click("Only my field");
    await p.until("their field again", () => document.querySelectorAll(".item .tk-open").length === 2);
  },
  "scan: internships are one click away, and searches look for them": async () => {
    const prefs = { roles: ["AI/ML Engineer"], titleWords: ["Machine Learning", "ML Engineer", "AI Engineer", "AI/ML", "Artificial Intelligence", "Deep Learning", "My own word"], places: [], workplace: [], jobTypes: ["full_time"] };
    const p = await open(false, { prefs });
    await p.until("what they want", () => [...document.querySelectorAll(".find-kinds .role")].map((b) => b.getAttribute("aria-pressed")).join() === "false,true");
    await p.click("Internships");
    await p.until("both", () => [...document.querySelectorAll(".find-kinds .role")].map((b) => b.getAttribute("aria-pressed")).join() === "true,true");
    assert.deepEqual(await p.js(() => window.t.savedPrefs), { jobTypes: ["full_time", "internship"], titleWords: [...prefs.titleWords, "AI + Intern", "ML + Intern"] });
    await p.click("Also look on Internshala");
    await p.until("the job site", () => window.t.board?.id === "internshala" && window.t.board.on);
    await p.until("nothing left to add", () => ![...document.querySelectorAll("button")].some((b) => b.textContent === "Also look on Internshala"));
    await p.click("Internships");
    await p.until("jobs only", () => document.querySelectorAll('.find-kinds [aria-pressed="true"]').length === 1);
    assert.deepEqual(await p.js(() => window.t.savedPrefs), { jobTypes: ["full_time"], titleWords: prefs.titleWords }, "their own word stays");
  },
  "scan: new jobs in their field are told about on the computer, others aren't": async () => {
    const prefs = { roles: ["AI/ML Engineer Intern"], titleWords: ["AI", "New Grad"], places: [], workplace: [], jobTypes: ["internship"] };
    const p = await open(true, { prefs, start: "Home", two: true });
    const found = async (...roles) => {
      await p.until("the scheduled scan", () => window.t.scans.length === 1);
      await sleep(150); // a scan never ends in the moment it starts
      await p.js((roles) => { document.hasFocus = () => false; const now = roles.map((role) => ({ ...window.t.job(window.t.inbox.length + 1 + roles.indexOf(role)), role })); window.t.inbox = [...window.t.inbox, ...now]; window.t.finish(window.t.scans[0], { added: now.length, addedUrls: now.map((j) => j.url) }); }, roles);
    };
    await found("Electrical Engineer, New Grad");
    await p.until("the inbox read again", () => JSON.parse(localStorage.getItem("jd.data.asha")).inbox.length === 2);
    await sleep(300);
    assert.deepEqual(await p.js(() => [window.t.notices, document.querySelectorAll(".notes .note").length]), [[], 0], "nothing about another field");
    await p.js(() => window.t.due());
    await found("AI Intern", "Mechanical Engineer, New Grad");
    await p.says("New job for you: AI Intern");
    assert.deepEqual(await p.js(() => window.t.notices), [{ title: "New job for you: AI Intern", body: "Firm 3" }]);
    await p.click("See them");
    await p.says("New openings in your field");
    // Someone else is on the screen when the next scan ends: it is still said, and opens the right jobs.
    await p.js(() => window.t.due());
    await p.until("another scan", () => window.t.scans.length === 1);
    await p.js(() => document.querySelector(".person").click());
    await p.until("Ben in the menu", () => { const b = [...document.querySelectorAll(".pswitch.on .pi")].find((e) => e.textContent.includes("Ben Example")); b?.click(); return !!b; });
    await p.until("Ben", () => document.querySelector(".person .nm").textContent === "Ben Example");
    await found("Deep Learning Intern");
    await p.says("New job for Asha Rao: Deep Learning Intern");
    await p.click("See them");
    await p.until("Asha again", () => document.querySelector(".person .nm").textContent === "Asha Rao");
  },
  "editor: from More tools it asks which resume to open": async () => {
    const p = await open(false, { resumes: true, start: "More tools" });
    await p.until("the editor's card", () => { const e = [...document.querySelectorAll(".card.tool")].find((x) => x.innerText.startsWith("LaTeX editor")); e?.click(); return !!e; });
    await p.says("Which resume do you want to open?");
    await p.until("the resumes", () => !!document.querySelector(".es-row"));
    assert.deepEqual(await p.js(() => [...document.querySelectorAll(".es-row .t")].map((e) => e.textContent)), ["Asha Rao.pdf", "Acme · Backend Engineer"]);
    assert.equal(await p.js(() => !!document.querySelector(".cm-content")), false);
    await p.says("2 resumes were made from a web page");
    await p.click("New resume");
    await p.says("Create and open");
    await p.key("Escape", 27);
    await p.js(() => [...document.querySelectorAll(".es-row")].find((e) => e.innerText.includes("Acme")).click());
    await p.until("its code", () => !!document.querySelector(".cm-content"));
    assert.equal((await p.calls("read")).at(-1).name, "Asha_Rao_Acme_Backend_Engineer_Resume");
  },
  "shelf: any resume becomes the main one, and it can be undone": async () => {
    const p = await open(false, { resumes: true, start: "Resume shelf", files: [["Full resume", "LaTeX", { mtime: 6, own: true, template: null, same: "own:Full" }]] });
    await p.onCard("Full resume", "Make it the main resume");
    await p.says("Your main resume changed");
    assert.deepEqual(await p.calls("resume-make-main"), [{ action: "resume-make-main", name: "Full resume" }]);
    await p.until("the old one on the shelf", () => [...document.querySelectorAll(".tabl")].some((e) => e.textContent === "Old main"));
    await p.click("Update my profile too");
    await p.says("Import your resume from a file");
    await p.says("Full resume.tex");
    await p.click("Cancel");
    await p.until("no dialog", () => !document.querySelector(".scrim.on"));
    await p.onCard("old main", "Make it the main resume");
    await p.until("the second change", () => window.t.calls.filter((c) => c.latex?.action === "resume-make-main").length === 2);
  },
  "profile: jobs can be changed later, and the search follows them": async () => {
    const prefs = { roles: ["Data Analyst", "ML Intern"], titleWords: ["Data Analyst", "Data Analytics", "ML Intern", "Statistics"], places: ["India"], workplace: [], jobTypes: [], currency: "INR", payMin: null, payMax: null, payMonth: false, payText: "", minimum: null, minimumText: "", skipLowPay: false, flexibility: "", noticeDays: null, markets: [], india: false, indiaAvailable: false };
    const p = await open(false, { start: "My profile", prefs });
    await p.click("Job preferences");
    await p.until("the jobs they have", () => [...document.querySelectorAll(".roles-on li")].map((l) => l.textContent).join() === "Data Analyst,ML Intern");
    await p.click("Show the list");
    await p.click("Data Engineer");
    await p.js(() => document.querySelector('[aria-label="Remove Data Analyst"]').click());
    await p.click("Save preferences");
    await p.until("the save", () => !!window.t.savedPrefs);
    // The words of the job that left are gone, the new one's came, and the person's own word stays.
    assert.deepEqual(await p.js(() => window.t.savedPrefs), { roles: ["ML Intern", "Data Engineer"], titleWords: ["ML Intern", "Statistics", "Data Engineer", "Data Engineering", "ETL"] });
  },
  "own: a LaTeX file becomes the main resume": async () => {
    const p = await open(false, { resumes: true, start: "Resume shelf" });
    const give = (name, text) => p.js((n, x) => { const e = document.querySelector("[role=dialog] input[type=file]"), d = new DataTransfer(); d.items.add(new File([x], n, { type: "text/x-tex" })); e.files = d.files; e.dispatchEvent(new Event("change", { bubbles: true })); }, name, text);
    await p.click("Use my LaTeX file");
    await p.says("exactly as it looks");
    await give("part.tex", "\\section{Half}");
    await p.says("This isn't a whole LaTeX file");
    await give("mine.tex", "\\documentclass{article}\n\\begin{document}\nMine\n\\end{document}\n");
    await p.says("mine.tex");
    await p.click("Use this file");
    await p.until("the editor", () => !!document.querySelector(".cm-content"));
    assert.match((await p.calls("resume-main-file"))[0].content, /Mine/);
  },
  "help: a bug report opens the form with the version and the system": async () => {
    const p = await open(false, { start: "Settings" });
    await p.js(() => document.querySelector(".tb-btn[title=Help]").click());
    await p.click("Report a bug");
    await p.until("the form", () => !!window.t.link);
    const u = new URL(await p.js(() => window.t.link));
    assert.equal(u.origin + u.pathname, "https://github.com/akashsaladi/JobDesk/issues/new");
    assert.deepEqual([u.searchParams.get("template"), u.searchParams.get("version")], ["bug.yml", "0.3.7"]);
    assert.match(u.searchParams.get("system"), /^(Windows|Windows 1[01]|macOS|Linux)$/);
    assert.deepEqual([...u.searchParams.keys()].sort(), ["system", "template", "version"], "nothing else goes along");
    // The form on GitHub has the boxes this fills in.
    const form = fs.readFileSync(".github/ISSUE_TEMPLATE/bug.yml", "utf8");
    for (const id of ["version", "system"]) assert.match(form, new RegExp(`id: ${id}\\b`));
  },
  "editor: a Rebuild that fails leaves an archived resume as it is": async () => {
    const INITECH = "Asha_Rao_Initech_Data_Engineer_Resume";
    const p = await open(false, { resumes: true, badLay: true, start: "Resume shelf", files: [[INITECH, "LaTeX", { mtime: 7, reports: ["3"], archived: true }]] });
    const rebuild = async () => {
      await p.until("its code", () => document.querySelector(".cm-content")?.textContent.includes("Asha"));
      await p.click("Rebuild");
      await p.says("The LaTeX still has a problem");
      await sleep(300);
      assert.match(await p.js(() => document.querySelector(".cm-content")?.textContent ?? "no code"), /Asha/);
      assert.deepEqual([...new Set((await p.calls("read")).map((c) => c.name))], [INITECH]);
      await p.js(() => document.querySelectorAll(".note .x").forEach((b) => b.click()));
      await p.until("the notes to go", () => !document.querySelector(".note"));
    };
    await p.onCard("Made for Initech", "LaTeX code");
    await rebuild();
    await p.job("Initech");
    await p.click("Open LaTeX code");
    await rebuild();
  },
  "phone: a resume without a PDF says what to do": async () => {
    const p = await open(false, { resumes: true, phone: true, start: "Resumes", files: [["Asha Rao", "LaTeX", { mtime: 9, pdf: null }]] });
    await p.says("Simple · LaTeX · not compiled yet");
    await p.js(() => document.querySelector(".shelf .doc:not(.new)").click());
    await p.says("Compile it in the editor on your computer first.");
  },
  "phone: the same shelf and dialog": async () => {
    const p = await open(false, { resumes: true, phone: true, start: "Resumes", latex: false });
    await p.says("Applied to Acme and Globex · used 2 times");
    assert.equal(await p.has("LaTeX code"), false, "the editor stays on the computer");
    assert.equal(await p.js(() => document.querySelectorAll("button.tabl").length), 0, "labels are changed on the computer");
    await p.job("Hooli");
    await p.click("Make tailored resume");
    await p.says("isn't on your computer yet");
    assert.equal(await p.js(() => [...document.querySelectorAll("button")].some((b) => b.textContent.startsWith("Install"))), false);
    await p.choose("Modern");
    await p.click("Make resume with Modern");
    await p.until("the run", () => window.t.runs[0]?.body.template === "web-modern");
    assert.equal(await p.js(() => document.documentElement.scrollWidth <= innerWidth), true, "nothing sticks out of the side");
  },
};

/* ===== Pictures of the resume screens, to look at ===== */
async function pictures() {
  fs.mkdirSync(shots, { recursive: true });
  for (const phone of [false, true]) for (const dark of [false, true]) {
    const as = `${phone ? "phone" : "desk"}-${dark ? "dark" : "light"}`;
    if (!only.some((x) => as.includes(x))) continue;
    const p = await open(false, { resumes: true, dark, phone, start: phone ? "Resumes" : "Resume shelf" });
    await p.says("used 2 times");
    await p.shot(`${as}-shelf`);
    await p.until("Delete", () => { const b = document.querySelector('[aria-label="Delete Asha_Rao_Acme_Backend_Engineer_Resume.pdf"]'); b?.click(); return !!b; });
    await p.shot(`${as}-delete`);
    await p.click("Keep it");
    await p.onCard("Applied to Acme", "Move to archive");
    await p.until("the archive", () => { const e = document.querySelector(".shelf-away"); e?.scrollIntoView({ block: "center" }); return !!e; });
    await p.shot(`${as}-archive`);
    await p.onCard("Applied to Acme", "Move back");
    await p.says("Back on the shelf");
    await p.js(() => document.querySelectorAll(".note .x").forEach((b) => b.click()));
    await p.job("Hooli");
    await p.click("Make tailored resume");
    await p.says("Make resume with Simple");
    await p.shot(`${as}-dialog`);
    await p.choose("Modern");
    await p.shot(`${as}-dialog-other`);
    await p.click("Use one I have");
    await p.choose("Acme · Backend Engineer");
    await p.shot(`${as}-dialog-have`);
    await p.click("Use this resume");
    await p.says("also used for");
    if (phone) await p.js(() => { const e = document.querySelector(".res-head"); e.style.scrollMarginTop = "120px"; e.scrollIntoView(); });
    await p.until("the resume on the page", () => !!document.querySelector(".job-pdf canvas"));
    await p.js(() => document.querySelectorAll(".note .x").forEach((b) => b.click()));
    await p.shot(`${as}-job`);
    if (!phone) { await p.click("Open LaTeX code"); await p.shot(`${as}-shared`); await p.key("Escape", 27); }
    await p.job("Umbrella");
    await p.click("Tailored resume");
    await p.until("the draft on the page", () => !!document.querySelector(".job-pdf canvas"));
    await p.shot(`${as}-old-draft`);
    if (!phone) { await p.click("Settings"); await p.says("Simple (LaTeX)"); await p.js(() => [...document.querySelectorAll(".card")].find((e) => e.innerText.startsWith("Resumes")).scrollIntoView({ block: "center" })); await p.shot(`${as}-settings`); }
    await p.close();
    const q = await open(false, { resumes: true, dark, phone, latex: false, start: phone ? "Jobs" : "My jobs" });
    await q.job("Hooli");
    await q.click("Make tailored resume");
    await q.says("Simple needs");
    await q.shot(`${as}-no-latex`);
    await q.close();
  }
}

let failed = 0;
try {
  if (shots) await pictures();
  for (const [name, f] of Object.entries(shots ? {} : cases)) {
    if (!only.some((x) => name.includes(x))) continue;
    const at = Date.now();
    last = "the app";
    try { await within(150_000, "This case", f()); console.log(`ok    ${name} (${Date.now() - at} ms)`); }
    catch (e) { failed++; console.log(`FAIL  ${name}\n      Waiting for ${last}. ${e.message.split("\n").slice(0, 30).join("\n      ")}`); }
    for (const t of tabs) await closeTab(t);
  }
} finally {
  // Asked to close, the browser takes its helpers along, and nothing holds its folder any more.
  const ended = new Promise((r) => { chrome.once("close", r); });
  const ws = new WebSocket(devtools);
  ws.onopen = () => ws.send(JSON.stringify({ id: 1, method: "Browser.close" }));
  await within(10_000, "Closing the browser", ended).catch(() => {});
  stopChrome();
  await within(5000, "Closing the server", vite.close()).catch(() => {});
  try { fs.rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }); } catch (e) { console.log(`Could not remove ${profile}: ${e.message}`); }
}
process.exit(failed ? 1 : 0);
