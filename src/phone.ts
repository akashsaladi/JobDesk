// Job Desk on a phone: finding the computer again, changes made without it, and the
// copy of someone's jobs that is saved for later. Nothing here runs on a computer.
import { useSyncExternalStore } from "react";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { callNow, dropPending, lib, latexNow } from "./engine";
import { dropKept, keep, kept } from "./kept";
import { isPhone, joinPath } from "./os";
import { resumeFor, shelfOf, type Resumes } from "./resumes";

/** How every "the computer can't be reached" message starts (sync/client.rs says the same). */
export const OFFLINE = "Not connected to your computer.";
export const isOffline = (e: unknown) => String((e as Error)?.message ?? e).startsWith(OFFLINE);

type StatusBody = { n: string; status: string; expectStatus?: string; note?: string; undo?: boolean };
/** A status changed on the phone while the computer was away. `from` is what the phone showed. */
export type Waiting = {
  person: string; n: string; company: string; role: string; report: string; from: string; to: string; at: number;
  /** Statuses this phone has sent for the job: the computer may have any of them. */
  sent?: string[];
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
  waiting: [], saved: isPhone ? disk.get("savedAt", {}) : {},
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
  set({ saved: {} });
  await saveWaiting([]).catch(() => {});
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
  Promise.all([invoke<Link>("phone_status"), invoke<string | null>("phone_waiting")]).then(([l, text]) => {
    let waiting: Waiting[] = [];
    try { waiting = JSON.parse(text ?? "[]"); } catch { /* unreadable: nothing waits */ }
    set({ ...l, waiting, connected: false, ready: true });
    return connect();
  }, () => set({ ready: true }));
  document.addEventListener("visibilitychange", () => { if (!document.hidden) connect(); });
  setInterval(() => {
    if (document.hidden) return;
    if (!state.connected) connect();
    // The computer was busy, or a change came in while the others were being sent.
    else if (state.waiting.some((w) => !w.clash)) send().then((some) => { if (some) fresh.forEach((f) => f()); });
  }, 15_000);
}

/* ===== Changes made without the computer ===== */
let writing: Promise<void> = Promise.resolve();
/** Done once it is in a file. Android may close the app a moment later, and the browser's own
 *  storage would lose the last few seconds. */
function saveWaiting(waiting: Waiting[]) {
  set({ waiting });
  const text = JSON.stringify(waiting);
  return (writing = writing.catch(() => {}).then(() => invoke<void>("phone_waiting_keep", { text })));
}
/** For steps that go on even when the phone's storage is full. */
const saveSoon = (waiting: Waiting[]) => saveWaiting(waiting).catch(() => {});
const same = (a: { person: string; n: string }, b: { person: string; n: string }) => a.person === b.person && a.n === b.n;
type Row = { n: string; company: string; role: string; status: string; report: string; pdf?: string };

/** A job's status as this phone last set it, until the computer has it too. */
export function withWaiting<T extends Row>(person: string, rows: T[]): T[] {
  const w = state.waiting.filter((x) => x.person === person && !x.clash);
  return w.length ? rows.map((r) => { const c = w.find((x) => x.n === r.n && x.company === r.company); return c ? { ...r, status: c.to } : r; }) : rows;
}

/** Change a job's status now, or keep the change until the computer is back. */
export async function setStatus(person: string, body: StatusBody): Promise<unknown> {
  let sent: string[] = [];
  // With an older change for this job still waiting, this one goes after it, not past it.
  if (state.connected && !state.waiting.some((x) => same(x, { person, n: body.n }) && !x.clash)) {
    try {
      const r = await callNow(person, "status", { method: "POST", body });
      // Deciding on the job's own page settles what was still asked about it.
      if (state.waiting.some((x) => same(x, { person, n: body.n }) && x.clash)) await saveSoon(state.waiting.filter((x) => !(same(x, { person, n: body.n }) && x.clash)));
      return r;
    }
    // Sent, but the answer never came: it may or may not be saved.
    catch (e) { if (!isOffline(e)) throw e; sent = [body.status]; }
  }
  const row = disk.get<{ applications: Row[] }>(`data.${person}`, { applications: [] }).applications.find((a) => a.n === body.n);
  // Only a plain change can wait. Taking back an older change needs the computer's log.
  if (!row || !body.status) throw new Error(`${OFFLINE} Try again when it is.`);
  const old = state.waiting.find((x) => same(x, { person, n: body.n }) && !x.clash);
  const from = old?.from ?? body.expectStatus ?? row.status;
  const rest = state.waiting.filter((x) => !same(x, { person, n: body.n }));
  sent = [...new Set([...(old?.sent ?? []), ...sent])];
  // Back to where it started: nothing left to send, unless the computer may have a step between.
  await saveWaiting(from === body.status && !sent.length ? rest : [...rest, { person, n: row.n, company: row.company, role: row.role, report: row.report, from, to: body.status, at: Math.max(Date.now(), (old?.at ?? 0) + 1), ...(sent.length ? { sent } : {}) }]);
  if (state.connected) send().then((some) => { if (some) fresh.forEach((f) => f()); });
  return { ok: true, later: true };
}

const change = (w: Waiting, from: string, sameReport = true) => callNow(w.person, "status", { method: "POST", body: {
  n: w.n, status: w.to, expectStatus: from,
  // The row must still be the same job, not just the same number.
  ...(sameReport && /^\[[^\]]+\]\([^)]+\)$/.test(w.report.trim()) ? { expectReport: w.report } : {}),
} });

async function nowOn(w: Waiting) {
  const r = await callNow<{ applications: Row[] }>(w.person, "pipeline", { live: true });
  return r.applications?.find((a) => a.n === w.n && a.company === w.company)?.status ?? null;
}

let sending: Promise<boolean> | null = null;
/** Send what waits, one at a time. True when something was settled. */
const send = () => (sending ??= sendAll().finally(() => { sending = null; }));

async function sendAll() {
  let some = false;
  const tried = new Set<string>();
  for (;;) {
    // Read again each time: the person may change or add one while another is on its way.
    const w = state.waiting.find((x) => !x.clash && !tried.has(`${x.person}\n${x.n}\n${x.at}`));
    if (!w) return some;
    tried.add(`${w.person}\n${w.n}\n${w.at}`);
    const r = await sendOne(w);
    if (r === "away") return some;
    if (r === "later") continue;
    some = true;
    const now = state.waiting.find((x) => same(x, w) && !x.clash);
    if (!now) continue;
    const rest = state.waiting.filter((x) => x !== now);
    if (r === "saved") {
      // Changed again meanwhile: the computer now has `w.to`, and the newer one starts there.
      await saveSoon(now.at === w.at || now.to === w.to ? rest : [...rest, { ...now, from: w.to, sent: undefined }]);
    } else await saveSoon(now.to === now.from ? rest : [...rest, { ...now, clash: r }]); // taken back: nothing to decide
  }
}

async function sendOne(w: Waiting): Promise<"saved" | "later" | "away" | { now: string | null }> {
  const note = () => saveSoon(state.waiting.map((x) => (same(x, w) && !x.clash ? { ...x, sent: [...new Set([...(x.sent ?? []), w.to])] } : x)));
  const attempt = async (from: string, sameReport = true) => {
    // Written down first: the answer can get lost, the app can be closed, and the person can
    // take the change back while it is on its way.
    await note();
    try { await change(w, from, sameReport); return "saved" as const; } catch (e) {
      if (isOffline(e)) return "away" as const;
      // Busy, or something there is broken: it waits for the next time.
      return ((e as { status?: number }).status ?? 500) >= 500 ? ("later" as const) : ("no" as const);
    }
  };
  // Back where it started, after a step the computer may have: look before sending anything.
  let r = w.to === w.from ? ("no" as const) : await attempt(w.from);
  if (r !== "no") return r;
  let now: string | null;
  try { now = await nowOn(w); } catch (e) { return isOffline(e) ? "away" : "later"; }
  if (now === w.to) return "saved";
  // Same status as this phone saw (only the report was made again), or one that came from
  // this phone itself: nobody else changed it, so this is no clash.
  if (now !== null && (now === w.from || w.sent?.includes(now))) {
    r = await attempt(now, false);
    if (r !== "no") return r;
    try { now = await nowOn(w); } catch (e) { return isOffline(e) ? "away" : "later"; }
  }
  // Taken back on the phone, and the computer has moved on by itself: leave it be.
  return w.to === w.from ? "saved" : { now };
}

/** The person picked: the phone's status, or what the computer has. */
export async function settle(w: Waiting, usePhone: boolean) {
  if (usePhone && w.clash?.now) {
    // The person has seen what the computer has, so a report made again is no reason to stop.
    try { await change(w, w.clash.now, false); } catch (e) {
      // It moved again meanwhile: show what it is now and ask once more.
      if ((e as { status?: number }).status === 409) {
        const now = await nowOn(w);
        await saveSoon(state.waiting.map((x) => (x === w ? { ...w, clash: { now } } : x)));
      }
      throw e;
    }
  }
  await saveSoon(state.waiting.filter((x) => x !== w));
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
export async function saveForLater(person: string, name: string, rows: Row[]) {
  if (!state.connected || saving !== null) return;
  saving = person;
  set({ saving: true });
  // Someone else is on screen, or the link is gone: stop here, the next time goes on.
  const on = () => state.connected && disk.get("person", "") === person;
  try {
    const [docs, resumes] = await Promise.all([soft(callNow<Doc[]>(person, "documents")), soft(latexNow<Resumes>(person, { action: "resumes" })), soft(callNow(person, "followups", { query: { full: "1" } }))]);
    const out = joinPath(state.root ?? "", ...(person ? ["people", person] : []), "output");
    // The PDFs the shelf and the job pages open. First drafts that were replaced stay behind.
    const pdfs = new Set([...(resumes ? shelfOf(resumes, rows, name).groups.flatMap((g) => g.items.map((i) => i.pdf)) : []), ...(docs ?? []).filter((d) => d.kind !== "cv").map((d) => joinPath(out, d.filename))].filter((p): p is string => !!p));
    for (const r of [...rows].reverse()) {
      if (!on()) return;
      const rn = /\[(\d+)\]/.exec(r.report || "")?.[1];
      if (!rn) continue;
      const resume = resumes && resumeFor(resumes, r, name, rows);
      const mark = JSON.stringify([r, resume?.name, resume?.mtime]);
      const key = `mark\n${person}\n${r.n}`;
      if ((await kept<string>(key)) === mark) continue;
      const report = await soft(lib<{ content: string } | null>(person, "career-ops", "readReport", rn));
      if (report) await soft(lib(person, "report-header", "readReport", report.content));
      // Reads made after the link dropped come from the copy already here: not a new one.
      if (!on()) return;
      if (resume?.pdf) await soft(copyOf(person, resume.pdf));
      if (!on()) return;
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
