// Extended deadlines for closing-soon.
//
// A note like "closes 2026-10-22 (extended to 2026-11-05)" names the date the
// posting no longer closes on and the one it does. Newer career-ops reads the
// announced date itself; older engines read only the first one. For those, this
// rewrites the tracker text in memory (never on disk) so each marker is followed
// by the announced date. The rules are the same as career-ops closing-soon's.

const MARKER_RE = /\b(closes|close|closing\s+date|closing|deadline|apply\s+before|apply\s+by|last\s+date(?:\s+to\s+apply|\s+for\s+(?:applications?|submissions?|entries|roles?|consideration))?|due\s+by|open\s+until)\b/gi;
const EXTENSION_CUE_RE = /(?<!\b(?:no|not|without|never|any)\s+)\b(?:(?:extended|extension|postponed|pushed(?:\s+back)?)\b[^.;()]{0,24}?\b(?:to|until|through|till|on|:)\s*|now\s+closes\s+(?:on\s+)?|new\s+(?:closing\s+date|deadline)\s*:?\s*)/i;
// "start date extended to", "interview postponed to": not the deadline.
const EXTENSION_OTHER_SUBJECT = /\b(?:interview|start\s+date|onboarding|offer|contract|call|meeting|program|intake|cohort)\b[^.;()]{0,20}$/i;
// "extension requested to Nov 5" asks for a move; it doesn't make one.
const PENDING_REQUEST_RE = /\b(?:extension\s+requested|request(?:ed|ing)?\s+(?:an?\s+)?(?:extension|delay|more\s+time|new\s+(?:deadline|closing\s+date))|request(?:ed|ing)?\s+to\s+(?:be\s+)?(?:extend(?:ed)?|move[ds]?|postpone[ds]?|push(?:ed)?))\b/i;
// In a later sentence the announcement has to say what moved.
const CROSS_SENTENCE_SUBJECT_RE = /\b(?:deadline|closing|closes?|close|application|applications|posting|apply|window|it|this)\b[^.;()]{0,24}$/i;
const SENTENCE_BREAK_RE = /[.!?](?!\s*\d)(?=\s)/g;
const ABBREVIATION_PERIOD_RE = /\b(?:mon|tue|tues|wed|thu|thur|thurs|fri|sat|sun)\.$/i;

function sentenceBreaks(text) {
  const out = [];
  for (const m of text.matchAll(SENTENCE_BREAK_RE)) {
    if (ABBREVIATION_PERIOD_RE.test(text.slice(0, m.index + 1))) continue;
    out.push(m.index);
  }
  return out;
}

function lastClauseBreak(text) {
  let i = 0;
  for (const m of text.matchAll(/;/g)) i = Math.max(i, m.index + 1);
  const b = sentenceBreaks(text);
  if (b.length) i = Math.max(i, b[b.length - 1] + 1);
  return i;
}

/** The announced new deadline (YYYY-MM-DD) in the text after a marker, or null. */
function announced(text, readDate) {
  const cue = EXTENSION_CUE_RE.exec(text);
  if (!cue) return null;
  const before = text.slice(0, cue.index);
  if (EXTENSION_OTHER_SUBJECT.test(before)) return null;
  if (PENDING_REQUEST_RE.test(before.slice(lastClauseBreak(before)) + cue[0])) return null;
  const breaks = sentenceBreaks(before);
  if (breaks.length && !CROSS_SENTENCE_SUBJECT_RE.test(before.slice(breaks[breaks.length - 1] + 1) + cue[0])) return null;
  return readDate(text.slice(cue.index + cue[0].length));
}

/** Does this closing-soon module already read extended deadlines? */
export function readsExtensions(cs, parseDate) {
  try {
    const r = cs.extractClosingDates("closes 2026-10-22 (extended to 2026-11-05)", parseDate("2026-10-01"));
    return r.dates.some((d) => d.date === "2026-11-05") && !r.dates.some((d) => d.date === "2026-10-22");
  } catch { return false; }
}

/** Tracker text with each extended deadline written right after its marker. */
export function withExtendedDeadlines(trackerMd, cs, today) {
  const readDate = (tail) => cs.extractClosingDates(`closes ${tail}`, today).dates[0]?.date ?? null;
  return String(trackerMd).split("\n").map((line) => {
    if (!line.trimStart().startsWith("|")) return line;
    const hits = [...line.matchAll(MARKER_RE)].map((m) => m.index + m[0].length);
    let out = line;
    for (const end of hits.reverse()) {
      const date = announced(line.slice(end, end + 90), readDate);
      if (date) out = `${out.slice(0, end)} ${date} ${out.slice(end)}`;
    }
    return out;
  }).join("\n");
}
