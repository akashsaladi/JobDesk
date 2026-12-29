// What postings say about who can apply, and the student list made from it. The reading is done
// by the engine (engine/requirements.mjs); here it is only sorted and put into words.
// Nothing here says that someone can apply: it shows what is written, and what isn't known.
import type { InboxJob } from "./state";

export type Said = {
  id: string; label: string; quote: string; from: "title" | "posting";
  /** open: it welcomes them. asks: it asks for something. limits: it leaves some people out. facts: pay, place, closing date. */
  kind: "open" | "asks" | "limits" | "facts";
  /** false: a preference, or there is another way to meet it. */
  firm?: boolean; min?: number; max?: number | null; years?: number[]; colleges?: string[];
};
export type Requirements = {
  read: boolean; source: "saved" | "read" | "report" | null; at: string | null;
  says: Said[]; unknown: string[]; early: "says" | "asks" | "silent" | "unread";
};
export type Level = "any" | "fresher" | "final" | "third" | "intern";
export const LEVELS: [Level, string][] = [["any", "All students"], ["final", "Final year"], ["third", "Third-year internships"], ["intern", "Internships"], ["fresher", "Freshers"]];

const has = (r: Requirements, ...ids: string[]) => r.says.some((s) => ids.includes(s.id));

/**
 * Where a job goes in the student list.
 *   yes: its title or posting says so. maybe: it doesn't say, or nobody has read it.
 *   no: it asks for experience, or names other students only.
 */
export function studentFit(r: Requirements | undefined, level: Level): "yes" | "maybe" | "no" {
  if (!r) return "maybe";
  const intern = has(r, "intern"), final = has(r, "final-year"), third = has(r, "third-year");
  if (level === "intern") return intern ? "yes" : r.early === "asks" ? "no" : r.read ? "no" : "maybe";
  if (r.early === "asks") return "no";
  if (level === "final") return final ? "yes" : third || has(r, "no-students") ? "no" : "maybe";
  if (level === "third") return third ? "yes" : final || has(r, "no-students") ? "no" : intern ? "maybe" : r.read ? "no" : "maybe";
  if (level === "fresher") return has(r, "fresher") || r.says.some((s) => s.id === "years" && s.min === 0) ? "yes" : "maybe";
  return r.early === "says" ? "yes" : "maybe";
}

const ORDER = { limits: 0, asks: 1, open: 2, facts: 3 };
/** The few tags a row shows: what leaves people out first. The rest is in its details. */
export function tagsOf(r: Requirements | undefined, most = 3) {
  const all = [...(r?.says ?? [])].filter((s) => s.id !== "degree" && s.id !== "pay" && s.id !== "place").sort((a, b) => ORDER[a.kind] - ORDER[b.kind]);
  return { tags: all.slice(0, most), more: Math.max(0, all.length - most) + (r?.says.filter((s) => ["degree", "pay", "place"].includes(s.id)).length ?? 0) };
}

/** Can Job Desk ask this job's site for the posting? Sign-in sites and saved files are left alone. */
export const canRead = (url: string) => /^https:\/\//i.test(url) && !/(?:^|\.)(?:linkedin|haveloc)\.[a-z]+$/i.test(hostOf(url));
const hostOf = (u: string) => { try { return new URL(u).hostname; } catch { return ""; } };

const flat = (s: string) => s.toLowerCase().normalize("NFKD").replace(/[^\p{L}\p{N}+#]+/gu, " ").trim();
export type Group = { job: InboxJob; others: InboxJob[] };
/** The same role at the same company, listed more than once (other cities, or posted again), as one
 *  row. No posting is dropped: the others open under it. Keeps the order it is given. */
export function groupSame(jobs: InboxJob[]): Group[] {
  const by = new Map<string, Group>(), out: Group[] = [];
  for (const job of jobs) {
    const company = flat(job.company), role = flat(job.role);
    const key = company && role ? `${company}|${role}` : job.url;
    const g = by.get(key);
    if (g) g.others.push(job); else { const n = { job, others: [] }; by.set(key, n); out.push(n); }
  }
  return out;
}

export type Followed = { on: boolean; provider?: string };
const plural = (n: number, one: string, many: string) => `${n.toLocaleString("en-IN")} ${n === 1 ? one : many}`;
/** The one way to say how many places a scan reads, used on the page and in the company list. */
export function countSources(companies: Followed[], boards: Followed[]) {
  const c = companies.filter((x) => x.on).length, b = boards.filter((x) => x.on).length;
  return { companies: c, boards: b, text: `${plural(c, "company", "companies")}${b ? ` and ${plural(b, "job site", "job sites")}` : ""}` };
}
