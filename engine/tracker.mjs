// Tracker upkeep: quick inbox scores, deadlines, old applications, closed postings,
// and adding a job by hand. Uses career-ops' own code: library functions where they
// can be loaded in this process, its scripts (with their own locks and checks) for writes.
import fs from "node:fs";
import path from "node:path";
import { spawn } from "node:child_process";
import { pathToFileURL } from "node:url";
import { readsExtensions, withExtendedDeadlines } from "./deadline-ext.mjs";

const codeRoot = () => process.env.CAREER_OPS_CODE_ROOT;
const dataRoot = () => process.env.CAREER_OPS_ROOT || codeRoot();
const load = (rel) => import(pathToFileURL(path.join(codeRoot(), rel)).href);
const loadWeb = (rel) => load(path.join("web", "src", rel));

export async function run(a, emit, signal) {
  if (a.op === "fit") return fit();
  if (a.op === "closing") return closing(a);
  if (a.op === "stale") return stale(a, signal);
  if (a.op === "sweep") return sweep(a, emit, signal);
  if (a.op === "discard") return discard(a, emit, signal);
  if (a.op === "add") return add(a, signal);
  if (a.op === "move") return move(a, signal);
  throw new Error("unknown tracker step");
}

/** Run a career-ops script with node. Lines of output can be read as they come. */
export function script(file, args, { signal, onLine } = {}) {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, ["--no-warnings", path.join(codeRoot(), file), ...args], { cwd: codeRoot(), env: process.env, windowsHide: true });
    let out = "", err = "", buf = "";
    child.stdout.on("data", (d) => {
      const s = d.toString();
      out += s;
      if (!onLine) return;
      buf += s;
      let i;
      while ((i = buf.indexOf("\n")) >= 0) { onLine(buf.slice(0, i).replace(/\r$/, "")); buf = buf.slice(i + 1); }
    });
    child.stderr.on("data", (d) => { err = (err + d).slice(-20_000); });
    const kill = () => child.kill();
    signal?.addEventListener("abort", kill, { once: true });
    child.on("error", reject);
    child.on("close", (code) => {
      signal?.removeEventListener("abort", kill);
      if (buf && onLine) onLine(buf);
      if (signal?.aborted) reject(new Error("Stopped."));
      else resolve({ code, out, err });
    });
  });
}

const firstLine = (s) => String(s || "").split("\n").map((l) => l.trim()).find(Boolean) || "";
function json(s) { try { return JSON.parse(s); } catch { return null; } }

async function trackerText() {
  const { resolveTrackerPath } = await load("path-resolver.mjs");
  try { return fs.readFileSync(resolveTrackerPath(dataRoot()), "utf8"); }
  catch (e) { if (e.code === "ENOENT") return ""; throw e; }
}

async function today() {
  const { parseDate } = await load("lib/parse-date.mjs");
  const { localToday } = await load("lib/local-today.mjs");
  return { iso: localToday(), date: parseDate(localToday()), parseDate };
}

/** Quick match of each inbox job to the profile's target roles, places and pay. No AI. */
async function fit() {
  const { loadFitTargets } = await loadWeb("lib/inbox-fit-profile.mjs");
  const { scorePosting } = await loadWeb("lib/core/inbox-rank.mjs");
  const { readInbox } = await loadWeb("lib/career-ops.ts");
  let targets = null, error = null;
  try { targets = loadFitTargets(); } catch (e) { error = e instanceof Error ? e.message : String(e); }
  const scores = {};
  for (const j of readInbox()) {
    if (j.done) continue;
    const s = scorePosting({ title: j.role, location: j.location ?? "", pay: j.compensation ?? "", rankStamp: j.rankStamp ?? null }, targets);
    if (s) scores[j.url] = s;
  }
  return { scores, roles: targets?.roles?.length ?? 0, error };
}

/** Jobs not applied to yet whose deadline is near or has passed. */
async function closing(a) {
  const cs = await load("closing-soon.mjs");
  const t = await today();
  let md = await trackerText();
  if (!md) return { today: t.iso, closingSoon: [], overdue: [] };
  // Older engines read only the first date of "closes X (extended to Y)".
  if (!readsExtensions(cs, t.parseDate)) md = withExtendedDeadlines(md, cs, t.date);
  const jds = path.join(dataRoot(), "jds");
  const r = cs.computeClosingSoon(md, {
    today: t.date, within: Number(a.within) || 7,
    statuses: cs.resolveStatusFilter(a.statuses || "Evaluated"),
    jdsDir: fs.existsSync(jds) ? jds : null,
  });
  return { today: t.iso, closingSoon: r.closingSoon, overdue: r.overdue };
}

/** Applications with no reply for a long time. A dry run unless confirm is set. */
async function stale(a, signal) {
  const days = Math.max(7, Math.min(365, Number(a.days) || 60));
  const r = await script("close-stale.mjs", ["--days", String(days), "--json", ...(a.confirm ? ["--confirm"] : [])], { signal });
  const j = json(r.out);
  if (!j) throw new Error(firstLine(r.err) || "Could not check your old applications.");
  return j;
}

const LINE = /^(✅|❌|⚠️)\s+(active|expired|uncertain)\s+(\(api\)\s+)?(.*?)(https?:\/\/\S+)\s*$/u;

/** Visit each saved posting and report which have closed. Writes nothing to the tracker. */
async function sweep(a, emit, signal) {
  const statuses = a.statuses || "Evaluated,Applied";
  let total = 0;
  try {
    const core = await load("liveness-core.mjs");
    total = core.trackerLivenessTargets(await trackerText(), { statuses: statuses.toLowerCase().split(","), reportsRoot: dataRoot() }).targets.length;
  } catch { /* the count is only for the progress bar */ }
  emit({ type: "sweep", done: 0, total });
  const rows = [];
  let last = null;
  // No second try in a visible browser window: this runs in the background.
  const r = await script("check-liveness.mjs", ["--tracker", `--status=${statuses}`, "--no-fallback"], {
    signal,
    onLine: (line) => {
      const m = LINE.exec(line);
      if (m) {
        const num = /#(\d+)/.exec(m[4])?.[1];
        last = { n: num ? String(Number(num)) : null, result: m[2], url: m[5], reason: "" };
        rows.push(last);
        emit({ type: "sweep", done: rows.length, total: Math.max(total, rows.length), result: m[2] });
      } else if (last && !last.reason && last.result !== "active" && /^\s{4,}\S/.test(line)) {
        last.reason = line.trim();
      } else if (/^\S/.test(line)) last = null;
    },
  });
  if (!rows.length && r.code !== 0) throw new Error(firstLine(r.err) || firstLine(r.out) || "Could not check the postings.");
  return { rows };
}

/** Move jobs whose posting closed (and that you never applied to) to Closed. */
async function discard(a, emit, signal) {
  const t = await today();
  const done = [], failed = [];
  for (const n of (a.rows || []).map(String)) {
    if (!/^\d+$/.test(n)) continue;
    if (signal?.aborted) break;
    const r = await script("set-status.mjs", ["--row", n, "Discarded", "--note", `posting closed ${t.iso}`, "--source", "web", "--expect-status", "Evaluated", "--json"], { signal });
    if (r.code === 0) done.push(n);
    else failed.push({ n, error: json(r.out)?.error || firstLine(r.err) || "Could not change it." });
    emit({ type: "status", label: `${done.length + failed.length} of ${a.rows.length}` });
  }
  return { done, failed };
}

const STATES = ["Evaluated", "Applied", "Responded", "Assessment", "Interview", "Offer", "Rejected", "Discarded", "Hired"];
const cell = (s) => String(s ?? "").replace(/[\t\r\n|]+/g, " ").trim();

/** Add a job to the tracker by hand, through career-ops' tracker merge. */
async function add(a, signal) {
  const company = cell(a.company), role = cell(a.role), url = cell(a.url);
  const status = STATES.includes(a.status) ? a.status : "Applied";
  const t = await today();
  const date = /^\d{4}-\d{2}-\d{2}$/.test(a.date || "") ? a.date : t.iso;
  if (!company || !role) throw new Error("A company and a role are needed.");
  if (url && !/^https?:\/\/\S+$/i.test(url)) throw new Error("The link should start with http:// or https://.");
  const notes = [a.location ? `Location: ${cell(a.location)}` : "", cell(a.notes)].filter(Boolean).join("; ");

  const res = await script("reserve-report-num.mjs", [], { signal });
  const num = /^\s*(\d+)\s*$/m.exec(res.out)?.[1];
  if (res.code !== 0 || !num) throw new Error(firstLine(res.err) || "Could not get a number for the new row.");
  const dir = path.join(dataRoot(), "batch", "tracker-additions");
  const slug = company.toLowerCase().normalize("NFKD").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 40) || "job";
  const file = path.join(dir, `${num}-${slug}.tsv`);
  try {
    fs.mkdirSync(dir, { recursive: true });
    const head = ["num", "date", "company", "role", "status", "score", "pdf", "report", "notes", "url"];
    const row = [num, date, company, role, status, "N/A", "❌", "—", notes, url];
    fs.writeFileSync(file, `${head.join("\t")}\n${row.join("\t")}\n`, "utf8");
    const m = await script("merge-tracker.mjs", [], { signal });
    const md = await trackerText();
    const hit = md.split("\n").map((l) => l.split("|").map((c) => c.trim())).find((c) => c.length > 4 && c[3] === company && c[4] === role);
    if (!hit) throw new Error(firstLine(m.err) || firstLine(m.out) || "The tracker did not take the new row.");
    return { n: hit[1], status };
  } finally {
    // A file the merge did not take must not be merged later by surprise.
    if (fs.existsSync(file)) fs.rmSync(file, { force: true });
    await script("reserve-report-num.mjs", ["--release", num]).catch(() => {});
  }
}

/** An older list has no link column. The job's own report still has the link, so it is taken
 *  from there: without it a job can't be opened, checked, or known as one already here. */
export function fillLinks(applications) {
  const dir = path.join(dataRoot(), "reports");
  for (const a of applications ?? []) {
    if (a.url || a.applyLink) continue;
    const name = /\(([^()]*?)\)/.exec(a.report ?? "")?.[1]?.split(/[\\/]/).at(-1);
    if (!name || !/\.md$/i.test(name)) continue;
    try {
      const head = fs.readFileSync(path.join(dir, name), "utf8").slice(0, 4000).split(/^(?:---\s*$|## )/m)[0];
      const link = /^\*\*URL:\*\*\s*<?(https?:\/\/[^\s>)\]]+)/im.exec(head)?.[1];
      if (link) a.url = link;
    } catch { /* no report, no link */ }
  }
}

/** Move an inbox job into My jobs without a fit check. It gets a report holding its
 *  saved posting, so a tailored resume, cover letter and the rest can be made for it. */
async function move(a, signal) {
  const company = cell(a.company), role = cell(a.role), from = String(a.url ?? "").trim();
  if (!company || !role || !from) throw new Error("This job is missing its company, role or link.");
  const root = dataRoot();
  const jds = path.join(root, "jds");

  // The saved posting: a local:jds/ reference itself, or the capture saved for a link.
  let posting = null;
  if (/^local:jds\/[^/\\]+$/.test(from)) posting = path.join(jds, from.slice(10));
  else {
    const { findCaptureForUrl } = await load("jd-capture.mjs");
    const hit = findCaptureForUrl(jds, from, { extensions: [".md", ".txt"] });
    if (hit) posting = path.join(jds, hit.filename);
  }
  let text = "";
  if (posting && path.dirname(posting) === jds && fs.existsSync(posting)) text = fs.readFileSync(posting, "utf8");
  // A pasted job keeps its real link in the saved file, if it has one.
  const link = /^https?:\/\//i.test(from) ? from : (/\*\*URL:\*\*\s*(https?:\/\/\S+)/.exec(text)?.[1] ?? "");
  if (!text && !link) throw new Error("No saved posting or link for this job.");

  // Already in My jobs: nothing to add.
  const md = await trackerText();
  if (link && md.includes(link)) throw new Error("This job is already in My jobs.");

  const t = await today();
  const res = await script("reserve-report-num.mjs", [], { signal });
  const num = /^\s*(\d+)\s*$/m.exec(res.out)?.[1];
  if (res.code !== 0 || !num) throw new Error(firstLine(res.err) || "Could not get a number for the new row.");
  const slug = company.toLowerCase().normalize("NFKD").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 40) || "job";
  const reportName = `${num}-${slug}-${t.iso}.md`;
  const reportPath = path.join(root, "reports", reportName);
  const addDir = path.join(root, "batch", "tracker-additions");
  const addFile = path.join(addDir, `${num}-${slug}.tsv`);
  let merged = false;
  try {
    fs.mkdirSync(path.dirname(reportPath), { recursive: true });
    const report = [
      `# Evaluation: ${company} — ${role}`,
      "",
      `**Date:** ${t.iso}`,
      `**URL:** ${link || "—"}`,
      "**Score:** N/A (not checked yet)",
      "**Decision:** Not checked yet",
      `**PDF:** —`,
      "",
      "Moved to My jobs from the inbox without a fit check. The posting below is all that is known about this job.",
      "",
      "---",
      "",
      "## Job Description (archived verbatim)",
      "",
      text ? text.trim() : `Not saved. Read the posting at ${link}.`,
      "",
    ].join("\n");
    fs.writeFileSync(reportPath, report, { encoding: "utf8", flag: "wx" });
    fs.mkdirSync(addDir, { recursive: true });
    const notes = [a.location ? `Location: ${cell(a.location)}` : "", a.compensation ? `Pay: ${cell(a.compensation)}` : "", "Moved from the inbox, not checked yet"].filter(Boolean).join("; ");
    const head = ["num", "date", "company", "role", "status", "score", "pdf", "report", "notes", "url"];
    const row = [num, t.iso, company, role, "Evaluated", "N/A", "❌", `[${num}](../reports/${reportName})`, notes, link];
    fs.writeFileSync(addFile, `${head.join("\t")}\n${row.join("\t")}\n`, "utf8");
    const m = await script("merge-tracker.mjs", [], { signal });
    const after = await trackerText();
    const hit = after.split("\n").map((l) => l.split("|").map((c) => c.trim())).find((c) => c.length > 4 && c[3] === company && c[4] === role && l2(c).includes(reportName));
    if (!hit) throw new Error(firstLine(m.err) || firstLine(m.out) || "My jobs did not take the job.");
    merged = true;
    return { n: hit[1], report: reportName };
  } finally {
    if (fs.existsSync(addFile)) fs.rmSync(addFile, { force: true });
    if (!merged && fs.existsSync(reportPath)) fs.rmSync(reportPath, { force: true });
    await script("reserve-report-num.mjs", ["--release", num]).catch(() => {});
  }
}
const l2 = (cells) => cells.join("|");
