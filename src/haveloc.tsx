// College placements on Haveloc. The person signs in to Haveloc in its own window
// (Job Desk never sees the password); "Sync now" reads their eligible jobs there and
// adds the new ones to the inbox, each with its posting saved for "Check fit".
// Hidden until turned on in Settings, Advanced. Job Desk never applies on Haveloc.
import { useEffect, useState, useSyncExternalStore } from "react";
import { invoke } from "@tauri-apps/api/core";
import { latexNow, call } from "./engine";
import { useApp, store } from "./state";
import { Icon } from "./icons";
import { notify, fail, ago } from "./ui/notify";
import { openUrl } from "@tauri-apps/plugin-opener";
import { isPhone } from "./os";

export type HavelocPrefs = { on: boolean; auto: number; last?: number; added?: number; signedIn?: boolean };
type Opened = { base: string; existed: boolean };
type Snap = { ok: boolean; url: string; text?: string; [k: string]: unknown };
type Job = { link: string; company: string; role: string; applyBy?: string; detail?: Snap };
export type SyncResult = { added: { link: string; company: string; role: string; applyBy: string }[]; already: number; signin?: string; stopped?: boolean };

/* Settings, per person, kept on this computer. */
const key = (p: string) => `haveloc.${p || "_"}`;
const subs = new Set<() => void>();
let version = 0;
const emit = () => { version++; subs.forEach((f) => f()); };
const subscribe = (f: () => void) => { subs.add(f); return () => { subs.delete(f); }; };
export const havelocPrefs = (p: string): HavelocPrefs => ({ on: false, auto: 0, ...store.get<Partial<HavelocPrefs>>(key(p), {}) });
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

/** Show the Haveloc window, for signing in or to look at a job there. */
export async function openHaveloc(person: string, url?: string) {
  try {
    // The signed-in window is on the computer. A phone opens the page in its browser.
    if (isPhone) return await openUrl(url ?? "https://haveloc.com");
    await invoke<Opened>("haveloc_open", { person, show: true, url: url ?? null });
  } catch (e) { fail("Could not open Haveloc", e); }
}

/** After signing in: read the jobs page once to see whether Haveloc now lets us in. */
export async function checkSignIn(person: string): Promise<boolean> {
  const opened = await invoke<Opened>("haveloc_open", { person, show: false });
  try {
    const snap = await invoke<Snap>("haveloc_read", { url: `${opened.base}/jobs?jobView=eligible` });
    const r = await latexNow<{ signin: string }>(person, { action: "haveloc", step: "list", snap, base: opened.base });
    const ok = !r.signin;
    setHavelocPrefs(person, { signedIn: ok });
    return ok;
  } finally {
    if (!opened.existed) invoke("haveloc_window", { show: false }).catch(() => {});
  }
}

/** What "Check fit" should read for a job: the saved posting for a Haveloc job, else the link. */
export async function fitInput(person: string, url: string) {
  if (!isHaveloc(url)) return url;
  const r = await latexNow<{ ref: string | null }>(person, { action: "haveloc", step: "ref", url }).catch(() => null);
  return r?.ref ?? url;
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

/** Read the eligible-jobs list and each new job's page, then save the new jobs. */
export async function syncHaveloc(person: string): Promise<SyncResult> {
  if (progress) throw new Error("Haveloc is already syncing.");
  setProgress({ person, label: "Opening Haveloc…", done: 0, total: 0, stop: false });
  let opened: Opened | null = null;
  try {
    opened = await invoke<Opened>("haveloc_open", { person, show: false });
    const { base } = opened;
    const list = async (page: number) => {
      const snap = await invoke<Snap>("haveloc_read", { url: `${base}/jobs?jobView=eligible${page > 1 ? `&page=${page}` : ""}` });
      return latexNow<{ signin: string; jobs: Job[]; total: number | null; known: string[] }>(person, { action: "haveloc", step: "list", snap, base });
    };
    setProgress({ ...progress!, label: "Reading your eligible jobs…" });
    const first = await list(1);
    // Signed out: never pop the window up; Settings shows a red dot instead.
    if (first.signin) {
      setHavelocPrefs(person, { signedIn: false });
      return { added: [], already: 0, signin: first.signin };
    }
    setHavelocPrefs(person, { signedIn: true });
    const jobs = [...first.jobs];
    const known = new Set(first.known);
    // More pages, while the list says it has more jobs than were shown.
    for (let page = 2; first.total && jobs.length < first.total && page <= 10 && !stopped(); page++) {
      const more = await list(page);
      const fresh = more.jobs.filter((j) => !jobs.some((x) => x.link === j.link));
      if (!fresh.length) break;
      jobs.push(...fresh);
      more.known.forEach((k) => known.add(k));
    }
    const todo = jobs.filter((j) => !known.has(j.link));
    // Each new job's own page, for the full description and who can apply.
    let read = 0;
    for (const j of todo.slice(0, MAX_DETAILS)) {
      if (stopped()) break;
      setProgress({ ...progress!, label: `Reading job ${read + 1} of ${Math.min(todo.length, MAX_DETAILS)}`, done: read, total: Math.min(todo.length, MAX_DETAILS) });
      if (j.link.includes("/jobs/details?")) {
        const d = await invoke<Snap>("haveloc_read", { url: j.link }).catch(() => null);
        if (d) j.detail = { ok: d.ok, url: d.url, text: String(d.text ?? "").slice(0, 80000) };
      }
      read++;
    }
    const early = stopped();
    // A stopped sync keeps what it read; the rest comes next time.
    const keep = early ? todo.slice(0, read) : todo;
    setProgress({ ...progress!, label: "Saving…" });
    const saved = keep.length ? await latexNow<SyncResult>(person, { action: "haveloc", step: "save", jobs: keep, base }) : { added: [], already: 0 };
    setHavelocPrefs(person, { last: Date.now(), added: saved.added.length });
    return { ...saved, already: saved.already + (jobs.length - todo.length), stopped: early };
  } finally {
    // A window this sync opened (hidden) closes again.
    if (opened && !opened.existed) invoke("haveloc_window", { show: false }).catch(() => {});
    setProgress(null);
  }
}

function report(r: SyncResult, refresh: () => void) {
  // Needing a sign-in is shown on the Haveloc card and as a dot on Settings.
  if (r.signin) return;
  refresh();
  const n = r.added.length;
  notify({
    type: "ok", dur: 8000,
    title: n ? `Added ${n} Haveloc ${n === 1 ? "job" : "jobs"} to your inbox` : "No new Haveloc jobs",
    desc: [n ? r.added.slice(0, 3).map((j) => `${j.company}, ${j.role}${j.applyBy ? ` (apply by ${j.applyBy})` : ""}`).join("; ") : "", r.already ? `${r.already} already in Job Desk.` : "", r.stopped ? "Stopped early: sync again for the rest." : ""].filter(Boolean).join(" "),
  });
}

/** The Haveloc card on Find jobs, once turned on. */
export function HavelocCard() {
  const { person, refresh } = useApp();
  const prefs = usePrefs(person);
  const p = useProgress();
  if (!prefs.on) return null;
  const busy = p?.person === person;
  const signedIn = !!prefs.signedIn;
  const sync = async () => {
    try { report(await syncHaveloc(person), refresh); } catch (e) { fail("Haveloc sync stopped", e); }
  };
  return (
    <div className="card" style={{ marginBottom: 16 }}>
      <div className="row between" style={{ alignItems: "flex-start", gap: 12 }}>
        <div className="row" style={{ alignItems: "flex-start", gap: 12, minWidth: 0 }}>
          <div className="badge b-brand" style={{ margin: 0 }}><Icon name="building" /></div>
          <div style={{ minWidth: 0 }}>
            <h2 style={{ margin: 0 }}>College placements (Haveloc){!signedIn && <span className="attn-dot" title="Needs you" />}</h2>
            <div className="small">{busy ? p!.label : !signedIn ? "Sign in to Haveloc first, then sync your eligible jobs into the inbox." : prefs.last ? `Last synced ${ago(new Date(prefs.last))}${prefs.added ? `, ${prefs.added} new` : ""}.` : "Signed in. Sync your eligible jobs into the inbox."}</div>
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
      <p className="small" style={{ margin: "12px 0 0" }}>
        You sign in on Haveloc yourself, in its own window, and stay signed in there. Job Desk never sees your password and only reads the job pages; it never applies for you.
        Apply on Haveloc itself, since applying can use your placement points.
      </p>
    </div>
  );
}

/** "Sign in" opens Haveloc; after signing in there, "I've signed in" checks it worked. */
function SignInButtons({ person }: { person: string }) {
  const [opened, setOpened] = useState(false);
  const [checking, setChecking] = useState(false);
  const [msg, setMsg] = useState("");
  const check = async () => {
    setChecking(true); setMsg("");
    try {
      if (await checkSignIn(person)) notify({ type: "ok", title: "Signed in to Haveloc", desc: "You can sync your eligible jobs now.", dur: 5000 });
      else setMsg("Not signed in yet. Finish signing in in the Haveloc window, then try again.");
    } catch (e) { fail("Could not check the Haveloc sign-in", e); }
    finally { setChecking(false); }
  };
  return (
    <div style={{ display: "grid", justifyItems: "end", gap: 6 }}>
      <div className="row" style={{ gap: 8 }}>
        <button className={`btn${opened ? "" : " primary"}`} onClick={() => { setOpened(true); openHaveloc(person); }}><Icon name="ext" size="sm" />Sign in</button>
        {opened && <button className="btn primary" disabled={checking} onClick={check}>{checking ? "Checking…" : "I've signed in"}</button>}
      </div>
      {msg && <span className="small" style={{ maxWidth: 320, textAlign: "right" }}>{msg}</span>}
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
                <div><b>Sync automatically</b><span className="small">Only while Job Desk is open, in a hidden window. Off unless you turn it on.</span></div>
                <select className="input" style={{ width: 180 }} value={prefs.auto} onChange={(e) => setHavelocPrefs(person, { auto: Number(e.target.value) })}>
                  <option value={0}>Off</option><option value={3}>Every 3 hours</option><option value={6}>Every 6 hours</option>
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

/** Automatic sync, if turned on: checks every 10 minutes while the app is open. */
export function HavelocAuto() {
  const { person, refresh, root } = useApp();
  useEffect(() => {
    if (!root) return;
    const tick = async () => {
      const prefs = havelocPrefs(person);
      if (!prefs.on || !prefs.signedIn || !prefs.auto || progress || Date.now() - (prefs.last ?? 0) < prefs.auto * 3_600_000) return;
      // Counted as a try even if it fails, so a signed-out portal isn't retried every 10 minutes.
      setHavelocPrefs(person, { last: Date.now() });
      try {
        const r = await syncHaveloc(person);
        if (r.signin || r.added.length) report(r, refresh);
      } catch { /* tried again at the next interval */ }
    };
    const t = setInterval(tick, 600_000);
    const first = setTimeout(tick, 60_000);
    return () => { clearInterval(t); clearTimeout(first); };
  }, [person, root, refresh]);
  return null;
}
