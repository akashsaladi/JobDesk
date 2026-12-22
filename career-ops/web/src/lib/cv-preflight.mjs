// Checks cv.md for what a tailored-CV run will need BEFORE any AI work starts,
// and applies the fixes the user types in one go.
//
// The run used to find these only after the agent had spent its tokens: an
// experience entry with no dates passes into the agent's payload without them,
// and cv-title-check.mjs then refuses the payload ("experience[2] is missing
// dates"). Every blocker found here is one that check would raise later, read
// with the core's own parser (cv-title-check.mjs parseCvExperienceEntries) so
// the two cannot disagree about what an entry is.
//
// Fixes only ever write what the user typed. A date that names no year the
// core can read is refused rather than written, so the next check cannot trip
// on it either.

import { createHash } from "node:crypto";
import path from "node:path";
import { pathToFileURL } from "node:url";

/** A list item, not a dates line: `- Built …`, `* …`, `1. …`. */
const BULLET_LINE = /^\s*(?:[-*+•]|\d+[.)])\s+/;
const MAX_DATES = 60;
const MAX_TITLE = 120;

/**
 * @typedef {{ company: string, title: string|null, dates: string|null, datesRaw: string|null,
 *   headingLine: number, titleLine: number|null, datesLine: number|null }} CvEntry
 * @typedef {{ parseEntries: (cv: string) => CvEntry[], parseStart: (period: string) => ({ year: number, month: number|null } | null) }} PreflightCore
 * @typedef {{ id: string, kind: "experience-dates" | "experience-title", index: number,
 *   company: string, title: string|null, needs: ("title"|"dates")[], message: string }} CvIssue
 */

/**
 * The core functions this module reads cv.md with, plus the ones a draft
 * rebuild matches entries with (cv-draft-store.mjs fillMissingDates).
 *
 * @param {string} coreRoot
 * @returns {Promise<PreflightCore & {
 *   parseComplete: (cv: string) => { company: string, title: string, dates: string }[],
 *   normalizeTitle: (s: string) => string, normalizeCompany: (s: string) => string }>}
 */
export async function loadPreflightCore(coreRoot) {
  const load = (file) => import(/* webpackIgnore: true */ pathToFileURL(path.join(coreRoot, file)).href);
  const [titleCheck, order, tracker] = await Promise.all([
    load("cv-title-check.mjs"), load("cv-experience-order.mjs"), load("tracker-utils.mjs"),
  ]);
  return {
    parseEntries: titleCheck.parseCvExperienceEntries,
    parseStart: order.parseExperienceStart,
    parseComplete: titleCheck.parseCvExperience,
    normalizeTitle: titleCheck.normalizeTitle,
    normalizeCompany: tracker.normalizeCompany,
  };
}

/** @param {string} text */
export function cvHash(text) {
  return createHash("sha256").update(String(text ?? "")).digest("hex");
}

/**
 * Every experience entry that would stop a tailored-CV run after the AI work.
 *
 * @param {string} cvMd
 * @param {PreflightCore} core
 * @returns {CvIssue[]}
 */
export function findCvBlockers(cvMd, core) {
  /** @type {CvIssue[]} */
  const issues = [];
  core.parseEntries(cvMd).forEach((entry, index) => {
    if (!entry.title) {
      issues.push({
        id: `experience-${index}`,
        kind: "experience-title",
        index,
        company: entry.company,
        title: null,
        needs: ["title", "dates"],
        message: `The job under "${entry.company}" has no title line, so it can't be matched or dated.`,
      });
      return;
    }
    if (!hasDatesLine(entry)) {
      issues.push({
        id: `experience-${index}`,
        kind: "experience-dates",
        index,
        company: entry.company,
        title: entry.title,
        needs: ["dates"],
        message: `"${entry.title}" at ${entry.company} has no dates. Every job on the CV needs them, or the PDF check stops after the AI has done its work.`,
      });
    }
  });
  return issues;
}

/** @param {CvEntry} entry */
function hasDatesLine(entry) {
  if (!entry.dates) return false;
  // Inline dates on the title line are dates as written; only a separate line
  // can be a bullet standing where the dates belong.
  return entry.datesLine === null || !BULLET_LINE.test(entry.datesRaw ?? "");
}

/**
 * One line of user input, or null when nothing usable is left.
 *
 * @param {unknown} value
 * @param {number} max
 */
function cleanLine(value, max) {
  if (typeof value !== "string") return null;
  const text = value.replace(/[\r\n\t]+/g, " ").replace(/\s{2,}/g, " ").trim();
  if (!text || text.length > max) return null;
  // Markdown and HTML markup would change what the line means in cv.md.
  if (/[<>*_`#[\]]/.test(text)) return null;
  return text;
}

/**
 * Write the user's answers into cv.md. Each fix names an issue by its entry
 * index; an answer for an entry that has no issue is refused, so a stale form
 * cannot rewrite a line that was fixed by hand meanwhile.
 *
 * @param {string} cvMd
 * @param {PreflightCore} core
 * @param {{ index: number, dates?: string, title?: string }[]} fixes
 * @param {string} today - YYYY-MM-DD, recorded beside the dates.
 * @returns {{ ok: true, text: string } | { ok: false, error: string, index?: number }}
 */
export function applyCvFixes(cvMd, core, fixes, today) {
  if (!Array.isArray(fixes) || fixes.length === 0) return { ok: false, error: "Nothing to save." };
  const entries = core.parseEntries(cvMd);
  const issues = new Map(findCvBlockers(cvMd, core).map((issue) => [issue.index, issue]));
  /** @type {{ at: number, lines: string[] }[]} */
  const inserts = [];
  const seen = new Set();
  for (const fix of fixes) {
    const index = fix?.index;
    if (!Number.isInteger(index) || seen.has(index)) return { ok: false, error: "The form named a job twice or not at all. Reload and try again." };
    seen.add(index);
    const issue = issues.get(index);
    const entry = entries[index];
    if (!issue || !entry) return { ok: false, error: "Your CV changed since this form opened. Reload and try again.", index };
    const dates = cleanLine(fix.dates, MAX_DATES);
    if (!dates) return { ok: false, error: `Type the dates for ${label(issue)} on one line, without symbols (for example "Aug 2026 - Dec 2026").`, index };
    if (!core.parseStart(dates)) return { ok: false, error: `"${dates}" has no year I can read. Write it like "Aug 2026 - Dec 2026" or "2024 - Present".`, index };
    const note = `<!-- Dates user-stated ${today}. -->`;
    if (issue.needs.includes("title")) {
      const title = cleanLine(fix.title, MAX_TITLE);
      if (!title) return { ok: false, error: `Type the job title for the entry under "${issue.company}".`, index };
      inserts.push({ at: entry.headingLine + 1, lines: ["", `**${title}**`, dates, note] });
    } else {
      // titleLine is set whenever the entry has a title (issue kind above).
      inserts.push({ at: /** @type {number} */ (entry.titleLine) + 1, lines: [dates, note] });
    }
  }
  const eol = cvMd.includes("\r\n") ? "\r\n" : "\n";
  // Same split as findExperienceSectionRanges, so its line numbers line up.
  const lines = cvMd.replace(/\r\n/g, "\n").split("\n");
  // Bottom-up keeps every earlier line number valid.
  for (const insert of inserts.sort((a, b) => b.at - a.at)) lines.splice(insert.at, 0, ...insert.lines);
  return { ok: true, text: lines.join(eol) };
}

/** @param {CvIssue} issue */
function label(issue) {
  return issue.title ? `"${issue.title}"` : `the job under "${issue.company}"`;
}
