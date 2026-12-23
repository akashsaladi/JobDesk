// Drafts for one job (engine/modes.mjs and career-ops' answers route). A draft keeps
// running when its panel closes, so its state lives here, not in the panel.
import { useSyncExternalStore } from "react";
import { latex, latexNow, run } from "../../engine";
import { cliId } from "../../runs";
import { notify } from "../../ui/notify";
import { modKey } from "../../os";

export type DraftKind = "answers" | "email" | "contacto" | "ideas" | "titles";
export type TextKind = Exclude<DraftKind, "answers">;
export type Question = { question: string; answer: string; maxWords?: number };

export const KINDS: { kind: DraftKind; icon: string; title: string; desc: string }[] = [
  { kind: "answers", icon: "list", title: "Answers to form questions", desc: "Paste the questions from the application form and get a draft answer for each." },
  { kind: "email", icon: "mail", title: "Email to a recruiter", desc: "An email to send with your resume, ask for a referral, or reach out cold." },
  { kind: "contacto", icon: "chat", title: "LinkedIn message", desc: "Finds someone on the team to write to and drafts a short connection message." },
  { kind: "ideas", icon: "bulb", title: "Projects to close the gaps", desc: "Small projects and courses for the skills this job asks for that your resume doesn't show yet." },
  { kind: "titles", icon: "target", title: "Similar job titles", desc: "Other titles the same kind of job is posted under, to widen your search." },
];
export const kindInfo = (k: DraftKind) => KINDS.find((x) => x.kind === k)!;

export const EMAIL_VARIANTS: [string, string][] = [
  ["hr_application", "Apply with my resume"],
  ["referral_request", "Ask someone for a referral"],
  ["cold_application", "Reach out without a posted job"],
  ["process_stuck", "Their form or test link is broken"],
  ["confirmed_time_noshow", "They missed a call we had set"],
];

export type Live = {
  running: boolean; step?: string; error?: string;
  /** A finished text draft: the message to send (email, LinkedIn) or the whole draft, and the AI's notes. */
  text?: { body: string; notes: string | null; at: number };
  /** A finished answers run. */
  answers?: { questions: Question[]; drafted: number; at: number };
  cancel?: () => void;
};

const live = new Map<string, Live>();
const subs = new Set<() => void>();
const set = (key: string, v: Live) => { live.set(key, v); subs.forEach((f) => f()); };
const IDLE: Live = { running: false };
export const keyOf = (person: string, report: string, kind: DraftKind) => `${person}|${report}|${kind}`;
const subscribe = (f: () => void) => { subs.add(f); return () => { subs.delete(f); }; };
export const useLive = (key: string) => useSyncExternalStore(subscribe, () => live.get(key) ?? IDLE);
export const clearResult = (key: string) => { const v = live.get(key); if (v && !v.running) set(key, IDLE); };

// Someone asked (from a notification) to see a finished draft.
let openAsk: { person: string; report: string; kind: DraftKind } | null = null;
let askSeq = 0;
/** Changes when a notification asks to open a draft, so the job page can react even if it is already showing. */
export const useOpenAsk = () => useSyncExternalStore(subscribe, () => askSeq);
export const takeOpenAsk = (person: string, report: string) => {
  if (openAsk?.person !== person || openAsk.report !== report) return null;
  const k = openAsk.kind; openAsk = null; return k;
};

type Job = { person: string; report: string; n: string; company: string; role: string; go: (n: string) => void; isOpen: () => boolean };
function finished(job: Job, kind: DraftKind) {
  if (job.isOpen()) return;
  notify({ type: "ok", dur: 9000, title: `Draft ready for ${job.company}`, desc: `${kindInfo(kind).title}. Open it to copy, change or save it.`,
    actions: [{ label: "Show", primary: true, run: () => { openAsk = { person: job.person, report: job.report, kind }; askSeq++; subs.forEach((f) => f()); job.go(job.n); } }] });
}
function failed(job: Job, key: string, kind: DraftKind, msg: string, stopped: boolean) {
  set(key, { running: false, error: stopped ? undefined : msg });
  if (!stopped && !job.isOpen()) notify({ type: "error", title: `Could not draft the ${kindInfo(kind).title.toLowerCase()}`, desc: msg });
}

/** Splits a saved or fresh draft into the text to send and the AI's notes. */
const NOTES = "\n\n---\n\n## Notes\n\n";
export const joinDraft = (body: string, notes: string | null) => (notes ? body.trim() + NOTES + notes.trim() : body.trim());
export function splitDraft(text: string) {
  const i = text.indexOf(NOTES);
  return i < 0 ? { body: text, notes: null } : { body: text.slice(0, i), notes: text.slice(i + NOTES.length) };
}

/** Runs one career-ops mode for the job (engine/modes.mjs). */
export async function draftText(job: Job, kind: TextKind, opts: { note?: string; variant?: string }) {
  const key = keyOf(job.person, job.report, kind);
  if (live.get(key)?.running) return;
  let stopped = false;
  set(key, { running: true, step: "Starting…" });
  try {
    const h = await latex<{ text: string; message: string | null }>(job.person,
      { action: "mode", mode: kind, report: job.report, company: job.company, role: job.role, cli: cliId(), ...opts },
      (e) => { if (e.type === "status") set(key, { ...(live.get(key) ?? IDLE), step: e.label }); });
    set(key, { running: true, step: live.get(key)?.step, cancel: () => { stopped = true; h.cancel(); } });
    const r = await h.done;
    set(key, { running: false, text: r.message ? { body: r.message, notes: r.text, at: Date.now() } : { body: r.text, notes: null, at: Date.now() } });
    finished(job, kind);
  } catch (e) {
    failed(job, key, kind, e instanceof Error ? e.message : String(e), stopped);
  }
}

/** Drafts the blank answers through career-ops' answers route, which also keeps them on the job's report. */
export async function draftAnswers(job: Job, questions: Question[]) {
  const key = keyOf(job.person, job.report, "answers");
  if (live.get(key)?.running) return;
  let stopped = false;
  set(key, { running: true, step: "Drafting answers from your resume and this job." });
  try {
    const h = await run(job.person, "answers", { n: job.report, questions: questions.map(({ question, answer }) => ({ question, answer })), draft: true, cliId: cliId() }, () => {});
    set(key, { running: true, step: live.get(key)?.step, cancel: () => { stopped = true; h.cancel(); } });
    const r = await h.done;
    if (stopped) throw new Error("Stopped.");
    if (r.status >= 400 || !r.json?.ok) throw new Error(r.json?.error ?? "The answers could not be drafted.");
    set(key, { running: false, answers: { questions: r.json.questions as Question[], drafted: r.json.drafted ?? 0, at: Date.now() } });
    finished(job, "answers");
  } catch (e) {
    failed(job, key, "answers", e instanceof Error ? e.message : String(e), stopped);
  }
}

export const saveText = (person: string, report: string, mode: TextKind, text: string) =>
  latexNow<{ file: string; mtime: number }>(person, { action: "mode", op: "save", mode, report, text });
export const readText = (person: string, report: string, mode: TextKind) =>
  latexNow<{ file: string; text: string; mtime: number } | null>(person, { action: "mode", op: "read", mode, report });
export const listSaved = (person: string, report: string) =>
  latexNow<Partial<Record<TextKind, { file: string; mtime: number }>>>(person, { action: "mode", op: "list", report });

/** career-ops' own rules for splitting pasted questions and reading a stated word limit (web/src/lib/apply/questions.mjs). */
export function splitQuestions(text: string) {
  const raw = text.replace(/\r\n/g, "\n").trim();
  if (!raw) return [];
  const parts = raw.includes("\n\n") ? raw.split(/\n{2,}/) : raw.split("\n");
  return parts.map((p) => p.replace(/^\s*(?:[-*•]|\d+[.)])\s*/, "").replace(/\s+/g, " ").trim()).filter(Boolean);
}
export function wordCap(text: string) {
  const hit = text.match(/(?:under|below|max(?:imum)?(?:\s+of)?|no more than|fewer than|less than|within)\s+(\d{2,4})\s*words/i)
    || text.match(/(\d{2,4})\s*words\s*(?:or\s*(?:fewer|less)|max(?:imum)?)/i);
  const n = hit ? parseInt(hit[1], 10) : NaN;
  return Number.isFinite(n) && n > 0 && n <= 5000 ? n : undefined;
}
export const words = (s: string) => (s.trim() ? s.trim().split(/\s+/).length : 0);

export async function copy(text: string) {
  try { await navigator.clipboard.writeText(text); notify({ type: "ok", title: "Copied", dur: 1800 }); }
  catch { notify({ type: "error", title: "Could not copy", desc: `Select the text and press ${modKey}+C instead.` }); }
}

export const ago = (t: number) => {
  const m = Math.round((Date.now() - t) / 60000);
  if (m < 1) return "just now";
  if (m < 60) return `${m} min ago`;
  const d = new Date(t);
  return Date.now() - t < 86_400_000 ? `at ${d.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })}` : `on ${d.toLocaleDateString()}`;
};

export type { Job as DraftJob };
