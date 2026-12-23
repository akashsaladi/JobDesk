// Tracker upkeep steps on the engine (see engine/tracker.mjs), and the deadline and
// old-application checks that My jobs and Home share.
import { useEffect, useState } from "react";
import { latex, type RunEvent } from "./engine";
import { onConnected } from "./phone";
import type { Application } from "./state";

export type Fit = { score: number; reason: string };
export type FitResult = { scores: Record<string, Fit>; roles: number; error: string | null };
export type Deadline = { num: number; company: string; role: string; closes: string; daysLeft?: number; daysOverdue?: number };
export type Closing = { today: string; closingSoon: Deadline[]; overdue: Deadline[] };
export type StaleRow = { num: number; company: string; role: string; date: string; referenceDate: string; ageDays: number; reason?: string };
export type Stale = { metadata: { days: number; candidates: number; closed: number; noteTag: string }; candidates: StaleRow[]; skipped: StaleRow[] };
export type SweepRow = { n: string | null; result: "active" | "expired" | "uncertain"; url: string; reason: string };
export type SweepEvent = { type: "sweep"; done: number; total: number };

/** Start a tracker step. Events (progress) arrive through onEvent. */
export const tracker = <T,>(person: string, op: string, args: Record<string, unknown> = {}, onEvent?: (e: RunEvent) => void) =>
  latex<T>(person, { action: "tracker", op, ...args }, onEvent);
export const trackerNow = async <T,>(person: string, op: string, args: Record<string, unknown> = {}) => (await tracker<T>(person, op, args)).done;

/** Days left in plain words. */
export function whenCloses(d: Deadline) {
  if (d.daysOverdue != null) return d.daysOverdue === 1 ? "Deadline was yesterday" : `Deadline passed ${d.daysOverdue} days ago`;
  if (d.daysLeft === 0) return "Closes today";
  if (d.daysLeft === 1) return "Closes tomorrow";
  return `Closes in ${d.daysLeft} days`;
}

export const STALE_DAYS = 60;

// One answer per person, reused until the tracker changes or 5 minutes pass.
type Upkeep = { closing: Closing | null; stale: Stale | null };
const cache = new Map<string, { sig: string; at: number; p: Promise<Upkeep> }>();
const sigOf = (apps: Application[]) => apps.map((a) => `${a.n}:${a.status}:${a.notes.length}`).join(",");

export function forgetUpkeep(person: string) { cache.delete(person); }

function readUpkeep(person: string, apps: Application[]) {
  const sig = sigOf(apps);
  const hit = cache.get(person);
  if (hit && hit.sig === sig && Date.now() - hit.at < 5 * 60_000) return hit.p;
  const p = (async () => {
    // A failed read is not an answer: ask again the next time.
    const no = () => { if (cache.get(person)?.p === p) cache.delete(person); return null; };
    const closing = apps.some((a) => a.status === "Evaluated") ? await trackerNow<Closing>(person, "closing", { within: 7 }).catch(no) : null;
    const stale = apps.some((a) => a.status === "Applied") ? await trackerNow<Stale>(person, "stale", { days: STALE_DAYS }).catch(no) : null;
    return { closing, stale };
  })();
  cache.set(person, { sig, at: Date.now(), p });
  return p;
}

/** Deadlines coming up and applications with no reply for a long time. */
export function useUpkeep(person: string, apps: Application[], ready: boolean) {
  const [u, setU] = useState<Upkeep>({ closing: null, stale: null });
  const sig = sigOf(apps);
  useEffect(() => {
    if (!ready || !person) return;
    let live = true;
    const read = () => readUpkeep(person, apps).then((r) => { if (live) setU(r); });
    read();
    const off = onConnected(read);
    return () => { live = false; off(); };
  }, [person, sig, ready]); // eslint-disable-line react-hooks/exhaustive-deps
  return u;
}
