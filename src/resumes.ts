// Which resume a job uses, what each resume was used for, and the cards on the shelf.
// Plain functions over the answer of the engine's "resumes" action. The engine picks a
// job's resume by the same rules, so assisted apply attaches the one the screens show.
import type { Application } from "./state";

export type ResumeType = "LaTeX" | "Web page";
export type Template = { id: string; name: string; type: ResumeType; about: string; own: boolean };
/** `latex`: a TeX engine is installed on the computer. */
export type Templates = { default: string; latex: boolean; templates: Template[] };
/** `same` is a fingerprint of what the resume says; `reports` are the jobs it was made for. */
export type Resume = {
  name: string; pdf: string | null; tex: string | null; html: string | null;
  type: ResumeType; template: string | null; mtime: number; same: string; reports: string[];
  /** Put away on the shelf. The file stays where it is, and jobs go on using it. */
  archived?: boolean;
  /** Started by the person in the LaTeX editor, not made from their profile. */
  own?: boolean;
  /** The person's own word for its card on the shelf. */
  label?: string;
};
/** `content`: the words are kept, so the resume can be laid out again without the AI.
 *  `sent.resume`: "" when nobody knows which one went out, "... (deleted)" when it is gone. */
export type JobUse = { resume?: string; sent?: { resume: string; at: number }; content?: boolean };
export type Resumes = { items: Resume[]; jobs: Record<string, JobUse> };
/** What these functions need to know of a job. */
export type JobRow = Pick<Application, "company" | "role" | "status" | "report"> & { pdf?: string };

export const fileSafe = (s: string) => s.normalize("NFKD").replace(/[^\w\s-]/g, "").trim().replace(/\s+/g, "_");
/** The file name of a resume made for a job: Full_Name_Company_Role_Resume. */
export const resumeName = (person: string, company: string, role: string) => fileSafe(`${person} ${company} ${role} Resume`).slice(0, 110);
export const reportNum = (a: { report: string }) => /\[(\d+)\]/.exec(a.report || "")?.[1] ?? null;
/** The report number the way resumes.json writes it: "1", never "001". */
export const reportKey = (a: { report: string }) => { const n = reportNum(a); return n && String(Number(n)); };
export const hasPdf = (a: { pdf?: string }) => /✅/.test(a.pdf || "");

const SENT = ["Applied", "Responded", "Assessment", "Interview", "Offer", "Hired", "Rejected"];
const useOf = (r: Resumes, a: JobRow): JobUse => r.jobs[reportKey(a) ?? ""] ?? {};
const byName = (r: Resumes, name?: string) => (name ? r.items.find((i) => i.name === name) ?? null : null);
const madeFor = (i: Resume, k: string | null) => !!k && i.reports.some((n) => String(Number(n)) === k);
const newest = (list: Resume[]) => list.reduce<Resume | null>((a, b) => (a && a.mtime >= b.mtime ? a : b), null);

export const isSent = (r: Resumes, a: JobRow) => SENT.includes(a.status) || (!!useOf(r, a).sent && a.status !== "Evaluated");
/** A web page made before templates could be chosen: the first draft of a job's resume. */
export const isOldDraft = (i: Resume) => i.type === "Web page" && !i.template;
export const mainResume = (r: Resumes, person: string) => byName(r, person);

/** Whether `i` has this job's file name. "C++ Developer" and "C# Developer" at one company get
 *  the same name, so one that was made only for the other of the two doesn't count. */
const namedFor = (i: Resume, a: JobRow, person: string, jobs: JobRow[]) => {
  const name = resumeName(person, a.company, a.role);
  return i.name === name && (madeFor(i, reportKey(a)) || !jobs.some((x) => madeFor(i, reportKey(x)) && resumeName(person, x.company, x.role) === name));
};

/** The resume a job has of its own (picked for it, or made for it). Null: it uses the main one. */
export function ownResume(r: Resumes, a: JobRow, person: string, jobs: JobRow[]): Resume | null {
  const k = reportKey(a);
  return byName(r, useOf(r, a).resume) ?? r.items.find((i) => namedFor(i, a, person, jobs)) ?? newest(r.items.filter((i) => madeFor(i, k)));
}
export const resumeFor = (r: Resumes, a: JobRow, person: string, jobs: JobRow[]) => ownResume(r, a, person, jobs) ?? mainResume(r, person);

/** Whether `i` was made for this very job, not borrowed from another one. */
export const madeForJob = (i: Resume, a: JobRow, person: string, jobs: JobRow[]) =>
  namedFor(i, a, person, jobs) || (i.name !== person && i.reports.length === 1 && madeFor(i, reportKey(a)));

/** What an application went out with. "gone": that resume is not here any more. Null: nothing
 *  was sent, or nobody knows with what. */
export function sentWith(r: Resumes, a: JobRow, person: string, jobs: JobRow[]): Resume | "gone" | null {
  if (!isSent(r, a)) return null;
  const s = useOf(r, a).sent;
  if (s) return s.resume ? byName(r, s.resume) ?? "gone" : null;
  // From before this was written down. A job marked as having a PDF had a resume of its own,
  // so with no such file left it can't be put down to the main one.
  return ownResume(r, a, person, jobs) ?? (hasPdf(a) ? "gone" : mainResume(r, person));
}

/**
 * One card on the shelf: a resume and every file that says the same.
 * `sent`: applications that went out with it. `waiting`: jobs that use it and weren't sent with
 * it. `was`: jobs it was made for that use another one now (only when nothing uses it).
 * `older`: first drafts it took the place of. They have no card, and go when it goes.
 * `archived`: every one of its files is in the archive.
 */
export type Group<J extends JobRow = JobRow> = { item: Resume; items: Resume[]; main: boolean; archived: boolean; sent: J[]; waiting: J[]; was: J[]; older: Resume[] };

export function shelfOf<J extends JobRow>(r: Resumes, jobs: J[], person: string): { groups: Group<J>[]; gone: J[] } {
  const sent = new Map<string, J[]>(), waiting = new Map<string, J[]>(), older = new Map<string, Resume[]>();
  const add = <T,>(m: Map<string, T[]>, k: string, v: T) => { m.set(k, [...(m.get(k) ?? []), v]); };
  const gone: J[] = [];
  const own = new Map(jobs.map((a) => [a, ownResume(r, a, person, jobs)]));
  for (const a of jobs) {
    const went = sentWith(r, a, person, jobs), now = own.get(a);
    if (went === "gone") gone.push(a);
    else if (went) add(sent, went.name, a);
    if (now && now !== went) add(waiting, now.name, a);
  }
  const jobsOf = (i: Resume) => jobs.filter((a) => madeFor(i, reportKey(a)) || namedFor(i, a, person, jobs));
  const cards = new Map<string, Resume[]>();
  for (const i of r.items) {
    const used = sent.has(i.name) || waiting.has(i.name);
    // A deliberately archived draft must survive deletion of its replacement.
    const by = !used && !i.archived && isOldDraft(i) ? jobsOf(i).find((a) => { const o = own.get(a); return o && madeForJob(o, a, person, jobs); }) : undefined;
    if (by) add(older, own.get(by)!.name, i);
    else add(cards, i.same || i.name, i);
  }
  const order = new Map(jobs.map((a, n) => [a, n]));
  const sorted = (list: J[]) => [...new Set(list)].sort((a, b) => order.get(a)! - order.get(b)!);
  const groups = [...cards.values()].map((items): Group<J> => {
    const main = items.find((i) => i.name === person);
    const of = (m: Map<string, J[]>) => sorted(items.flatMap((i) => m.get(i.name) ?? []));
    const out = of(sent), rest = of(waiting).filter((a) => !out.includes(a));
    return {
      item: main ?? newest(items.filter((i) => i.pdf && !i.archived)) ?? newest(items.filter((i) => i.pdf)) ?? newest(items)!,
      items, main: !!main, archived: items.every((i) => i.archived), sent: out, waiting: rest,
      was: main || out.length || rest.length ? [] : sorted(items.flatMap(jobsOf)),
      older: items.flatMap((i) => older.get(i.name) ?? []),
    };
  });
  return { groups: groups.sort((a, b) => Number(b.main) - Number(a.main) || b.item.mtime - a.item.mtime), gone };
}

/** Every file of a card, for deleting it. */
export const filesOf = (g: Group) => [...g.items, ...g.older].flatMap((i) => [i.pdf, i.tex, i.html]).filter((f): f is string => !!f);

/** Other jobs that use the very same file as this one. */
export const othersUsing = <J extends JobRow>(r: Resumes, i: Resume, jobs: J[], a: J, person: string) =>
  jobs.filter((x) => x !== a && (ownResume(r, x, person, jobs)?.name === i.name || sentWith(r, x, person, jobs) === i));

const lower = (s: string) => s.toLowerCase();
const free = (base: string, taken: Set<string>) => { for (let n = 1; ; n++) { const name = n === 1 ? base : `${base}_${n}`; if (!taken.has(lower(name))) return name; } };
/** The name for a job's new resume. One that was sent, that another job uses, or that is in the
 *  archive stays as it is: the new one gets the next free name. */
export function newName(r: Resumes, jobs: JobRow[], a: JobRow, person: string) {
  // Only the resume this job has now may be replaced, and only while nothing else needs it.
  const now = ownResume(r, a, person, jobs);
  const keep = (i: Resume) => i !== now || i.archived || jobs.some((x) => sentWith(r, x, person, jobs) === i || (x !== a && ownResume(r, x, person, jobs) === i));
  return free(resumeName(person, a.company, a.role), new Set([person, ...r.items.filter(keep).map((i) => i.name)].map(lower)));
}
/** The name for a copy: never one that is on disk already. */
export const copyName = (r: Resumes, a: JobRow, person: string) => free(resumeName(person, a.company, a.role), new Set([person, ...r.items.map((i) => i.name)].map(lower)));

/* ===== In words ===== */
/** A job by its company, with the role when the list has that company twice. */
export const labelsOf = (jobs: JobRow[]) => jobs.map((a) => (jobs.filter((x) => x.company === a.company).length > 1 ? `${a.company} (${a.role})` : a.company));
export const listOf = (names: string[]) => (names.length < 2 ? names.join("") : `${names.slice(0, -1).join(", ")} and ${names.at(-1)}`);
export const times = (n: number) => (n === 1 ? "once" : `${n} times`);
/** "Simple · LaTeX", or only the type when it is not known which template made it. */
export const lookOf = (i: Resume, templates?: Template[]) => { const t = i.template && templates?.find((x) => x.id === i.template)?.name; return t ? `${t} · ${i.type}` : i.type; };
/** What to call a resume in a list: the job it was made for says more than its file name. */
export function titleOf<J extends JobRow>(g: Group<J>, jobs: J[], person: string) {
  if (g.main) return "Main resume";
  const a = jobs.find((x) => namedFor(g.item, x, person, jobs)) ?? jobs.find((x) => madeForJob(g.item, x, person, jobs));
  return a ? `${a.company} · ${a.role}` : `${g.item.name}.pdf`;
}
