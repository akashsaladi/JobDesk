// Keeps the tailored CV the agent wrote, so a run that fails AFTER the AI work
// can be rebuilt without running the AI again.
//
// The agent's <<cv-json>> envelope used to live only in the route's memory. A
// later deterministic check (an experience entry with no dates, a missing
// section) ended the run and the envelope with it, and the retry paid for the
// whole agent run a second time for the same content. It is saved here as soon
// as the agent finishes, and removed once a PDF from it is on disk.
//
// A draft belongs to the report it was tailored for. When that report changes
// (re-evaluated), the draft is stale and is not offered. cv.md may change: the
// rebuild runs every gate again against the cv.md on disk, so a draft that no
// longer matches the user's CV is refused by those gates, not trusted.

import fs from "node:fs";
import path from "node:path";
import { createHash, randomUUID } from "node:crypto";

const VERSION = 1;
const DIR = path.join(".career-ops-web", "cv-drafts");
/** Older than this, the draft is from a different job search, not a retry. */
export const DRAFT_MAX_AGE_MS = 30 * 24 * 60 * 60 * 1000;

/** @param {string} text */
function hash(text) {
  return createHash("sha256").update(String(text ?? "")).digest("hex");
}

/**
 * @param {string} dataRoot
 * @param {string} reportNum
 */
export function cvDraftPath(dataRoot, reportNum) {
  // Only a bare report number ever becomes a file name.
  if (!/^\d+$/.test(String(reportNum))) throw new Error(`Invalid report number: ${reportNum}`);
  return path.join(dataRoot, DIR, `${reportNum}.json`);
}

/**
 * @param {{ dataRoot: string, reportNum: string, envelope: object, reportText: string, now?: number }} args
 * @returns {{ ok: true, file: string } | { ok: false, error: string }}
 */
export function saveCvDraft({ dataRoot, reportNum, envelope, reportText, now = Date.now() }) {
  try {
    const file = cvDraftPath(dataRoot, reportNum);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    const tmp = `${file}.${randomUUID()}.tmp`;
    const body = { version: VERSION, savedAt: now, reportNum: String(reportNum), reportHash: hash(reportText), envelope };
    fs.writeFileSync(tmp, JSON.stringify(body));
    fs.renameSync(tmp, file);
    return { ok: true, file };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : String(err) };
  }
}

/**
 * @param {{ dataRoot: string, reportNum: string, reportText: string, now?: number }} args
 * @returns {{ ok: true, envelope: { kind: string, payload?: object, html?: string, format: string|null, country: string|null, warnings: string[] }, savedAt: number }
 *   | { ok: false, reason: "none" | "stale" | "expired" | "unreadable" }}
 */
export function loadCvDraft({ dataRoot, reportNum, reportText, now = Date.now() }) {
  let raw;
  try {
    raw = fs.readFileSync(cvDraftPath(dataRoot, reportNum), "utf8");
  } catch (err) {
    return { ok: false, reason: /** @type {NodeJS.ErrnoException} */ (err)?.code === "ENOENT" ? "none" : "unreadable" };
  }
  let draft;
  try {
    draft = JSON.parse(raw);
  } catch {
    return { ok: false, reason: "unreadable" };
  }
  const envelope = draft?.envelope;
  if (draft?.version !== VERSION || !envelope || typeof envelope !== "object" || envelope.ok !== true
      || (envelope.kind !== "json" && envelope.kind !== "html") || typeof draft.savedAt !== "number") {
    return { ok: false, reason: "unreadable" };
  }
  if (now - draft.savedAt > DRAFT_MAX_AGE_MS) return { ok: false, reason: "expired" };
  if (draft.reportHash !== hash(reportText)) return { ok: false, reason: "stale" };
  return { ok: true, envelope: { ...envelope, warnings: Array.isArray(envelope.warnings) ? envelope.warnings : [] }, savedAt: draft.savedAt };
}

/**
 * @param {string} dataRoot
 * @param {string} reportNum
 */
export function clearCvDraft(dataRoot, reportNum) {
  try {
    fs.rmSync(cvDraftPath(dataRoot, reportNum), { force: true });
  } catch {
    // A leftover draft is only offered again; it is never used without asking.
  }
}

/**
 * Copy dates the agent left empty from the matching cv.md entry: the case
 * where cv.md had no dates when the agent read it, and the user has added them
 * since. Matched on title and company (title alone when the agent reworded
 * the company), and only when exactly one complete cv.md entry fits, so
 * nothing is guessed. Returns a new payload; the input is
 * not changed.
 *
 * @param {{ experience?: unknown }} payload
 * @param {{ company: string, title: string, dates: string }[]} cvEntries - cv-title-check.mjs parseCvExperience()
 * @param {{ normalizeCompany: (s: string) => string, normalizeTitle: (s: string) => string }} norm
 * @returns {{ payload: object, filled: { company: string, role: string, dates: string }[] }}
 */
export function fillMissingDates(payload, cvEntries, norm) {
  if (!Array.isArray(payload?.experience)) return { payload, filled: [] };
  const filled = [];
  const experience = payload.experience.map((entry) => {
    if (!entry || typeof entry !== "object" || String(entry.dates ?? "").trim()) return entry;
    const company = String(entry.company ?? "");
    const role = String(entry.role ?? "");
    if (!company.trim() || !role.trim()) return entry;
    const sameTitle = cvEntries.filter((cv) => norm.normalizeTitle(cv.title) === norm.normalizeTitle(role));
    const sameCompany = sameTitle.filter((cv) => norm.normalizeCompany(cv.company) === norm.normalizeCompany(company));
    // The agent may shorten a company ("SRM University AP" for cv.md's "SRM
    // University AP (UROP)"); a title only one cv.md job carries still names it.
    const matches = sameCompany.length ? sameCompany : sameTitle;
    if (matches.length !== 1) return entry;
    filled.push({ company, role, dates: matches[0].dates });
    return { ...entry, dates: matches[0].dates };
  });
  return { payload: { ...payload, experience }, filled };
}
