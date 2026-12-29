// College placements on Haveloc. The person signs in to Haveloc in its own window
// (Job Desk never sees the password). Job Desk notices the sign-in, reads their eligible
// jobs and adds the new ones to the inbox, each with its posting saved for "Check fit".
// It looks again by itself while it is open, and tells about new jobs.
// Hidden until turned on in Settings, Advanced. Job Desk never applies on Haveloc.
import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import { invoke } from "@tauri-apps/api/core";
import { latexNow, call } from "./engine";
import { useApp, store } from "./state";
import { Icon } from "./icons";
import { notify, fail, ago } from "./ui/notify";
import { announce } from "./ui/announce";
import { openUrl } from "@tauri-apps/plugin-opener";
import { isPhone } from "./os";

/** `auto`: hours between checks, 0 for never. `chosen`: they set that themselves. `why`: what went wrong last time. */
export type HavelocPrefs = { on: boolean; auto: number; chosen?: boolean; last?: number; added?: number; signedIn?: boolean; limit?: boolean; why?: string; status?: Record<string, string> };
type Opened = { base: string };
type Snap = { ok: boolean; url: string; text?: string; [k: string]: unknown };
type Job = { link: string; company: string; role: string; applyBy?: string; status?: string };
type Listed = { signin: string; problem: string; jobs: Job[]; total: number | null };
type Added = { link: string; company: string; role: string; applyBy: string };
export type SyncResult = { added: Added[]; opened: Added[]; already: number; changed: number; unread: number; signin?: string; stopped?: boolean };

/* Settings, per person, kept on this computer. */
const key = (p: string) => `haveloc.${p || "_"}`;
const subs = new Set<() => void>();
let version = 0;
const emit = () => { version++; subs.forEach((f) => f()); };
const subscribe = (f: () => void) => { subs.add(f); return () => { subs.delete(f); }; };
export const havelocPrefs = (p: string): HavelocPrefs => ({ on: false, auto: 1, ...store.get<Partial<HavelocPrefs>>(key(p), {}) });
export function setHavelocPrefs(p: string, patch: Partial<HavelocPrefs>) { store.set(key(p), { ...havelocPrefs(p), ...patch }); emit(); }
export function usePrefs(p: string) {
  useSyncExternalStore(subscribe, () => version);
  return havelocPrefs(p);
}
/** Turned on but not signed in yet: shown as a red dot on Settings, not a pop-up. */
export function useHavelocNeedsYou(p: string) {
  const prefs = usePrefs(p);
  return prefs.on && !prefs.signedIn;
}

/* One sync at a time, shown on Find jobs while it runs. */
type Progress = { person: string; label: string; done: number; total: number; stop: boolean } | null;
let progress: Progress = null;
const setProgress = (p: Progress) => { progress = p; emit(); };
// Read through a function: a Stop click changes it while a sync awaits.
const stopped = () => !!(progress as Progress)?.stop;
const useProgress = () => { useSyncExternalStore(subscribe, () => version); return progress; };

export const isHaveloc = (url: string) => {
  try {
    const u = new URL(url);
    // Developer builds can use a local test page in place of the portal.
    return /(^|\.)haveloc\.com$/i.test(u.hostname) || (import.meta.env.DEV && u.pathname.startsWith("/haveloc-mock/"));
  } catch { return false; }
};

/** Who has the Haveloc window open to sign in. */
let watching = "";

/** Show the Haveloc window, for signing in or to look at a job there. */
export async function openHaveloc(person: string, url?: string) {
  try {
    // The signed-in window is on the computer. A phone opens the page in its browser.
    if (isPhone) return await openUrl(url ?? "https://haveloc.com");
    await invoke<Opened>("haveloc_open", { person, show: true, url: url ?? null });
    if (havelocPrefs(person).on && !havelocPrefs(person).signedIn) { watching = person; emit(); }
  } catch (e) { fail("Could not open Haveloc", e); }
}

/** Shows the Haveloc jobs in the inbox, newest first. */
const shows = new Set<() => void>();
export const onShowHaveloc = (f: () => void) => { shows.add(f); return () => { shows.delete(f); }; };
export function showHavelocJobs() {
  store.set("inboxSource", "haveloc"); store.set("inboxSort", "new"); store.set("inboxPosted", 0); store.set("inboxKind", "all");
  shows.forEach((f) => f());
}

/* Job Desk reads in a hidden window of its own, one thing at a time. The window the person
   is in stays where it is, so an application they are filling in is never lost. */
type Held = { person: string; users: number; base: Promise<string>; free: Promise<void>; let: () => void };
let held: Held | null = null;
let closed: Promise<unknown> = Promise.resolve();
let closing: ReturnType<typeof setTimeout> | undefined;
/** Opens the hidden window, or shares it: a job can be read for a check in the middle of a sync. */
async function withReader<T>(person: string, work: (base: string) => Promise<T>): Promise<T> {
  while (held && held.person !== person) await held.free;
  clearTimeout(closing);
  if (!held) {
    let free = () => {};
    const p = new Promise<void>((done) => { free = done; });
    held = { person, users: 0, free: p, let: free, base: closed.then(() => invoke<Opened>("haveloc_open", { person, show: false })).then((o) => o.base) };
  }
  const h = held;
  h.users++;
  try { return await work(await h.base); } finally {
    if (--h.users === 0) {
      held = null;
      h.let();
      // Opening it is the slow part, and a sync follows a sign-in at once: it closes a little later.
      clearTimeout(closing);
      closing = setTimeout(() => { closed = invoke("haveloc_done").catch(() => {}); }, 4000);
    }
  }
}
/** One page at a time: the next one waits until this one is read. */
let turn: Promise<unknown> = Promise.resolve();
function readPage(url: string): Promise<Snap> {
  const next = turn.catch(() => {}).then(() => invoke<Snap>("haveloc_read", { url }));
  turn = next;
  return next;
}
/** `why` it wasn't saved, with the page it was on, Haveloc's error number, or the words it showed. */
type Posting = { saved: boolean; why?: string; at?: string; code?: string; saw?: string };
/** Reads a job's own page and saves its posting for "Check fit". */
async function readJob(person: string, base: string, job: Pick<Job, "link" | "company" | "role">) {
  const d = await readPage(job.link);
  return latexNow<Posting>(person, { action: "haveloc", step: "posting", base, job, detail: { ok: d.ok, url: d.url, text: String(d.text ?? "").slice(0, 80000) } });
}
const readList = async (person: string, base: string, page = 1) => {
  const url = `${base}/jobs?jobView=eligible&sort=jobPostedDate%2Cdesc${page > 1 ? `&page=${page}` : ""}`;
  const snap = await readPage(url);
  return latexNow<Listed>(person, { action: "haveloc", step: "list", snap, base });
};
const signedOut = (person: string, why: string) => setHavelocPrefs(person, { signedIn: false, limit: why === "session-limit" });

/** After signing in: read the jobs page once to see whether Haveloc now lets us in. */
export async function checkSignIn(person: string): Promise<boolean> {
  const { signin } = await withReader(person, (base) => readList(person, base));
  if (signin) signedOut(person, signin); else setHavelocPrefs(person, { signedIn: true, limit: false });
  return !signin;
}

/** Whether the person's own Haveloc window has got past signing in. Null when it is closed. */
export const pastSignIn = (url: string | null) => {
  if (!url) return null;
  try {
    const u = new URL(url);
    return isHaveloc(url) && !/\/(captcha|sign-?in|log-?in|signup|sso|forgot|reset)/i.test(u.pathname);
  } catch { return false; }
};

/** Why a Haveloc posting could not be read, in words for the person. */
const UNREAD: Record<string, string> = {
  signin: "Haveloc signed you out. Sign in on the Haveloc card in Find jobs, then check it again.",
  gone: "Haveloc says this job doesn't exist any more.",
  link: "Haveloc's list gave no link to this job's own page. Open it on Haveloc, copy the posting, and paste it under Add a job.",
  phone: "Its posting isn't saved yet. Check it once on your computer, where you are signed in to Haveloc.",
  failed: "Haveloc could not load this job. Try again in a few minutes. If you can open it in the Haveloc window, copy the posting and paste it under Add a job.",
  moved: "Haveloc opened another page instead of this job. Open Haveloc to see if it wants something from you first, such as a payment or a form, then check the job again.",
  page: "Haveloc didn't show the posting. Try again in a minute, or copy it from Haveloc and paste it under Add a job.",
};
/** Said in full: its second sentence is what to do. */
class Unread extends Error {
  constructor(r: Pick<Posting, "why" | "at" | "code" | "saw">) {
    // What was seen, so that a report of it can be looked into.
    const seen = r.at ? ` (It opened ${r.at}.)` : r.code ? ` (Haveloc's error: ${r.code}.)` : r.saw ? ` (It showed: ${r.saw})` : "";
    super((UNREAD[r.why ?? "page"] ?? UNREAD.page) + seen);
  }
}
/** What "Check fit" should read for a job: the saved posting for a Haveloc job, else the link.
 *  A posting that isn't saved yet is read now. The AI can't sign in to Haveloc, so it never gets
 *  the link. Null when there is nothing to check; the person has then been told why. */
const readingFor = new Set<string>();
export async function fitInput(person: string, url: string, label: string): Promise<string | null> {
  if (!isHaveloc(url)) return url;
  // Pressed twice: the first press goes on.
  if (readingFor.has(url)) return null;
  readingFor.add(url);
  const ref = async () => (await latexNow<{ ref: string | null }>(person, { action: "haveloc", step: "ref", url })).ref;
  let note: ReturnType<typeof notify> | undefined;
  try {
    const have = await ref();
    if (have) return have;
    if (isPhone) throw new Unread({ why: "phone" });
    if (!url.includes("/jobs/details?")) throw new Unread({ why: "link" });
    note = notify({ type: "work", title: `Reading ${label} on Haveloc`, desc: "The check starts when the posting is here.", pct: 10 });
    const r = await withReader(person, (base) => readJob(person, base, { link: url, company: "", role: "" }));
    if (r.why === "signin") signedOut(person, "signin");
    const now = await ref();
    if (!now) throw new Unread(r);
    return now;
  } catch (e) {
    if (e instanceof Unread) notify({ type: "error", title: `Could not check ${label}`, desc: e.message }); else fail(`Could not check ${label}`, e);
    return null;
  } finally { readingFor.delete(url); note?.close(); }
}

/** A checked Haveloc job leaves the inbox: the check read its saved posting, so the
 *  engine can't tell which inbox row it came from. */
export async function doneInInbox(person: string, url: string, reportN?: number) {
  if (!reportN || !isHaveloc(url)) return;
  await call(person, "inbox/skip", { method: "POST", body: { url } }).catch(() => {});
}

/** Extra settings for checking a Haveloc job: score it even after it closed (to tailor a
 *  resume and practise), and keep its Haveloc link in the report. */
export const fitExtra = (url: string): Record<string, unknown> | undefined =>
  isHaveloc(url) ? { closedOk: true, sourceUrl: url } : undefined;

const MAX_DETAILS = 60;
/** Jobs that couldn't be read. They are tried after the others, so they don't hold those back. */
const late = new Set<string>();
const isOpen = (s?: string) => /open for/i.test(s ?? "");

/** Read the eligible-jobs list and save the new jobs at once (`onRows`), then read each one's page. */
export async function syncHaveloc(person: string, onRows: (r: SyncResult) => void | Promise<void> = () => {}): Promise<SyncResult> {
  if (progress) throw new Error("Haveloc is already syncing.");
  setProgress({ person, label: "Opening Haveloc…", done: 0, total: 0, stop: false });
  const none = { added: [], opened: [], already: 0, changed: 0, unread: 0 };
  try {
    return await withReader(person, async (base) => {
      setProgress({ ...progress!, label: "Reading your eligible jobs…" });
      const first = await readList(person, base);
      // Signed out: never pop the window up; the card and Settings ask for it instead.
      if (first.signin) { signedOut(person, first.signin); return { ...none, signin: first.signin }; }
      setHavelocPrefs(person, { signedIn: true, limit: false });
      if (first.problem) throw new Error(first.problem);
      const jobs = [...first.jobs];
      // More pages, while the list says it has more jobs than were shown (or doesn't say how many).
      for (let page = 2; (first.total == null ? jobs.length >= 20 * (page - 1) : jobs.length < first.total) && page <= 10 && !stopped(); page++) {
        const more = await readList(person, base, page);
        const fresh = more.jobs.filter((j) => !jobs.some((x) => x.link === j.link));
        if (!fresh.length) break;
        jobs.push(...fresh);
      }
      if (stopped()) return { ...none, stopped: true };

      setProgress({ ...progress!, label: "Saving…" });
      const rows = jobs.length ? await latexNow<{ added: Added[]; already: number; changed: number; unread: string[] }>(person, { action: "haveloc", step: "rows", jobs, base }) : { added: [], already: 0, changed: 0, unread: [] };
      // Jobs that were listed before but could not be applied to until now.
      const was = havelocPrefs(person).status ?? {};
      const opened = jobs.filter((j) => was[j.link] && !isOpen(was[j.link]) && isOpen(j.status)).map((j) => ({ link: j.link, company: j.company, role: j.role, applyBy: j.applyBy ?? "" }));
      setHavelocPrefs(person, { last: Date.now(), added: rows.added.length, why: "", status: Object.fromEntries(jobs.map((j) => [j.link, j.status ?? ""])) });
      const result: SyncResult = { added: rows.added, opened, already: rows.already, changed: rows.changed, unread: rows.unread.length };
      await onRows(result);

      // Each job's own page, for the full description and who can apply. What isn't read now is read next time.
      const last = [...late];
      const todo = [...rows.unread].sort((a, b) => last.indexOf(a) - last.indexOf(b)).slice(0, MAX_DETAILS);
      let read = 0, missed = 0, saved = 0, signin: string | undefined;
      for (const link of todo) {
        // Three in a row that can't be read: Haveloc or the internet is away, or its page has changed.
        if (stopped() || missed >= 3) break;
        setProgress({ ...progress!, label: `Reading job ${read + 1} of ${todo.length}`, done: read, total: todo.length });
        read++;
        if (!link.includes("/jobs/details?")) continue;
        const r = await readJob(person, base, jobs.find((j) => j.link === link) ?? { link, company: "", role: "" }).catch(() => null);
        if (r?.why === "signin") { signedOut(person, signin = "signin"); break; }
        late.delete(link);
        if (!r || ["page", "moved", "failed"].includes(r.why ?? "")) { missed++; late.add(link); } else missed = 0;
        if (r?.saved) saved++;
      }
      return { ...result, unread: rows.unread.length - saved, signin, stopped: stopped() };
    });
  } catch (e) {
    setHavelocPrefs(person, { why: e instanceof Error ? e.message : String(e) });
    throw e;
  } finally { setProgress(null); }
}

const named = (j: Added) => `${j.role} at ${j.company}${j.applyBy ? ` (apply by ${j.applyBy})` : ""}`;
const some = (xs: Added[]) => xs.slice(0, 2).map(named).join("; ") + (xs.length > 2 ? ` and ${xs.length - 2} more` : "");
/** What a sync found that is worth telling, or null. */
export function havelocNews(r: Pick<SyncResult, "added" | "opened">) {
  const n = r.added.length, o = r.opened.length;
  if (!n && !o) return null;
  if (n === 1 && !o) return { title: `New Haveloc job: ${r.added[0].role}`, desc: `${r.added[0].company}${r.added[0].applyBy ? `, apply by ${r.added[0].applyBy}` : ""}` };
  if (o === 1 && !n) return { title: `Now open on Haveloc: ${r.opened[0].role}`, desc: `${r.opened[0].company}${r.opened[0].applyBy ? `, apply by ${r.opened[0].applyBy}` : ""}` };
  return {
    title: [n && `${n} new Haveloc ${n === 1 ? "job" : "jobs"}`, o && `${o} now open`].filter(Boolean).join(", "),
    desc: some([...r.added, ...r.opened]),
  };
}

/** One sync, and what to say about it. `asked`: someone pressed the button, so an empty result is said too. */
function useSync() {
  const { person, refresh, go, switchPerson } = useApp();
  return useCallback(async (asked: boolean) => {
    const open = () => { switchPerson(person); showHavelocJobs(); go({ name: "find" }); };
    const r = await syncHaveloc(person, async (rows) => {
      if (rows.added.length || rows.changed) await refresh();
      const news = havelocNews(rows);
      if (news) announce(news, open);
      else if (asked) notify({ type: "ok", dur: 6000, title: "No new Haveloc jobs", desc: rows.already ? `All ${rows.already} on your eligible list are in Job Desk already.` : "Your eligible list on Haveloc is empty." });
    });
    // The places are on the jobs' own pages.
    if (r.added.length) await refresh();
    if (r.signin) {
      // Without this, news would stop coming and nobody would know.
      const words = { title: "Sign in to Haveloc again", desc: "Haveloc signed you out, so Job Desk can't look for new campus jobs." };
      if (asked) notify({ type: "info", dur: 8000, ...words }); else announce(words, () => { switchPerson(person); go({ name: "find" }); openHaveloc(person); }, "Sign in");
    }
  }, [person, refresh, go, switchPerson]);
}

const OFTEN: Record<number, string> = { 0.5: "every 30 minutes", 1: "every hour", 3: "every 3 hours", 6: "every 6 hours" };

/** The Haveloc card on Find jobs, once turned on. */
export function HavelocCard() {
  const { person } = useApp();
  const prefs = usePrefs(person);
  const p = useProgress();
  const run = useSync();
  if (!prefs.on) return null;
  const busy = p?.person === person;
  const signedIn = !!prefs.signedIn;
  const sync = async () => {
    try { await run(true); } catch (e) { fail("Haveloc sync stopped", e); }
  };
  return (
    <div className="card" style={{ marginBottom: 16 }}>
      <div className="row between" style={{ alignItems: "flex-start", gap: 12 }}>
        <div className="row" style={{ alignItems: "flex-start", gap: 12, minWidth: 0 }}>
          <div className="badge b-brand" style={{ margin: 0 }}><Icon name="building" /></div>
          <div style={{ minWidth: 0 }}>
            <h2 style={{ margin: 0 }}>College placements (Haveloc){!signedIn && <span className="attn-dot" title="Needs you" />}</h2>
            <div className="small">{busy ? p!.label : !signedIn ? (prefs.limit ? "Haveloc says you are signed in on too many devices. Sign in again and sign out one of the others there." : "Sign in to Haveloc. Your eligible jobs then come into the inbox by themselves.") : prefs.why ? `The last sync didn't finish. ${prefs.why}` : prefs.last ? `Last synced ${ago(new Date(prefs.last))}${prefs.added ? `, ${prefs.added} new` : ", nothing new"}.${prefs.auto ? ` Checked ${OFTEN[prefs.auto] ?? "often"} while Job Desk is open.` : ""}` : "Signed in. Sync your eligible jobs into the inbox."}</div>
          </div>
        </div>
        <div className="row" style={{ gap: 8, flexShrink: 0 }}>
          {!signedIn
            ? <SignInButtons person={person} />
            : <>
                <button className="btn" onClick={() => openHaveloc(person)}><Icon name="ext" size="sm" />Open Haveloc</button>
                {busy
                  ? <button className="btn" onClick={() => setProgress({ ...p!, stop: true })}><Icon name="x" size="sm" />Stop</button>
                  : <button className="btn primary" disabled={!!p} onClick={sync}><Icon name="refresh" size="sm" />Sync now</button>}
              </>}
        </div>
      </div>
      {busy && p!.total > 0 && <div className="bar" style={{ margin: "12px 0 0" }}><b style={{ width: `${Math.round((100 * p!.done) / p!.total)}%`, transition: "width .4s" }} /></div>}
      {signedIn && !prefs.auto && !prefs.chosen && (
        <div className="row" style={{ gap: 10, margin: "12px 0 0", flexWrap: "wrap" }}>
          <span className="small">New jobs only come in when you press Sync now.</span>
          <button className="btn" onClick={() => setHavelocPrefs(person, { auto: 1, chosen: true })}><Icon name="bell" size="sm" />Check every hour and tell me</button>
        </div>
      )}
      <p className="small" style={{ margin: "12px 0 0" }}>
        You sign in on Haveloc yourself, in its own window, and stay signed in there. Job Desk never sees your password and only reads the job pages; it never applies for you.
        Apply on Haveloc itself, since applying can use your placement points.
      </p>
    </div>
  );
}

/** "Sign in" opens Haveloc, and Job Desk notices when it is done. "I've signed in" checks at once. */
function SignInButtons({ person }: { person: string }) {
  usePrefs(person);
  const [asked, setOpened] = useState(false);
  const opened = asked || watching === person;
  const [checking, setChecking] = useState(false);
  const [msg, setMsg] = useState("");
  const check = async () => {
    setChecking(true); setMsg("");
    try {
      if (!(await checkSignIn(person))) setMsg("Not signed in yet. Finish signing in in the Haveloc window, then try again.");
    } catch (e) { fail("Could not check the Haveloc sign-in", e); }
    finally { setChecking(false); }
  };
  return (
    <div style={{ display: "grid", justifyItems: "end", gap: 6 }}>
      <div className="row" style={{ gap: 8 }}>
        <button className={`btn${opened ? "" : " primary"}`} onClick={() => { setOpened(true); openHaveloc(person); }}><Icon name="ext" size="sm" />Sign in</button>
        {opened && <button className="btn primary" disabled={checking} onClick={check}>{checking ? "Checking…" : "I've signed in"}</button>}
      </div>
      {(msg || opened) && <span className="small" role="status" style={{ maxWidth: 320, textAlign: "right" }}>{msg || "Waiting for you to sign in in the Haveloc window."}</span>}
    </div>
  );
}

/** Settings, Advanced: turn Haveloc on, automatic sync, sign in or out. */
export function HavelocAdvanced() {
  const { person } = useApp();
  const prefs = usePrefs(person);
  const [open, setOpen] = useState(prefs.on);
  const needsYou = prefs.on && !prefs.signedIn;
  const [busy, setBusy] = useState(false);
  const signOut = async () => {
    setBusy(true);
    try { await invoke("haveloc_forget", { person }); setHavelocPrefs(person, { signedIn: false }); notify({ type: "ok", title: "Signed out of Haveloc in Job Desk", desc: "Its saved sign-in on this computer was deleted.", dur: 6000 }); }
    catch (e) { fail("Could not sign out of Haveloc", e); }
    finally { setBusy(false); }
  };
  return (
    <div className="card" style={{ marginBottom: 16 }}>
      <h2>Advanced{needsYou && <span className="attn-dot" title="Haveloc needs you to sign in" />}</h2>
      {!open
        ? <div className="setting"><div><b>Advanced options</b><span className="small">Extra job sources most people don't need.</span></div><button className="btn" onClick={() => setOpen(true)}>Show</button></div>
        : <>
            <div className="setting">
              <div><b>Haveloc (college placements)</b><span className="small">For colleges that post campus jobs on Haveloc. Adds a Haveloc card to Find jobs. You sign in on Haveloc yourself; this counts as one more signed-in device there.</span></div>
              <button className={`toggle${prefs.on ? "" : " off"}`} aria-pressed={prefs.on} aria-label="Haveloc (college placements)" onClick={() => setHavelocPrefs(person, { on: !prefs.on })} />
            </div>
            {prefs.on && <>
              <div className="setting">
                <div><b>Look for new jobs and tell me</b><span className="small">Only while Job Desk is open, in a hidden window. A notification comes up when a job is new or opens for applications.</span></div>
                <select className="input" aria-label="Look for new Haveloc jobs" style={{ width: 180 }} value={prefs.auto} onChange={(e) => setHavelocPrefs(person, { auto: Number(e.target.value), chosen: true })}>
                  <option value={0}>Off</option><option value={0.5}>Every 30 minutes</option><option value={1}>Every hour</option><option value={3}>Every 3 hours</option><option value={6}>Every 6 hours</option>
                </select>
              </div>
              <div className="setting">
                {needsYou
                  ? <><div><b>Haveloc sign-in<span className="attn-dot" title="Needs you" /></b><span className="small">Not signed in yet. Sign in on Haveloc in its own window; Job Desk never sees your password.</span></div>
                      <SignInButtons person={person} /></>
                  : <><div><b>Haveloc sign-in</b><span className="small">Signed in. Sign out to delete the Haveloc sign-in saved on this computer for this person.</span></div>
                      <button className="btn" disabled={busy} onClick={signOut}>{busy ? "Signing out…" : "Sign out"}</button></>}
              </div>
            </>}
          </>}
    </div>
  );
}

/** Notices a finished sign-in, and looks for new jobs by itself while the app is open. */
export function HavelocAuto() {
  const { person, root } = useApp();
  const prefs = usePrefs(person);
  const run = useSync();
  const latest = useRef(run);
  latest.current = run;

  // Signed in just now, here or with "I've signed in": the jobs come in without another press.
  const signedIn = prefs.on && !!prefs.signedIn;
  const before = useRef({ person, signedIn });
  useEffect(() => {
    const was = before.current;
    before.current = { person, signedIn };
    if (isPhone || was.person !== person || was.signedIn || !signedIn || progress) return;
    notify({ type: "ok", title: "Signed in to Haveloc", desc: "Your eligible jobs are coming into the inbox.", dur: 5000 });
    latest.current(true).catch((e) => fail("Haveloc sync stopped", e));
  }, [person, signedIn]);

  // While someone signs in, the address of their window says when they are through.
  const wait = watching === person && prefs.on && !signedIn;
  useEffect(() => {
    if (!wait) return;
    let live = true, busy = false, past = 0;
    const done = () => { if (watching === person) { watching = ""; emit(); } };
    const look = async () => {
      if (busy) return;
      busy = true;
      try {
        const through = pastSignIn(await invoke<string | null>("haveloc_where", { person }));
        // Haveloc shows the jobs address for a moment before it asks for the sign-in: seen twice counts.
        past = through ? past + 1 : 0;
        // A closed window may have been closed after signing in.
        if (live && (through === null || past === 2)) { const ok = await checkSignIn(person); if (ok || through === null) done(); }
      } catch { past = 0; /* looked again in a moment */ } finally { busy = false; }
    };
    const t = setInterval(look, 2000);
    return () => { live = false; clearInterval(t); };
  }, [wait, person]);

  useEffect(() => {
    if (!root || isPhone) return;
    let tried = 0;
    const tick = async () => {
      const p = havelocPrefs(person);
      if (!p.on || !p.signedIn || !p.auto || progress || Date.now() - (p.last ?? 0) < p.auto * 3_600_000) return;
      // One that failed is tried again after half an hour, not every few minutes.
      if (Date.now() - tried < 1_800_000) return;
      tried = Date.now();
      try { await latest.current(false); } catch { /* the card says what went wrong */ }
    };
    const t = setInterval(tick, 300_000);
    const first = setTimeout(tick, 20_000);
    return () => { clearInterval(t); clearTimeout(first); };
  }, [person, root, prefs.auto, signedIn]);
  return null;
}
