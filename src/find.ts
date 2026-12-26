// Finding jobs: typed calls to the engine's find steps (engine/find.mjs).
import { latex, latexNow } from "./engine";

/** What a scan of public job sites looks for (career-ops' explore filters). */
export type SearchWords = {
  positive: string[]; negative: string[]; allow: string[]; block: string[]; blockHard: string[]; alwaysAllow: string[];
  sinceDays: number; ats: string[]; limitPerAts: number;
};
/** `scannable`: whether a scan can read it. Left out while that isn't known. */
export type Followed = { index: number; name: string; url: string; provider: string; on: boolean; scannable?: boolean };
export type BoardId = "internshala" | "instahyre" | "wellfound";
export type FollowList = {
  mapOn: boolean;
  file: string; missing: boolean; companies: Followed[]; boards: Followed[];
  india: Record<BoardId, { name: string; present: boolean; on: boolean }>;
};
export type LookupHit = { name: string; url: string; ats: string; jobs: number | null; provider?: string };
/** `employers`: how many the whole directory has. `picks`: good places to start, on its first page only. */
export type Directory = { total: number; hits: LookupHit[]; employers?: number; picks?: { group: string; hits: LookupHit[] }[] };
export type ScanResult = {
  map?: { state: string; found: number; reason?: string; new_companies: { company: string; offers: number }[] };
  stopped?: boolean; scanned: number; found: number; filtered: number; duplicates: number;
  added: number; addedUrls: string[]; failed: string[]; skipped: number;
  breakdown?: { title: number; location: number; date: number };
  partial?: string[];
};
export type ScanEvent =
  | { kind: "start"; total: number } | { kind: "progress"; done: number; total: number }
  | { kind: "company"; name: string } | { kind: "step"; label: string };

export const searchWords = (person: string) => latexNow<{ filters: SearchWords; seededFrom: string[] }>(person, { action: "find-search" });
/** `check` waits until every entry says whether it can be scanned; the first time takes a few seconds. */
export const followList = (person: string, check = false) => latexNow<FollowList>(person, { action: "find-list", ...(check ? { check } : {}) });
export const setMap = (person: string, on: boolean) => latexNow<FollowList>(person, { action: "find-map", on });
export const directory = (person: string, query: string, companies: string[], offset: number) =>
  latexNow<Directory>(person, { action: "find-directory", query, companies, offset });
export const lookupCompany = (person: string, query: string) => latexNow<{ kind: "name" | "link"; name: string; hits: LookupHit[] }>(person, { action: "find-lookup", query });
export const addCompany = (person: string, name: string, url: string, provider?: string) =>
  latexNow<FollowList & { already?: boolean }>(person, { action: "find-add", name, url, ...(provider ? { provider } : {}) });
export const setFollowed = (person: string, list: "tracked_companies" | "job_boards", f: Followed, on: boolean) =>
  latexNow<FollowList>(person, { action: "find-toggle", list, index: f.index, name: f.name, on });
export const unfollow = (person: string, list: "tracked_companies" | "job_boards", f: Followed) =>
  latexNow<FollowList>(person, { action: "find-remove", list, index: f.index, name: f.name });
export const setBoard = (person: string, id: BoardId, on: boolean) => latexNow<FollowList>(person, { action: "find-board", id, on });
export const readJdFile = (person: string, name: string, base64: string) =>
  latexNow<{ ok: true; text: string } | { ok: false; error: string }>(person, { action: "find-read-jd", name, base64 });

/** Scan the companies and job sites a person follows. New jobs go straight to their inbox. */
export const scanFollowed = (person: string, since: number, onEvent: (e: ScanEvent) => void) =>
  latex<ScanResult>(person, { action: "find-scan", since }, onEvent as never);

/** A list typed as "a, b; c" or one per line. */
export const words = (s: string) => [...new Set(s.split(/[,;\n]/).map((x) => x.trim()).filter(Boolean))];
