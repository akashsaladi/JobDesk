// Two to four jobs next to each other: what is known about each one, row by row.
// It never picks a winner, and what nobody knows says so instead of staying empty.
// No React and no Tauri in here, so it can be tested in Node.
import { fitBand } from "./fit";
import type { Advice, Match } from "./report-view";
import type { Requirements, Said } from "./student";

export const MOST = 4;

/** A job here is "job:<number in My jobs>" or "inbox:<link>". */
export const jobKey = (n: string) => `job:${n}`;
export const inboxKey = (url: string) => `inbox:${url}`;

type InMyJobs = { n: string; url: string };
type InInbox = { url: string; done: boolean };
/** The jobs still there, in the order they were chosen. An inbox job that was checked since is
 *  found again in My jobs by its link. `lost`: how many are in neither list any more. */
export function findPicked<A extends InMyJobs, I extends InInbox>(keys: readonly string[], apps: readonly A[], inbox: readonly I[]) {
  const found: ({ key: string; app: A; job?: undefined } | { key: string; job: I; app?: undefined })[] = [];
  let lost = 0;
  for (const key of keys) {
    const at = key.indexOf(":"), kind = key.slice(0, at), id = key.slice(at + 1);
    const job = kind === "inbox" ? inbox.find((j) => j.url === id && !j.done) : undefined;
    const app = kind === "job" ? apps.find((a) => a.n === id) : !job && id ? apps.find((a) => a.url === id) : undefined;
    const now = job ? inboxKey(job.url) : app ? jobKey(app.n) : "";
    if (!now) lost++;
    else if (!found.some((f) => f.key === now)) found.push(job ? { key: now, job } : { key: now, app: app! });
  }
  return { found: found.slice(0, MOST), lost };
}

/** undefined: still being read. "failed": it could not be read. null: there is none. */
type Reading<T> = T | undefined | null | "failed";
export type Side = {
  key: string; checked: boolean; score: number | null;
  location?: string; pay?: string;
  /** The closing date the job list itself gives. */
  closes?: string;
  report: Reading<{ advice: Advice; genuine: string; match: Match | null }>;
  asks: Reading<Requirements>;
};
export type Cell = { lines: string[]; quotes: string[]; /** false: nobody knows, or it isn't stated. */ known: boolean; tone?: string; /** The lines `tone` is for. Without it, the first one. */ toned?: string[] };
export type Row = { id: string; label: string; cells: Cell[]; /** Every job says the same here. */ same: boolean };
export type Part = { title: string; rows: Row[] };

const said = (lines: string[], quotes: string[] = [], tone?: string): Cell => ({ lines, quotes, known: true, ...(tone ? { tone } : {}) });
const not = (why: string): Cell => ({ lines: [why], quotes: [], known: false });
const WAIT = "Reading…", FAILED = "Couldn't be read";
const upper = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

type Report = Exclude<Side["report"], undefined | null | "failed">;
const fromReport = (f: (r: Report) => Cell) => (s: Side): Cell =>
  s.report === undefined ? not(WAIT) : s.report === "failed" ? not(FAILED)
    // Moved to My jobs without a check: there is a file, and nothing about the fit in it.
    : !s.report || (s.score == null && !s.report.advice.verdict && !s.report.match) ? not("Not checked yet") : f(s.report);

/** What a posting says about one topic. `own`: what the job list itself says about it. */
const fromPosting = (ids: string[], word: (x: Said) => string = (x) => x.label, own?: (s: Side) => string | undefined) => (s: Side): Cell => {
  const o = own?.(s), first = o ? [o] : [];
  const r = s.asks && s.asks !== "failed" ? s.asks : null;
  const hits = r?.says.filter((x) => ids.includes(x.id)) ?? [];
  if (first.length || hits.length) {
    const limits = hits.filter((x) => x.kind === "limits").map(word);
    return { ...said([...new Set([...first, ...hits.map(word)])], [...new Set(hits.map((x) => x.quote))], limits.length ? "var(--warn)" : undefined), ...(limits.length ? { toned: limits } : {}) };
  }
  return not(s.asks === undefined ? WAIT : s.asks === "failed" ? FAILED : r?.read ? "Not stated" : "Posting not read");
};

const ADVICE = { apply: "Apply", consider: "Think it over first", skip: "Skip it", research: "Find out more first" };
const listed = (xs: string[], most = 4) => (xs.length > most ? [...xs.slice(0, most), `and ${xs.length - most} more`] : xs);
const weight = (w: string) => (w ? ` (${w})` : "");

type Topic = { id: string; label: string; cell: (s: Side) => Cell; /** Left out when no job says anything. */ quiet?: boolean };
const PARTS: { title: string; topics: Topic[] }[] = [
  { title: "How well it fits you", topics: [
    { id: "fit", label: "Fit", cell: (s) => (s.score == null ? not("Not checked yet") : said([`${s.score} out of 5`, fitBand(s.score).label], [], fitBand(s.score).tone)) },
    { id: "advice", label: "The report's advice", cell: fromReport((r) => (r.advice.verdict ? said([ADVICE[r.advice.verdict]]) : not("No clear advice"))) },
    { id: "stops", label: "Reasons not to apply", quiet: true, cell: fromReport((r) => (r.advice.hardStops.length ? said(listed(r.advice.hardStops), [], "var(--bad)") : not("None named"))) },
    { id: "strong", label: "What you match", cell: fromReport((r) => (r.match ? said([`${r.match.strong} of ${r.match.total} points in full`, ...(r.match.partial.length ? [`${r.match.partial.length} in part`] : [])]) : not("Not listed in the report"))) },
    { id: "gaps", label: "What you're missing", cell: fromReport((r) => (!r.match ? not("Not listed in the report")
      : said(listed([...r.match.missing.map((x) => `${x.what}${weight(x.weight)}`), ...r.match.partial.map((x) => `Partly: ${x.what}${weight(x.weight)}`)]).concat(r.match.missing.length + r.match.partial.length ? [] : ["No gaps listed"])))) },
    { id: "genuine", label: "Posting check", cell: fromReport((r) => (r.genuine ? said([r.genuine]) : not("Not in the report"))) },
    { id: "permit", label: "Work permission", quiet: true, cell: fromReport((r) => (r.advice.workAuth ? said([upper(r.advice.workAuth.replace(/^Work permission: /, ""))]) : not("Not mentioned"))) },
  ] },
  { title: "Who can apply", topics: [
    { id: "who", label: "Students and freshers", cell: fromPosting(["no-freshers", "no-students", "fresher", "student", "final-year", "third-year", "intern", "batch"]) },
    { id: "years", label: "Experience", cell: fromPosting(["years", "years-2", "years-3", "years-soft"]) },
    { id: "degree", label: "Degree", cell: fromPosting(["degree"], (x) => x.label.replace(/^Degree: /, "")) },
    { id: "college", label: "College limits", cell: fromPosting(["college", "college-soft"]) },
  ] },
  { title: "The job", topics: [
    { id: "pay", label: "Pay", cell: fromPosting(["pay"], (x) => x.label.replace(/^Pay: /, ""), (s) => s.pay) },
    { id: "place", label: "Where you work", cell: fromPosting(["place"], (x) => (x.label.startsWith("Work: ") ? upper(x.label.slice(6)) : x.quote), (s) => s.location) },
    { id: "closes", label: "Apply by", cell: fromPosting(["closes"], (x) => x.label.replace(/^Apply by /, ""), (s) => s.closes) },
  ] },
];

const sameText = (a: Cell, b: Cell) => a.known === b.known && a.lines.join("\n").toLowerCase() === b.lines.join("\n").toLowerCase();

/** The whole table. A row still being read, or that couldn't be, never counts as "the same". */
export function compare(sides: readonly Side[]): Part[] {
  return PARTS.map(({ title, topics }) => ({
    title,
    rows: topics.map(({ id, label, cell, quiet }) => {
      const cells = sides.map(cell);
      const open = cells.some((c) => !c.known && (c.lines[0] === WAIT || c.lines[0] === FAILED));
      return { id, label, cells, quiet, same: !open && cells.length > 1 && cells.every((c) => sameText(c, cells[0])) };
    }).filter((r) => !r.quiet || r.cells.some((c) => c.known)).map(({ quiet: _, ...r }) => r),
  }));
}
