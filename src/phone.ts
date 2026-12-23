// Job Desk on a phone: finding the computer again, changes made without it, and the
// copy of someone's jobs that is saved for later. Nothing here runs on a computer.
import { useSyncExternalStore } from "react";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { callNow, dropPending, lib, latexNow, type TexFile } from "./engine";
import { dropKept, keep, kept } from "./kept";
import { isPhone, joinPath } from "./os";

/** How every "the computer can't be reached" message starts (sync/client.rs says the same). */
export const OFFLINE = "Not connected to your computer.";
export const isOffline = (e: unknown) => String((e as Error)?.message ?? e).startsWith(OFFLINE);

type StatusBody = { n: string; status: string; expectStatus?: string; note?: string; undo?: boolean };
/** A status changed on the phone while the computer was away. `from` is what the phone showed. */
export type Waiting = {
  person: string; n: string; company: string; role: string; report: string; from: string; to: string; at: number;
  /** The computer has something else for this job now, so the person decides. */
  clash?: { now: string | null };
};
export type Link = { paired: boolean; connected: boolean; name: string | null; root: string | null; seen: number | null };
type State = Link & { ready: boolean; trying: boolean; waiting: Waiting[]; saving: boolean; saved: Record<string, number> };

const disk = {
  get: <T,>(k: string, d: T): T => { try { const v = localStorage.getItem("jd." + k); return v == null ? d : (JSON.parse(v) as T); } catch { return d; } },
  set: (k: string, v: unknown) => localStorage.setItem("jd." + k, JSON.stringify(v)),
};

let state: State = {
  ready: false, trying: false, paired: false, connected: false, name: null, root: null, seen: null, saving: false,
  waiting: isPhone ? disk.get<Waiting[]>("waiting", []) : [], saved: isPhone ? disk.get("savedAt", {}) : {},
};
const subs = new Set<() => void>();
const set = (p: Partial<State>) => { state = { ...state, ...p }; subs.forEach((f) => f()); };
export const usePhone = () => useSyncExternalStore((f) => { subs.add(f); return () => { subs.delete(f); }; }, () => state);
export const phoneState = () => state;

const model = () => /Android [^;)]*; ([^;)]+?)(?: Build\/|; wv|\))/.exec(navigator.userAgent)?.[1]?.trim();
/** What the computer calls this phone in its list. */
export const phoneName = () => { const m = model(); return m && m !== "K" ? m : "Android phone"; };

/* ===== The link ===== */
const fresh = new Set<() => void>();
/** Runs `f` each time the computer is back. */
export function onConnected(f: () => void) { fresh.add(f); return () => { fresh.delete(f); }; }

let going: Promise<boolean> | null = null;
/** Connect, or check that the link is still good. Then send what waited. */
export function connect(): Promise<boolean> {
  if (!state.paired) return Promise.resolve(false);
  return (going ??= (async () => {
    const was = state.connected;
    if (!was) set({ trying: true });
    try {
      const on = await invoke<boolean>("phone_connect", { name: phoneName() }).catch(() => false);
      if (!on) { set({ connected: false }); return false; }
      if (was && state.connected) return true;
      await arrive();
      return true;
    } finally { going = null; set({ trying: false }); }
  })());
}

async function arrive() {
  // The computer's list first gets what was changed here, then the screens read it. An
  // engine that is slow to start doesn't hold the phone up: what is left goes later.
  await Promise.race([send(), new Promise((r) => setTimeout(r, 25_000))]);
  const l = await invoke<Link>("phone_status");
  if (l.root) disk.set("root", l.root);
  set({ ...l, ready: true });
  if (l.connected) fresh.forEach((f) => f());
}

export async function pair(code: string) {
  await invoke("phone_pair", { code, name: phoneName() });
  // Another computer has other jobs: nothing kept from the last one may show up here.
  await wipe();
  await arrive();
}

async function wipe() {
  Object.keys(localStorage).filter((k) => k.startsWith("jd.") && !k.startsWith("jd.appearance")).forEach((k) => localStorage.removeItem(k));
  set({ waiting: [], saved: {} });
  await dropKept();
}

/** Unpair, and delete everything this phone kept. */
export async function forgetComputer() {
  await invoke("phone_forget");
  await wipe();
  location.reload();
}

let started = false;
export function startPhone() {
  if (started) return;
  started = true;
  listen<{ connected: boolean }>("phone", ({ payload }) => {
    if (payload.connected) return; // connect() and pair() take it from there
    set({ connected: false });
    dropPending(`${OFFLINE} The connection dropped. Anything it had started carries on there.`);
    if (!document.hidden) setTimeout(connect, 1500);
  });
  invoke<Link>("phone_status").then((l) => { set({ ...l, connected: false, ready: true }); return connect(); }, () => set({ ready: true }));
  document.addEventListener("visibilitychange", () => { if (!document.hidden) connect(); });
  setInterval(() => { if (!document.hidden && !state.connected) connect(); }, 15_000);
}

/* ===== Changes made without the computer ===== */
const saveWaiting = (waiting: Waiting[]) => { disk.set("waiting", waiting); set({ waiting }); };
const same = (a: { person: string; n: string }, b: { person: string; n: string }) => a.person === b.person && a.n === b.n;
type Row = { n: string; company: string; role: string; status: string; report: string };

/** A job's status as this phone last set it, until the computer has it too. */
export function withWaiting<T extends Row>(person: string, rows: T[]): T[] {
  const w = state.waiting.filter((x) => x.person === person && !x.clash);
  return w.length ? rows.map((r) => { const c = w.find((x) => x.n === r.n && x.company === r.company); return c ? { ...r, status: c.to } : r; }) : rows;
}

/** Change a job's status now, or keep the change until the computer is back. */
export async function setStatus(person: string, body: StatusBody): Promise<unknown> {
  if (state.connected) {
    try { return await callNow(person, "status", { method: "POST", body }); }
    // Sent, but the answer never came: it may or may not be saved. Sending it again is
    // safe, because the computer checks what the phone saw before it changes anything.
    catch (e) { if (!isOffline(e)) throw e; }
  }
  const row = disk.get<{ applications: Row[] }>(`data.${person}`, { applications: [] }).applications.find((a) => a.n === body.n);
  // Only a plain change can wait. Taking back an older change needs the computer's log.
  if (!row || !body.status) throw new Error(`${OFFLINE} Try again when it is.`);
  const old = state.waiting.find((x) => same(x, { person, n: body.n }) && !x.clash);
  const from = old?.from ?? body.expectStatus ?? row.status;
  const rest = state.waiting.filter((x) => !same(x, { person, n: body.n }));
  // Back to where it started: nothing left to send.
  saveWaiting(from === body.status ? rest : [...rest, { person, n: row.n, company: row.company, role: row.role, report: row.report, from, to: body.status, at: Date.now() }]);
  return { ok: true, later: true };
}

const change = (w: Waiting, from: string, sameReport = true) => callNow(w.person, "status", { method: "POST", body: {
  n: w.n, status: w.to, expectStatus: from,
  // The row must still be the same job, not just the same number.
  ...(sameReport && /^\[[^\]]+\]\([^)]+\)$/.test(w.report.trim()) ? { expectReport: w.report } : {}),
} });

async function nowOn(w: Waiting) {
  const r = await callNow<{ applications: Row[] }>(w.person, "pipeline");
  return r.applications?.find((a) => a.n === w.n && a.company === w.company)?.status ?? null;
}

async function send() {
  for (const w of state.waiting) {
    if (w.clash) continue;
    try {
      await change(w, w.from);
      saveWaiting(state.waiting.filter((x) => x !== w));
    } catch (e) {
      if (isOffline(e)) return;
      const code = (e as { status?: number }).status ?? 500;
      if (code >= 500) continue; // busy, or something there is broken: it waits for the next time
      const now = await nowOn(w).catch(() => undefined);
      if (now === undefined) return;
      // Same job, same status: only its report was made again meanwhile.
      const went = now === w.from && (await change(w, w.from, false).then(() => true, () => false));
      saveWaiting(went || now === w.to ? state.waiting.filter((x) => x !== w) : state.waiting.map((x) => (x === w ? { ...w, clash: { now } } : x)));
    }
  }
}

/** The person picked: the phone's status, or what the computer has. */
export async function settle(w: Waiting, usePhone: boolean) {
  if (usePhone && w.clash?.now) {
    try { await change(w, w.clash.now); } catch (e) {
      // It moved again meanwhile: show what it is now and ask once more.
      if ((e as { status?: number }).status === 409) {
        const now = await nowOn(w);
        saveWaiting(state.waiting.map((x) => (x === w ? { ...w, clash: { now } } : x)));
      }
      throw e;
    }
  }
  saveWaiting(state.waiting.filter((x) => x !== w));
}

/* ===== Files ===== */
/** This phone's own copy of a file on the computer, brought over if needed. */
export const copyOf = (person: string, path: string) => invoke<string>("phone_file", { person, path });
/** Share a copy with another app, or save it to Downloads. */
export const give = (path: string, name: string, save: boolean) => invoke<void>("phone_give", { path, name, save });

/* ===== The copy for later ===== */
type Doc = { filename: string; kind: string };
const soft = <T,>(p: Promise<T>) => p.catch((e) => { if (isOffline(e)) throw e; return null; });

let saving: string | null = null;
/** Read a person's jobs, reports and resumes once, so they open without the computer.
 *  Only what changed since the last time is read again. */
export async function saveForLater(person: string, rows: Row[], resumeOf: (r: Row) => string) {
  if (!state.connected || saving !== null) return;
  saving = person;
  set({ saving: true });
  // Someone else is on screen, or the link is gone: stop here, the next time goes on.
  const on = () => state.connected && disk.get("person", "") === person;
  try {
    const [docs, tex] = await Promise.all([soft(callNow<Doc[]>(person, "documents")), soft(latexNow<TexFile[]>(person, { action: "list" })), soft(callNow(person, "followups"))]);
    const out = joinPath(state.root ?? "", ...(person ? ["people", person] : []), "output");
    const pdfs = new Set([...(tex ?? []).map((t) => t.pdf), ...(docs ?? []).filter((d) => d.kind !== "cv").map((d) => joinPath(out, d.filename))].filter((p): p is string => !!p));
    for (const r of [...rows].reverse()) {
      if (!on()) return;
      const rn = /\[(\d+)\]/.exec(r.report || "")?.[1];
      if (!rn) continue;
      const name = resumeOf(r);
      const mark = JSON.stringify([r, tex?.find((t) => t.name === name)?.mtime]);
      const key = `mark\n${person}\n${r.n}`;
      if ((await kept<string>(key)) === mark) continue;
      const report = await soft(lib<{ content: string } | null>(person, "career-ops", "readReport", rn));
      if (report) await soft(lib(person, "report-header", "readReport", report.content));
      const pdf = await soft(lib<{ status: string; path?: string }>(person, "career-ops", "pdfPathStatusForReport", rn));
      await soft(latexNow(person, { action: "read", name }));
      if (pdf?.status === "found" && pdf.path) await soft(copyOf(person, pdf.path));
      await keep(key, mark);
    }
    for (const p of pdfs) { if (!on()) return; await soft(copyOf(person, p)); }
    if (!on()) return;
    const saved = { ...state.saved, [person]: Date.now() };
    disk.set("savedAt", saved);
    set({ saved });
  } catch { /* the connection dropped: it goes on next time */ } finally {
    saving = null;
    set({ saving: false });
  }
}
