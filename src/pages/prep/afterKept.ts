// What a prep tab keeps while the person is somewhere else: a half-written form, or an
// AI answer that came back in the meantime. Every screen that shows it hears of a change.
import { useCallback, useSyncExternalStore } from "react";
import { store } from "../../state";

const values = new Map<string, unknown>();
const subs = new Set<() => void>();
const hear = (f: () => void) => { subs.add(f); return () => { subs.delete(f); }; };

/** A key that starts with "now." lasts until the app closes. The others are saved. */
const saved = (key: string) => !key.startsWith("now.");

export function keptGet<T>(key: string, start: T): T {
  if (!values.has(key)) values.set(key, saved(key) ? store.get<T>(key, start) : start);
  return values.get(key) as T;
}
export function keptSet<T>(key: string, value: T) {
  values.set(key, value);
  if (saved(key)) store.set(key, value);
  subs.forEach((f) => f());
}
export function useKept<T>(key: string, start: T): [T, (v: T) => void] {
  const value = useSyncExternalStore(hear, () => keptGet(key, start));
  const set = useCallback((v: T) => keptSet(key, v), [key]);
  return [value, set];
}
