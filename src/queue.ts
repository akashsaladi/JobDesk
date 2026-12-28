// The shortlist (inbox jobs picked to check) and "check all shortlisted":
// the normal fit check, run on one job at a time so the AI plan isn't flooded.
import { useSyncExternalStore } from "react";
import { startRun, runEnded, useRuns, type Run } from "./runs";
import { store } from "./state";
import type { NoteAction } from "./ui/notify";
import { fitInput, fitExtra, doneInInbox } from "./haveloc";

export type ShortJob = { url: string; company: string; role: string };
/** `gate`: why a stopped one ended before a score. Without it, someone pressed Stop or it never started. */
export type QueueItem = ShortJob & { state: "waiting" | "running" | "done" | "failed" | "stopped"; gate?: string };
export type Queue = { person: string; items: QueueItem[]; running: boolean; stopping: boolean; runId?: number; why?: string };

let lists: Record<string, ShortJob[]> = {};
let queue: Queue | null = null;
const subs = new Set<() => void>();
let snap: { lists: Record<string, ShortJob[]>; queue: Queue | null } = { lists, queue };
const emit = () => { snap = { lists, queue }; subs.forEach((f) => f()); };
const subscribe = (f: () => void) => { subs.add(f); return () => { subs.delete(f); }; };
const useStore = () => useSyncExternalStore(subscribe, () => snap);

function listOf(person: string) {
  if (!lists[person]) lists = { ...lists, [person]: store.get<ShortJob[]>(`shortlist.${person}`, []) };
  return lists[person];
}
function setList(person: string, next: ShortJob[]) {
  lists = { ...lists, [person]: next };
  store.set(`shortlist.${person}`, next);
  emit();
}

export function useShortlist(person: string) {
  useStore();
  return listOf(person);
}
export function toggleShort(person: string, j: ShortJob) {
  const cur = listOf(person);
  setList(person, cur.some((x) => x.url === j.url) ? cur.filter((x) => x.url !== j.url) : [...cur, { url: j.url, company: j.company, role: j.role }]);
}
export function addShort(person: string, jobs: ShortJob[]) {
  const cur = listOf(person);
  const have = new Set(cur.map((x) => x.url));
  setList(person, [...cur, ...jobs.filter((j) => !have.has(j.url)).map((j) => ({ url: j.url, company: j.company, role: j.role }))]);
}
export function dropShort(person: string, urls: string[]) {
  const gone = new Set(urls);
  setList(person, listOf(person).filter((x) => !gone.has(x.url)));
}

export function useQueue(person: string) {
  const s = useStore();
  useRuns(); // re-render as the current run moves on
  return s.queue?.person === person ? s.queue : null;
}

const patch = (p: Partial<Queue>) => { if (queue) { queue = { ...queue, ...p }; emit(); } };
const setItem = (i: number, state: QueueItem["state"], gate?: string) => patch({ items: queue!.items.map((x, k) => (k === i ? { ...x, state, gate } : x)) });

/** What the finished queue says about checks that stopped before a score. */
function gatedNote(items: QueueItem[]) {
  const n = items.filter((x) => x.gate).length;
  if (!n) return undefined;
  const rest = items.some((x) => x.state === "done") ? " The checked ones are in My jobs now, with a fit score." : "";
  return `${n === 1 ? "1 check stopped before scoring, so that job is" : `${n} checks stopped before scoring, so those jobs are`} still on your shortlist. The bell's list says why.${rest}`;
}

const HOLD = "Two checks in a row failed, so the rest are on hold. Look at the last error, then press Check all shortlisted again.";

/**
 * Check each job in turn. A job that checks fine leaves the shortlist (it is in
 * My jobs now). Two failures in a row pause the queue: the next ones would likely
 * fail the same way (no connection, plan limit reached). A check that stops on purpose
 * before a score is not a failure, and its job stays on the shortlist.
 */
export async function startQueue(person: string, jobs: ShortJob[], o: { onDone: () => void; actions: (r: Run) => NoteAction[] }) {
  if (queue?.running || !jobs.length) return;
  queue = { person, items: jobs.map((j) => ({ ...j, state: "waiting" })), running: true, stopping: false };
  emit();
  let fails = 0;
  for (;;) {
    const i = queue.items.findIndex((x) => x.state === "waiting");
    if (i < 0 || queue.stopping) break;
    const job = queue.items[i];
    setItem(i, "running");
    const input = await fitInput(person, job.url, job.company);
    // Its posting could not be read, and a note said why.
    if (input == null) { setItem(i, "failed"); if (++fails >= 2) { patch({ why: HOLD }); break; } continue; }
    if (queue.stopping) { setItem(i, "stopped"); break; }
    const id = startRun({ person, kind: "evaluate", input, extra: fitExtra(job.url), label: job.company, onDone: o.onDone, actions: o.actions });
    patch({ runId: id });
    const r = await runEnded(id);
    const state = r?.state === "done" ? "done" : r?.state === "stopped" ? "stopped" : "failed";
    setItem(i, state, state === "stopped" ? r?.gate : undefined);
    if (r?.gate && state === "stopped") fails = 0; // the AI answered, so the next one can work
    if (state === "done") { fails = 0; dropShort(person, [job.url]); await doneInInbox(person, job.url, r?.reportN); }
    if (state === "failed" && ++fails >= 2) { patch({ why: HOLD }); break; }
  }
  const why = [queue.why, gatedNote(queue.items)].filter(Boolean).join(" ") || undefined;
  patch({ why, items: queue.items.map((x) => (x.state === "waiting" ? { ...x, state: "stopped" } : x)), running: false, stopping: false, runId: undefined });
}

/** Stop now: the job being checked is stopped too, and the rest stay on the shortlist. */
export function stopQueue(runs: Run[]) {
  if (!queue?.running) return;
  patch({ stopping: true });
  runs.find((r) => r.id === queue!.runId)?.cancel?.();
}
export function clearQueue() { if (queue && !queue.running) { queue = null; emit(); } }
