// "Find new jobs" on the Find page. Two free scans, neither uses AI:
//   Companies you follow: career-ops' scan.mjs over the person's portals.yml.
//     New jobs go straight into the inbox.
//   Big job sites: career-ops' explore route over every public Greenhouse, Lever,
//     Ashby and Workday board, filtered by the person's search words. The person
//     picks which results to keep.
import { useCallback, useEffect, useRef, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { Icon } from "../icons";
import { useApp, colorsFor, readPipeline, store, type InboxJob } from "../state";
import { setBoard, setMap } from "../find";
import { soughtWords } from "../field";
import { fitsOf, setWants, suits, useWants } from "../my-field";
import { isPhone } from "../os";
import { countSources } from "../student";
import { wordsAfter } from "../roles";
import { readPrefs, savePrefs } from "./profile/api";
import { call, run } from "../engine";
import { notify, fail } from "./notify";
import { companyMark } from "./bits";
import { SearchWordsDialog } from "./SearchWordsDialog";
import "./find.css";
import "./role-picker.css";
import { followList, scanFollowed, searchWords, type FollowList, type ScanResult, type SearchWords } from "../find";

type Offer = { url: string; company: string; title: string; location: string; postedAt: string; ats: string; source: string };
type SiteSummary = {
  companiesScanned: number; unreachable: number; incomplete?: string[]; capHit?: boolean;
  postingsDroppedNoDate?: number; datasetStatus?: Record<string, string>;
};
type State =
  | { mode: "idle" }
  | { mode: "follow"; running: boolean; done: number; total: number; current: string; result?: ScanResult; error?: string; cancel?: () => void }
  | { mode: "sites"; running: boolean; words: SearchWords; board: string; scanned: number; total: number; found: Offer[]; summary?: SiteSummary; error?: string; cancel?: () => void };

// A scan keeps going when you leave the page, so its state lives outside the screen.
const kept = new Map<string, State>();
const watchers = new Set<() => void>();

// The scheduled scan under way, apart from the state above so it never replaces a result
// someone is still looking at.
type Auto = { done: number; total: number; stop: () => void; over: Promise<unknown> };
const auto = new Map<string, Auto>();
function setAuto(person: string, a: Auto | null) {
  if (a) auto.set(person, a); else auto.delete(person);
  watchers.forEach((w) => w());
}

/** The scheduled scan. Resolves with what it found, or with `stopped`. */
async function scanBySchedule(person: string): Promise<ScanResult> {
  let stopped = false, cancel = () => {}, over = () => {};
  setAuto(person, { done: 0, total: 0, stop: () => { stopped = true; cancel(); }, over: new Promise<void>((r) => { over = r; }) });
  const at = (x: Partial<Auto>) => { const a = auto.get(person); if (a) setAuto(person, { ...a, ...x }); };
  try {
    const h = await scanFollowed(person, 7, (e) => {
      if (e.kind === "start") at({ total: e.total });
      else if (e.kind === "progress") at({ done: e.done, total: e.total });
    });
    cancel = h.cancel;
    if (stopped) cancel();
    return await h.done;
  } finally { setAuto(person, null); over(); }
}
function useScanState(person: string) {
  const [, tick] = useState(0);
  useEffect(() => { const f = () => tick((n) => n + 1); watchers.add(f); return () => { watchers.delete(f); }; }, []);
  const set = useCallback((f: State | ((s: State) => State)) => {
    const cur = kept.get(person) ?? { mode: "idle" };
    kept.set(person, typeof f === "function" ? f(cur) : f);
    watchers.forEach((w) => w());
  }, [person]);
  return [kept.get(person) ?? { mode: "idle" } as State, set] as const;
}

const SINCE = [{ d: 7, label: "Past week" }, { d: 30, label: "Past month" }];
const few = (xs: string[], n = 3) => xs.length <= n ? xs.join(", ") : `${xs.slice(0, n).join(", ")} and ${xs.length - n} more`;
const EVERY: Record<number, string> = { 1: "every hour", 6: "every 6 hours", 24: "daily" };
const SITES: Record<string, string> = { greenhouse: "Greenhouse", lever: "Lever", ashby: "Ashby", workday: "Workday" };
const siteName = (id: string) => SITES[id] ?? id.charAt(0).toUpperCase() + id.slice(1);
const listOf = (xs: string[]) => (xs.length < 2 ? xs.join("") : `${xs.slice(0, -1).join(", ")} and ${xs[xs.length - 1]}`);
const num = (n: number) => n.toLocaleString("en-IN");

const scheduleKey = (root: string, person: string) => `scanSchedule.${root}.${person}`;
const disabledSchedule = { hours: 0, next: 0 };
const retried = new Set<string>();

/** Whose jobs the last notification was about: a click on it opens theirs. */
let toldAbout = "";
/** Shows it in Job Desk, and as the computer's own notification when Job Desk isn't in front. */
function announce(person: string, { title, desc }: { title: string; desc: string }, open: () => void) {
  toldAbout = person;
  notify({ type: "ok", title, desc, dur: 8000, actions: [{ label: "See them", primary: true, run: open }] });
  if (!isPhone && !document.hasFocus()) invoke("notice_show", { title, body: desc }).catch((e) => console.info("No notification:", e));
}

/** The jobs a scan added that are in the person's field and at their level. */
async function newOnes(result: ScanResult, person: string) {
  const fits = await fitsOf(person);
  const added = store.get<{ inbox: InboxJob[] }>(`data.${person}`, { inbox: [] }).inbox.filter((j) => !j.done && result.addedUrls.includes(j.url));
  return added.filter((j) => suits(j, fits) === "yes");
}
const saysNew = (jobs: InboxJob[], who = "you") => jobs.length === 1
  ? { title: `New job for ${who}: ${jobs[0].role}`, desc: `${jobs[0].company}${jobs[0].location ? `, ${jobs[0].location}` : ""}` }
  : { title: `${num(jobs.length)} new jobs for ${who}`, desc: few(jobs.map((j) => `${j.role} at ${j.company}`), 2) };

// A due scan runs once when the profile next becomes active, including after sleep.
export function ScheduledScans() {
  const { root, person, personName, refresh, go, switchPerson } = useApp();
  // Someone else can be on the screen by the time a scan ends. Its jobs are told about all the same.
  const now = useRef(person);
  now.current = person;
  // A click on the computer's notification brings Job Desk to the front, at the new jobs.
  useEffect(() => { const off = listen("notice", () => { if (toldAbout) switchPerson(toldAbout); go({ name: "find" }); }); return () => { off.then((f) => f()).catch(() => {}); }; }, [go, switchPerson]);
  useEffect(() => {
    if (!root || !person) return;
    const key = scheduleKey(root, person);
    const check = async () => {
      const schedule = store.get(key, disabledSchedule);
      const current = kept.get(person);
      if (!schedule.hours || Date.now() < schedule.next || auto.has(person) || (current && current.mode !== "idle" && current.running)) return;
      store.set(key, { hours: schedule.hours, next: Date.now() + schedule.hours * 3600000 });
      // Nothing was read this time: try once more in 10 minutes, not a whole turn later.
      const soon = () => {
        const s = store.get(key, disabledSchedule);
        if (retried.delete(key) || !s.hours) return;
        retried.add(key);
        store.set(key, { hours: s.hours, next: Date.now() + 600000 });
      };
      try {
        const result = await scanBySchedule(person);
        if (result.stopped) return;
        if (result.found) retried.delete(key);
        if (result.added) {
          const here = now.current === person;
          await (here ? refresh() : readPipeline(person, false));
          const jobs = await newOnes(result, person);
          if (jobs.length) announce(person, saysNew(jobs, here ? undefined : personName), () => { switchPerson(person); go({ name: "find" }); });
        }
        if (!result.found && result.failed.length) { soon(); fail(`${personName} · Scheduled scan`, followSummary(result)); }
      } catch (error) {
        soon();
        // A phone is already scanning, which does the same job.
        if (/already running/.test(String(error))) return;
        fail(`${personName} · Scheduled scan failed`, error);
      }
    };
    check();
    const timer = window.setInterval(check, 60000);
    return () => window.clearInterval(timer);
  }, [root, person, personName, refresh, go, switchPerson]);
  return null;
}

export function FindScan({ onCheck, onManage, listStamp = 0 }: { onCheck: (url: string, label: string) => void; onManage?: () => void; listStamp?: number }) {
  const { root, person, data, refresh, go } = useApp();
  const wants = useWants(person);
  const [savingKind, setSavingKind] = useState(false);
  const key = scheduleKey(root, person);
  const [hours, setHours] = useState(() => store.get(key, disabledSchedule).hours);
  const [savingMap, setSavingMap] = useState(false);
  const [st, setSt] = useScanState(person);
  const scheduled = auto.get(person);
  const [since, setSince] = useState(7);
  const [search, setSearch] = useState<SearchWords | null>(null);
  const [follow, setFollow] = useState<FollowList | null>(null);
  const [editing, setEditing] = useState<"follow" | "sites" | null>(null);

  const loadWords = useCallback(() => searchWords(person).then((r) => setSearch(r.filters)).catch(() => setSearch(null)), [person]);
  useEffect(() => { loadWords(); }, [loadWords]);
  // Read again when the jobs are: another device may have changed the list, or a phone may
  // have only now reached the computer. Words being edited are left alone.
  useEffect(() => { followList(person).then(setFollow).catch(() => {}); }, [person, listStamp, data]);
  useEffect(() => { if (!search) loadWords(); }, [data]); // eslint-disable-line react-hooks/exhaustive-deps

  const known = new Set([...data.inbox.map((j) => j.url), ...data.applications.map((a) => a.url)]);
  const counts = countSources(follow?.companies ?? [], follow?.boards ?? []);
  const { companies, boards } = counts;

  const scanMine = async (days: number) => {
    setSt({ mode: "follow", running: true, done: 0, total: companies + boards, current: "Starting…" });
    try {
      // Only one company scan can run at a time, and this one was asked for.
      const running = auto.get(person);
      if (running) { running.stop(); await running.over; }
      const h = await scanFollowed(person, days, (e) => setSt((s) => s.mode !== "follow" ? s
        : e.kind === "start" ? { ...s, total: e.total, current: "Reading career pages…" }
        : e.kind === "progress" ? { ...s, done: e.done, total: e.total, current: e.done >= e.total ? "Sorting out and saving what it found…" : s.current }
        : e.kind === "company" ? { ...s, current: e.name }
        : { ...s, current: e.label }));
      setSt((s) => s.mode === "follow" ? { ...s, cancel: h.cancel } : s);
      const r = await h.done;
      if (r?.stopped) { setSt({ mode: "idle" }); notify({ type: "info", title: "Scan stopped", desc: "Jobs found before you stopped it were not added." }); return; }
      await refresh();
      if (r.added) {
        const jobs = await newOnes(r, person);
        if (jobs.length) announce(person, saysNew(jobs), () => go({ name: "find" }));
      }
      setSt((s) => s.mode === "follow" ? { ...s, running: false, cancel: undefined, result: r } : s);
    } catch (e) {
      setSt((s) => s.mode === "follow" ? { ...s, running: false, cancel: undefined, error: e instanceof Error ? e.message : String(e) } : s);
    }
  };

  const scanSites = async (w = search) => {
    if (!w || !w.positive.length) { setEditing("sites"); return; }
    setSt({ mode: "sites", running: true, words: w, board: "Starting…", scanned: 0, total: 0, found: [] });
    try {
      // The same filters the career-ops web UI starts from; without them the scan
      // returns every posting of the past week.
      const body = { positive: w.positive, negative: w.negative, allow: w.allow, block: w.block, blockHard: w.blockHard, alwaysAllow: w.alwaysAllow, since, ats: w.ats, limit: w.limitPerAts };
      const h = await run(person, "explore", body, (ev: any) => setSt((s) => s.mode !== "sites" ? s
        : ev.kind === "progress" ? { ...s, board: ev.ats, scanned: ev.scanned, total: ev.total }
        : ev.kind === "atsStart" ? { ...s, board: ev.ats }
        : ev.kind === "offer" ? { ...s, found: [...s.found, ev.offer] }
        : ev.kind === "summary" ? { ...s, summary: ev }
        : ev.kind === "error" ? { ...s, error: ev.message }
        : ev.kind === "done" ? { ...s, found: ev.offers ?? s.found } : s));
      setSt((s) => s.mode === "sites" ? { ...s, cancel: h.cancel } : s);
      const r = await h.done;
      setSt((s) => s.mode === "sites" ? { ...s, running: false, cancel: undefined, error: s.error ?? (r.status >= 400 ? "The scan could not start." : undefined) } : s);
    } catch (e) {
      setSt((s) => s.mode === "sites" ? { ...s, running: false, error: e instanceof Error ? e.message : String(e) } : s);
    }
  };

  const fresh = st.mode === "sites" ? st.found.filter((o) => !known.has(o.url)) : [];
  const addAll = async () => {
    try {
      // The engine answers a write that failed with an error and no jobs added. The results stay here then.
      const r = await call<{ added?: number; error?: string }>(person, "explore/add", { method: "POST", body: { offers: fresh } });
      if (r.error) throw new Error(r.error);
      await refresh();
      notify({ type: "ok", title: `Added ${r.added ?? 0} ${r.added === 1 ? "job" : "jobs"} to your inbox`, dur: 6000 });
      setSt({ mode: "idle" });
    } catch (e) { fail("Could not add the jobs", e); }
  };
  const close = () => setSt({ mode: "idle" });

  // Internships and jobs, the same choice as in Job preferences. Searches also look for the
  // field's own internships ("AI Intern") while internships are on.
  const kinds = wants?.jobTypes ?? [];
  const setKind = async (kind: string) => {
    setSavingKind(true);
    try {
      const p = await readPrefs(person);
      const types = p.jobTypes.includes(kind) ? p.jobTypes.filter((x) => x !== kind) : [...p.jobTypes, kind];
      const titleWords = wordsAfter(p.titleWords, soughtWords(p.roles, p.jobTypes), soughtWords(p.roles, types));
      const r = await savePrefs(person, { jobTypes: types, ...(titleWords.length ? { titleWords } : {}) });
      setWants(person, r.prefs);
      await loadWords();
    } catch (e) { fail("Could not change what to look for", e); }
    finally { setSavingKind(false); }
  };
  const internshala = follow?.india?.internshala;

  return (
    <div className="card fade-in find-scan" style={{ marginBottom: 16 }}>
      {st.mode === "idle" && <>
        <div className="row between find-top">
          <h2 style={{ margin: 0 }}>Look for new jobs</h2>
          <div className="row find-kinds" role="group" aria-label="Looking for">
            <span className="small">Looking for</span>
            {([["internship", "Internships"], ["full_time", "Full-time jobs"]] as const).map(([k, label]) => (
              <button key={k} className={`role${kinds.includes(k) ? " on" : ""}`} aria-pressed={kinds.includes(k)} disabled={!wants || savingKind} onClick={() => setKind(k)}>{kinds.includes(k) && <Icon name="check" size="sm" />}{label}</button>
            ))}
          </div>
        </div>
        {((wants && !kinds.length) || (kinds.includes("internship") && internshala && !internshala.on)) && <p className="small find-hint">
          {!kinds.length ? "Pick one or both. With none, every kind of work is shown." : null}
          {kinds.includes("internship") && internshala && !internshala.on && <button className="link-btn" onClick={() => setBoard(person, "internshala", true).then(setFollow, (e) => fail("Could not add Internshala", e))}>Also look on Internshala</button>}{kinds.includes("internship") && internshala && !internshala.on ? ". Job Desk reads its jobs for freshers, not its internships." : null}</p>}
        <div className="find-line">
          <div className="find-what"><b>Places you follow</b>
            <div className="small">{follow == null ? "Reading your list…" : follow.missing ? "You don't follow any companies yet." : <>{counts.text}{follow.mapOn ? ", and the hiring map" : ""}. New jobs go straight into your inbox.</>}</div>
            {scheduled && <><div className="small" role="status">The scheduled scan is running{scheduled.total ? ` · ${scheduled.done} of ${scheduled.total} done` : "…"}</div>
              <div className="bar"><b style={{ width: `${scheduled.total ? Math.max(4, Math.round((100 * scheduled.done) / scheduled.total)) : 4}%`, transition: "width .4s" }} /></div></>}
          </div>
          <div className="row find-acts">
            {onManage && <button className="btn ghost" onClick={onManage}>Follow companies</button>}
            {scheduled ? <button className="btn" onClick={scheduled.stop}><Icon name="x" size="sm" />Stop</button>
              : <button className="btn primary" disabled={!companies && !boards && !follow?.mapOn} onClick={() => scanMine(since)}><Icon name="scan" size="sm" />{follow?.mapOn ? "Scan companies + map" : "Scan my companies"}</button>}
          </div>
        </div>
        <div className="find-line">
          <div className="find-what"><b>Other companies</b>
            <div className="small">{search == null ? "Reading what you look for…" : search.positive.length
              ? <>Looks for <b>{few(search.positive)}</b>{search.allow.length ? <> in <b>{few(search.allow)}</b></> : null}. You pick which jobs to keep.</>
              : "Tell Job Desk which job titles to look for first."}</div>
          </div>
          <div className="row find-acts">
            <button className="btn ghost" disabled={!search} onClick={() => setEditing("sites")}>Change what to look for</button>
            <button className="btn" disabled={!search} onClick={() => scanSites()}><Icon name="find" size="sm" />Search job sites</button>
          </div>
        </div>
        <details className="find-more">
          <summary>Scan settings and where jobs come from<span className="small">{SINCE.find((x) => x.d === since)?.label}{hours ? ` · looks by itself ${EVERY[hours] ?? ""}` : ""}{follow?.mapOn ? " · hiring map on" : ""}</span></summary>
          <div className="find-set">
            <span>Jobs posted in the</span>
            <div><div className="seg" role="radiogroup" aria-label="Scan for jobs posted in the">{SINCE.map((x) => <button key={x.d} role="radio" aria-checked={since === x.d} className={since === x.d ? "on" : ""} onClick={() => setSince(x.d)}>{x.label}</button>)}</div>
              <div className="small">Only for the next scan. The filters above your inbox are for jobs that are already there.</div></div>
            <span className="pc-only">Look by itself</span>
            <div className="pc-only"><label>Look for new jobs and tell me <select className="input" style={{ width: "auto" }} value={hours} onChange={e => {
              const interval = Number(e.target.value);
              store.set(key, { hours: interval, next: Date.now() + interval * 3600000 });
              setHours(interval);
              // The first one shows that the computer lets Job Desk send them.
              if (interval && !hours) invoke("notice_show", { title: "Job Desk will tell you here", body: "When it finds new jobs in your field, a notification like this comes up." }).catch((x) => fail("This computer didn't show a notification", x));
            }}>
              <option value={0}>Off</option>
              <option value={1}>Every hour</option>
              <option value={6}>Every 6 hours</option>
              <option value={24}>Daily</option>
            </select></label>
              <div className="small">Job Desk looks while it is open, also when it is minimised, and only tells you about jobs in your field. A look it missed is made up for when you open it again.</div></div>
            <span>Hiring map</span>
            <div><label className="row" style={{ gap: 6 }}>
              <input type="checkbox" checked={!!follow?.mapOn} disabled={!follow || follow.missing || savingMap}
                onChange={async e => {
                  setSavingMap(true);
                  try { setFollow(await setMap(person, e.target.checked)); }
                  catch (error) { fail("Could not change the hiring map setting", error); }
                  finally { setSavingMap(false); }
                }} />
              Include the hiring map
            </label>
              <div className="small">The map sends search filters and dates to career-ops.org. Your CV stays local.</div></div>
            <span>What is searched</span>
            <div className="small">
              <p><b>Places you follow:</b> the career pages and job sites switched on in Follow companies. {follow && !follow.missing ? `That is ${counts.text} now.` : ""} It can take a few minutes.</p>
              <p><b>Search job sites:</b> {search ? `up to ${num(search.limitPerAts)} employers on each of ${listOf(search.ats.map(siteName))}` : "a set number of employers on each job site"}. Each search is a sample of those sites, so it can miss jobs.</p>
              <p><b>Not covered:</b> employers on other systems, and sites that need a sign-in, such as LinkedIn and Naukri. Use Add a job for those. No scan finds every job. Scans are free and use no AI.</p>
            </div>
          </div>
        </details>
      </>}

      {st.mode === "follow" && <>
        <div className="row between">
          <div style={{ minWidth: 0 }}>
            <h2 style={{ margin: 0 }}>{st.running ? "Scanning the companies you follow…" : st.error ? "The scan didn't finish" : st.result!.added ? `Added ${st.result!.added} new ${st.result!.added === 1 ? "job" : "jobs"} to your inbox` : st.result!.failed.length && !st.result!.found ? "Some sources failed to load" : "No new jobs this time"}</h2>
            <div className="small">{st.running ? `${st.total ? `${st.done} of ${st.total} done · ` : ""}${st.current}` : st.error ? st.error : followSummary(st.result!)}</div>
          </div>
          {st.running
            ? <button className="btn" onClick={() => st.cancel?.()}><Icon name="x" size="sm" />Stop</button>
            : <div className="row" style={{ gap: 8 }}>
                {!!st.result?.breakdown?.date && <button className="btn ghost" onClick={() => scanMine(0)}>Retry all dates</button>}
                {!st.error && !st.result!.added && search && <button className="btn ghost" onClick={() => setEditing("follow")}>Edit filters</button>}
                <button className="btn" onClick={close}>Close</button>
              </div>}
        </div>
        {st.running && <div className="bar" style={{ margin: "12px 0 0" }}><b style={{ width: `${st.total ? Math.max(4, Math.round((100 * st.done) / st.total)) : 4}%`, transition: "width .4s" }} /></div>}
      </>}

      {st.mode === "sites" && <>
        <div className="row between">
          <div>
            <h2 style={{ margin: 0 }}>{st.running ? "Searching the big job sites…" : st.error ? "Search incomplete" : `Search finished: ${fresh.length} new ${fresh.length === 1 ? "job" : "jobs"}`}</h2>
            <div className="small">{st.running ? `${st.board}${st.total ? ` · ${st.scanned} of ${st.total} companies` : ""} · ${st.found.length} found so far` : st.error || siteSummary(st.summary, st.found.length, fresh.length)}</div>
          </div>
          {st.running
            ? <button className="btn" onClick={() => st.cancel?.()}><Icon name="x" size="sm" />Stop</button>
            : <div className="row" style={{ gap: 8 }}>
                <button className="btn ghost" onClick={close}>Close</button>
                {!fresh.length && search && <button className="btn ghost" onClick={() => setEditing("sites")}>Edit search</button>}
                {fresh.length > 0 && <button className="btn primary" onClick={addAll}>Add all to inbox</button>}
              </div>}
        </div>
        {st.running && <div className="bar" style={{ margin: "12px 0 0" }}><b style={{ width: `${st.total ? Math.round((100 * st.scanned) / st.total) : 6}%`, transition: "width .4s" }} /></div>}
        {!st.running && fresh.length > 0 && (
          <div className="list" style={{ marginTop: 12, maxHeight: 300, overflowY: "auto" }}>
            {fresh.slice(0, 200).map((o) => (
              <div key={o.url} className="item act">
                <CoMark name={o.company} />
                <div style={{ minWidth: 0 }}><div className="t">{o.title}</div><div className="s">{o.company}{o.location ? ` · ${o.location}` : ""}{o.postedAt ? ` · ${o.postedAt}` : ""}</div></div>
                <button className="btn ghost" onClick={() => onCheck(o.url, o.company)}>Check fit</button>
              </div>
            ))}
          </div>
        )}
      </>}

      <SearchWordsDialog open={!!editing} companyScan={editing === "follow"} onClose={() => setEditing(null)} person={person}
        value={editing === "sites" && st.mode === "sites" ? st.words : search}
        onSaved={loadWords} onSearch={(w) => { if (editing === "follow") scanMine(since); else scanSites(w); }} />
    </div>
  );
}

function followSummary(r: ScanResult) {
  const parts = [`Looked at ${num(r.found)} jobs from ${num(r.scanned)} companies and job sites`];
  if (r.breakdown) {
    const { title, location, date } = r.breakdown;
    if (title) parts.push(`${num(title)} excluded by title`);
    if (location) parts.push(`${num(location)} by location`);
    if (date) parts.push(`${num(date)} by date`);
    const other = r.filtered - title - location - date;
    if (other > 0) parts.push(`${num(other)} by other filters`);
  } else if (r.filtered) parts.push(`${num(r.filtered)} excluded by filters`);
  if (r.duplicates) parts.push(`${num(r.duplicates)} you already had`);
  let s = parts.join(", ") + ".";
  if (r.failed.length) s += ` Couldn't read ${few(r.failed, 2)}.`;
  if (r.skipped) s += ` ${num(r.skipped)} you follow can't be scanned: open ${r.skipped === 1 ? "its careers page" : "their careers pages"} yourself.`;
  if (r.partial?.length) s += ` Partially read: ${few(r.partial, 2)}.`;
  if (r.map) {
    s += ` Hiring map: ${r.map.state}, ${num(r.map.found ?? 0)} found.`;
    if (r.map.reason) s += " " + r.map.reason;
    if (r.map.new_companies?.length) s += " New employers: " + few(r.map.new_companies.map(c => c.company)) + ".";
  }
  if (!r.added && r.breakdown?.title) s += " Try shorter titles such as Intern or Graduate.";
  return s;
}

function siteSummary(summary: SiteSummary | undefined, matches: number, fresh: number) {
  const parts: string[] = [];
  if (summary) {
    parts.push(`${num(summary.companiesScanned)} companies checked.`);
    if (summary.unreachable) parts.push(`${num(summary.unreachable)} unreachable.`);
    if (summary.incomplete?.length) parts.push(`Incomplete sources: ${summary.incomplete.join(", ")}.`);
    if (summary.capHit) parts.push("The company limit was reached.");
    if (summary.postingsDroppedNoDate) parts.push(`${num(summary.postingsDroppedNoDate)} postings had no date.`);
    for (const [name, status] of Object.entries(summary.datasetStatus ?? {})) {
      if (status !== "ok") parts.push(`${name} data was ${status}.`);
    }
  }
  if (matches > fresh) parts.push(`${num(matches - fresh)} matches already in your inbox or tracker.`);
  if (!matches && summary?.companiesScanned) parts.push("No matches from the available jobs. Try a shorter title, more locations or the past month.");
  if (!matches && !summary?.companiesScanned) parts.push("No company results were reported. Try again or scan your followed companies.");
  return parts.join(" ") || "Choose which jobs to keep.";
}

function CoMark({ name }: { name: string }) {
  const [a, b] = colorsFor(name);
  return <div className="co" style={{ background: `linear-gradient(135deg, ${a}, ${b})` }}>{companyMark(name)}</div>;
}
