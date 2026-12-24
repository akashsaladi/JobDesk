// The jobs in the inbox that suit the person whose profile is open: their field, and their
// level. What they want is read once, kept for the next start, and read again when it changes.
import { useEffect, useMemo, useSyncExternalStore } from "react";
import { fieldOf, type Fits, type Wants } from "./field";
import { isHaveloc } from "./haveloc";
import { store, type InboxJob } from "./state";
import { readPrefs } from "./ui/profile/api";

const wants = new Map<string, Wants | null>();
const subs = new Set<() => void>();
const wantsOf = (person: string) => { if (!wants.has(person)) wants.set(person, store.get(`wants.${person}`, null)); return wants.get(person)!; };

/** What someone wants changed, or was read. */
export function setWants(person: string, p: Wants | undefined) {
  if (!Array.isArray(p?.roles)) return;
  const w = { roles: p.roles, titleWords: p.titleWords ?? [], jobTypes: p.jobTypes ?? [] };
  if (JSON.stringify(w) === JSON.stringify(wantsOf(person))) return;
  wants.set(person, w); store.set(`wants.${person}`, w);
  subs.forEach((f) => f());
}
const asked = new Map<string, Promise<void>>();
const read = (person: string) => {
  let p = asked.get(person);
  if (!p) asked.set(person, p = readPrefs(person).then((x) => setWants(person, x), () => { asked.delete(person); }));
  return p;
};

export const useWants = (person: string) => {
  const w = useSyncExternalStore((f) => { subs.add(f); return () => subs.delete(f); }, () => wantsOf(person));
  useEffect(() => { if (person) read(person); }, [person]);
  return w;
};
export function useFits(person: string): Fits {
  const w = useWants(person);
  return useMemo(() => (w ? fieldOf(w) : () => "yes"), [w]);
}
/** The same outside a screen. */
export const fitsOf = async (person: string): Promise<Fits> => { await read(person); const w = wantsOf(person); return w ? fieldOf(w) : () => "yes"; };

/** Campus jobs and postings saved by hand always show: someone chose them already. */
export const suits = (j: InboxJob, fits: Fits) => (isHaveloc(j.url) || j.url.startsWith("local:jds/") ? "yes" : fits(j.role));
