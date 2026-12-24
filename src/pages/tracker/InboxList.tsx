// The Find inbox with a quick match score (no AI), a shortlist, and
// "Check all shortlisted", which checks the shortlist one job at a time.
import { useEffect, useMemo, useRef, useState } from "react";
import { openUrl } from "@tauri-apps/plugin-opener";
import { Icon } from "../../icons";
import { useApp, reportNum, colorsFor, store, dataRootOf, type InboxJob } from "../../state";
import { openFile } from "../../ui/PdfReader";
import { fail, notify } from "../../ui/notify";
import { call } from "../../engine";
import { useRuns } from "../../runs";
import { joinPath } from "../../os";
import { companyMark } from "../../ui/bits";
import { trackerNow, type Fit, type FitResult } from "../../tracker";
import { useShortlist, toggleShort, addShort, dropShort, useQueue, startQueue, stopQueue, clearQueue } from "../../queue";
import { isHaveloc, openHaveloc } from "../../haveloc";
import { isIntern } from "../../field";
import { suits, useFits } from "../../my-field";
import "./tracker.css";

const fitCache = new Map<string, { sig: string; r: FitResult }>();

export function fitLabel(f?: Fit | null): [string, string] | null {
  if (!f) return null;
  if (f.score >= 4) return ["Strong match", "c-applied"];
  if (f.score >= 3) return ["Good match", "c-ready"];
  if (f.score >= 2) return ["Some match", "c-neutral"];
  return ["Weak match", "c-neutral"];
}

const byDate = (a: InboxJob, b: InboxJob) => (b.postedAt ?? "").localeCompare(a.postedAt ?? "");

/** The "apply by" date Haveloc jobs carry in their location line, or null.
 *  Seen as "22 Dec '26 by 10:00 AM", "23 Sept 2026, —" and "2026-12-20". */
export function closesAt(j: InboxJob): Date | null {
  const m = /apply (?:by|before) ([^·|]+)/i.exec(j.location ?? "");
  if (!m) return null;
  const t = m[1];
  let y: number, mo: number, d: number;
  const iso = /(\d{4})-(\d{2})-(\d{2})/.exec(t);
  const dmy = /(\d{1,2})(?:st|nd|rd|th)?\s+([A-Za-z]{3,9})\.?,?\s+(?:'|’)?(\d{2,4})/.exec(t);
  if (iso) { y = +iso[1]; mo = +iso[2] - 1; d = +iso[3]; }
  else if (dmy) {
    mo = MONTHS.indexOf(dmy[2].slice(0, 3).toLowerCase());
    if (mo < 0) return null;
    d = +dmy[1]; y = +dmy[3] < 100 ? 2000 + +dmy[3] : +dmy[3];
  } else return null;
  // No time given means the end of that day.
  let h = 23, min = 59;
  const tm = /(\d{1,2})[:.](\d{2})\s*([ap])\.?m/i.exec(t.slice((iso ?? dmy)!.index + (iso ?? dmy)![0].length));
  if (tm) { h = (+tm[1] % 12) + (tm[3].toLowerCase() === "p" ? 12 : 0); min = +tm[2]; }
  const at = new Date(y, mo, d, h, min);
  return Number.isNaN(at.getTime()) ? null : at;
}
const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];
const isClosed = (j: InboxJob, now: number) => { const d = closesAt(j); return !!d && d.getTime() < now; };
const shortDay = (d: Date) => d.toLocaleDateString("en-GB", { day: "numeric", month: "short" }) + (d.getHours() || d.getMinutes() ? (d.getHours() === 23 && d.getMinutes() === 59 ? "" : `, ${d.toLocaleTimeString("en-GB", { hour: "numeric", minute: "2-digit" })}`) : "");
type Source = "all" | "haveloc" | "other";
type Sort = "fit" | "new" | "closing";
type Posted = 0 | 7 | 30;
type Kind = "all" | "intern" | "job";
/** Days since a job was posted, from its "posted" date (YYYY-MM-DD), or null. */
const ageDays = (j: InboxJob, now: number) => {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(j.postedAt ?? "");
  return m ? Math.floor((now - new Date(+m[1], +m[2] - 1, +m[3]).getTime()) / 86_400_000) : null;
};

/** The ⋯ menu on an inbox job. Closes on a click elsewhere or Escape. */
function RowMenu({ items }: { items: { label: string; run: () => void }[] }) {
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const away = (e: MouseEvent) => { if (!box.current?.contains(e.target as Node)) setOpen(false); };
    const esc = (e: KeyboardEvent) => { if (e.key === "Escape") setOpen(false); };
    document.addEventListener("mousedown", away);
    document.addEventListener("keydown", esc);
    return () => { document.removeEventListener("mousedown", away); document.removeEventListener("keydown", esc); };
  }, [open]);
  return (
    <div className="tk-menu" ref={box}>
      <button className="btn ghost" title="More" aria-label="More" aria-haspopup="menu" aria-expanded={open} onClick={() => setOpen(!open)}><Icon name="dots" size="sm" /></button>
      {open && (
        <div className="tk-menu-list" role="menu">
          {items.map((it) => <button key={it.label} role="menuitem" onClick={() => { setOpen(false); it.run(); }}>{it.label}</button>)}
        </div>
      )}
    </div>
  );
}

export function InboxList({ jobs, onCheck, onSkip }: { jobs: InboxJob[]; onCheck: (url: string, label: string) => void; onSkip: (j: InboxJob) => void }) {
  const { person, root, data, refresh, go } = useApp();
  const [fit, setFit] = useState<FitResult | null>(() => fitCache.get(person)?.r ?? null);
  const [sort, setSortState] = useState<Sort>(() => store.get("inboxSort", "fit"));
  const setSort = (s: Sort) => { setSortState(s); store.set("inboxSort", s); };
  const [source, setSourceState] = useState<Source>(() => store.get("inboxSource", "all"));
  const setSource = (s: Source) => { setSourceState(s); store.set("inboxSource", s); };
  const [posted, setPostedState] = useState<Posted>(() => store.get("inboxPosted", 0));
  const setPosted = (p: Posted) => { setPostedState(p); store.set("inboxPosted", p); };
  const [kind, setKindState] = useState<Kind>(() => store.get("inboxKind", "all"));
  const setKind = (k: Kind) => { setKindState(k); store.set("inboxKind", k); };
  // Jobs in another field or above their level are left out, and counted, until asked for.
  const fits = useFits(person);
  const [everything, setEverything] = useState(false);
  const away = useMemo(() => {
    const n = { field: 0, level: 0 };
    for (const j of jobs) { const s = suits(j, fits); if (s !== "yes") n[s]++; }
    return n;
  }, [jobs, fits]);
  const hasBoth = useMemo(() => jobs.some((j) => isIntern(j.role)) && jobs.some((j) => !isIntern(j.role)), [jobs]);
  const hasHaveloc = useMemo(() => jobs.some((j) => isHaveloc(j.url)), [jobs]);
  const now = Date.now();
  const shortlist = useShortlist(person);
  const queue = useQueue(person);
  const runs = useRuns();

  // Scores come from the whole inbox; read them again when it changes.
  const open = useMemo(() => data.inbox.filter((j) => !j.done), [data.inbox]);
  const sig = open.map((j) => j.url).join("\n");
  useEffect(() => {
    const hit = fitCache.get(person);
    if (hit?.sig === sig) { setFit(hit.r); return; }
    let live = true;
    trackerNow<FitResult>(person, "fit").then((r) => { fitCache.set(person, { sig, r }); if (live) setFit(r); }).catch(() => {});
    return () => { live = false; };
  }, [person, sig]);

  const score = (u: string) => fit?.scores[u]?.score ?? null;
  const list = useMemo(() => {
    const src = hasHaveloc ? source : "all";
    const rows = jobs.filter((j) => {
      if (src !== "all" && (src === "haveloc") !== isHaveloc(j.url)) return false;
      if (posted) { const d = ageDays(j, now); if (d == null || d > posted) return false; }
      if (hasBoth && kind !== "all" && (kind === "intern") !== isIntern(j.role)) return false;
      if (!everything && suits(j, fits) !== "yes") return false;
      return true;
    });
    const order = (a: InboxJob, b: InboxJob) => {
      if (sort === "new") return byDate(a, b);
      if (sort === "closing") {
        const x = closesAt(a)?.getTime(), y = closesAt(b)?.getTime();
        if (x != null && y != null && x !== y) return x - y;
        if ((x == null) !== (y == null)) return x == null ? 1 : -1;
        return byDate(a, b);
      }
      const x = score(a.url), y = score(b.url);
      if (x != null && y != null && x !== y) return y - x;
      if ((x == null) !== (y == null)) return x == null ? 1 : -1;
      return byDate(a, b);
    };
    // Closed jobs stay, below the open ones; the most recently closed first.
    const open = rows.filter((j) => !isClosed(j, now)).sort(order);
    // The chosen sort applies to both groups; "Closing soon" shows the latest-closed first.
    const closed = rows.filter((j) => isClosed(j, now)).sort(sort === "closing" ? (a, b) => closesAt(b)!.getTime() - closesAt(a)!.getTime() : order);
    return [...open, ...closed];
  }, [jobs, sort, fit, source, hasHaveloc, posted, kind, hasBoth, fits, everything]); // eslint-disable-line react-hooks/exhaustive-deps
  const closedFrom = list.findIndex((j) => isClosed(j, now));

  const openUrls = useMemo(() => new Set(open.map((j) => j.url)), [open]);
  const short = shortlist.filter((s) => openUrls.has(s.url));
  const picked = new Set(short.map((s) => s.url));
  const best = list.filter((j) => (score(j.url) ?? 0) >= 3 && !picked.has(j.url) && !isClosed(j, now)).slice(0, 10);
  const allClosed = list.length > 0 && closedFrom === 0;

  // Links in finished-check notes open the newest copy of the list.
  const apps = useRef(data.applications);
  apps.current = data.applications;
  const openReport = (rn?: number) => {
    const a = rn ? apps.current.find((x) => Number(reportNum(x)) === rn) : undefined;
    go(a ? { name: "job", n: a.n } : { name: "jobs" });
  };
  const checkAll = () => startQueue(person, short, { onDone: () => refresh(), actions: (r) => [{ label: "Open the job", primary: true, run: () => openReport(r.reportN) }] });

  // Straight into My jobs, without a fit check; it can be tailored for there.
  const [moving, setMoving] = useState<string | null>(null);
  const moveToJobs = async (j: InboxJob) => {
    setMoving(j.url);
    try {
      const r = await trackerNow<{ n: string }>(person, "move", { url: j.url, company: j.company, role: j.role, location: j.location ?? "", compensation: j.compensation ?? "" });
      await call(person, "inbox/skip", { method: "POST", body: { url: j.url } }).catch(() => {});
      await refresh();
      notify({ type: "ok", title: "Moved to My jobs", desc: `${j.company}, ${j.role}. Open it to tailor a resume, write a cover letter and the rest.`, dur: 8000,
        actions: [{ label: "Open it", primary: true, run: () => go({ name: "job", n: String(r.n) }) }] });
    } catch (e) { fail("Could not move the job to My jobs", e); }
    finally { setMoving(null); }
  };

  // Haveloc jobs open in the Haveloc window (signed in there); others in the browser.
  const openJob = (j: InboxJob) => {
    if (j.url.startsWith("local:jds/")) openFile(joinPath(dataRootOf(root, person), "jds", j.url.slice(10)), j.role || j.company);
    else if (isHaveloc(j.url)) openHaveloc(person, j.url);
    else openUrl(j.url).catch((e) => fail("Could not open the posting", e));
  };

  const done = queue ? queue.items.filter((x) => x.state === "done").length : 0;
  const failed = queue ? queue.items.filter((x) => x.state === "failed").length : 0;
  const cur = queue?.items.find((x) => x.state === "running");
  const step = queue?.runId ? runs.find((r) => r.id === queue.runId)?.step : undefined;
  const pos = queue ? queue.items.findIndex((x) => x.state === "running") + 1 : 0;

  return (
    <>
      <div className="row between tk-tools">
        <div className="row" style={{ gap: 8, flexWrap: "wrap" }}>
          {hasHaveloc && (
            <div className="seg" role="radiogroup" aria-label="Show jobs from">
              <button role="radio" aria-checked={source === "all"} className={source === "all" ? "on" : ""} onClick={() => setSource("all")}>All</button>
              <button role="radio" aria-checked={source === "haveloc"} className={source === "haveloc" ? "on" : ""} onClick={() => setSource("haveloc")} title="Campus jobs from Haveloc">Haveloc</button>
              <button role="radio" aria-checked={source === "other"} className={source === "other" ? "on" : ""} onClick={() => setSource("other")} title="Jobs from job boards, company pages and links you added">Other</button>
            </div>
          )}
          {hasBoth && (
            <div className="seg" role="radiogroup" aria-label="Kind of work">
              {([["all", "All"], ["intern", "Internships"], ["job", "Jobs"]] as const).map(([k, l]) =>
                <button key={k} role="radio" aria-checked={kind === k} className={kind === k ? "on" : ""} onClick={() => setKind(k)}>{l}</button>)}
            </div>
          )}
          <div className="seg" role="radiogroup" aria-label="Posted">
            {([[0, "Any time"], [7, "Past week"], [30, "Past month"]] as const).map(([d, l]) =>
              <button key={d} role="radio" aria-checked={posted === d} className={posted === d ? "on" : ""} onClick={() => setPosted(d)}>{l}</button>)}
          </div>
          <div className="seg" role="radiogroup" aria-label="Sort by">
            <button role="radio" aria-checked={sort === "fit"} className={sort === "fit" ? "on" : ""} onClick={() => setSort("fit")} title="Jobs whose title, place and pay match your profile come first">Best match</button>
            <button role="radio" aria-checked={sort === "new"} className={sort === "new" ? "on" : ""} onClick={() => setSort("new")}>Newest</button>
            <button role="radio" aria-checked={sort === "closing"} className={sort === "closing" ? "on" : ""} onClick={() => setSort("closing")} title="Jobs that close soonest come first">Closing soon</button>
          </div>
        </div>
        <div className="row" style={{ gap: 8 }}>
          {fit && fit.roles === 0 && <span className="small">Add the roles you want to your profile to sort by match.</span>}
          {best.length > 0 && <button className="btn ghost" onClick={() => addShort(person, best)}><Icon name="star" size="sm" />Shortlist the {best.length} best</button>}
        </div>
      </div>

      {away.field + away.level > 0 && (
        <p className="small tk-away">{everything ? "Showing every job, also those outside your field or above your level."
          : `Left out: ${[away.field && `${away.field} outside your field`, away.level && `${away.level} that ask${away.level === 1 ? "s" : ""} for more experience`].filter(Boolean).join(" and ")}.`}{" "}
          <button className="link-btn" onClick={() => setEverything(!everything)}>{everything ? "Only my field" : "Show them"}</button>{" · "}
          <button className="link-btn" onClick={() => go({ name: "me", tab: "prefs" })}>Change my jobs</button></p>
      )}
      {allClosed && (
        <div className="small" style={{ margin: "0 0 10px" }}>
          All of these have passed their apply-by date. You can still click Check fit on any of them: it moves the job into My jobs, where you can tailor a resume and the rest.
        </div>
      )}

      {queue?.running ? (
        <div className="card tk-queue fade-in">
          <div className="row between">
            <div style={{ minWidth: 0 }}>
              <b>Checking {pos} of {queue.items.length}{cur ? `: ${cur.company}, ${cur.role}` : ""}</b>
              <div className="small">{queue.stopping ? "Stopping…" : step ?? "Starting…"} · one job at a time, about 2 to 4 minutes each</div>
            </div>
            <button className="btn" disabled={queue.stopping} onClick={() => stopQueue(runs)}><Icon name="x" size="sm" />Stop</button>
          </div>
          <div className="bar" style={{ margin: "12px 0 0" }}><b style={{ width: `${Math.round((100 * (done + failed + 0.3)) / queue.items.length)}%`, transition: "width .4s" }} /></div>
        </div>
      ) : queue ? (
        <div className="card tk-queue fade-in">
          <div className="row between">
            <div><b>Checked {done} of {queue.items.length}{failed ? ` · ${failed} could not be checked` : ""}</b>
              <div className="small">{queue.why ?? (done ? "They are in My jobs now, with a fit score." : "Nothing was checked.")}</div></div>
            <div className="row" style={{ gap: 8 }}>
              {done > 0 && <button className="btn" onClick={() => go({ name: "jobs" })}>Open My jobs</button>}
              <button className="btn ghost" onClick={clearQueue}>Close</button>
            </div>
          </div>
        </div>
      ) : null}

      {short.length > 0 && !queue?.running && (
        <div className="card tk-short fade-in">
          <div className="row between">
            <div><b><Icon name="star" size="sm" /> Shortlist: {short.length} {short.length === 1 ? "job" : "jobs"}</b>
              <div className="small">Check all of them in one go. Job Desk checks one at a time (2 to 4 minutes each) and uses your AI plan for each one. You can keep working meanwhile.</div></div>
            <div className="row" style={{ gap: 8 }}>
              <button className="btn ghost" onClick={() => dropShort(person, short.map((s) => s.url))}>Clear</button>
              <button className="btn primary" onClick={checkAll}><Icon name="zap" size="sm" />Check all shortlisted</button>
            </div>
          </div>
        </div>
      )}

      <div className="list">
        {list.length === 0 && <div className="item"><span className="small">{!everything && away.field + away.level === jobs.length ? "Nothing here is in your field yet." : "No jobs match these filters."} <button className="btn ghost" onClick={() => { setSource("all"); setPosted(0); setKind("all"); setEverything(true); }}>Show all jobs</button></span></div>}
        {list.slice(0, 300).map((j, i) => {
          const closes = closesAt(j);
          const closed = !!closes && closes.getTime() < now;
          const soon = !closed && !!closes && closes.getTime() - now < 3 * 86_400_000;
          const f = fit?.scores[j.url];
          const lab = fitLabel(f);
          const on = picked.has(j.url);
          const busy = queue?.running && queue.items.some((x) => x.url === j.url && (x.state === "waiting" || x.state === "running"));
          return (
            <div key={j.url} className={`item act${closed ? " tk-closed" : ""}${i === closedFrom && i > 0 ? " tk-closed-first" : ""}`}>
              <Mark name={j.company} />
              <div style={{ minWidth: 0 }}>
                <button className="t tk-open" title={j.url.startsWith("local:jds/") ? "Read the saved job description" : "Open the posting"} onClick={() => openJob(j)}>{j.role}</button>
                <div className="s">{j.company}{j.location ? ` · ${j.location}` : ""}{j.compensation ? ` · ${j.compensation}` : ""}{j.postedAt ? ` · ${j.postedAt}` : ""}</div>
              </div>
              <div className="row" style={{ gap: 4 }}>
                {closed
                  ? <span className="chip plain c-neutral" title={`Applications closed ${closes!.toLocaleString("en-GB")}`}>Closed</span>
                  : closes && <span className={`chip plain ${soon ? "c-interview" : "c-neutral"}`} title={closes.toLocaleString("en-GB")}>Closes {shortDay(closes)}</span>}
                {lab && <span className={`chip plain ${lab[1]}`} title={`${f!.reason}. A quick match on title, place and pay, without AI.`}>{lab[0]}</span>}
                <button className={`btn ghost tk-star${on ? " on" : ""}`} title={on ? "Remove from the shortlist" : "Add to the shortlist"} aria-pressed={on} disabled={busy} onClick={() => toggleShort(person, j)}><Icon name="star" size="sm" /></button>
                {j.url.startsWith("local:jds/")
                  ? <button className="btn ghost" title="Read the saved job description" onClick={() => openJob(j)}><Icon name="doc" size="sm" /></button>
                  : <button className="btn ghost" title="Open the posting" onClick={() => openJob(j)}><Icon name="ext" size="sm" /></button>}
                <button className="btn ghost" title="Not interested" onClick={() => onSkip(j)}><Icon name="x" size="sm" /></button>
                <RowMenu items={[
                  { label: moving === j.url ? "Moving…" : "Move to My jobs", run: () => { if (!moving) moveToJobs(j); } },
                  { label: "Open the posting", run: () => openJob(j) },
                  { label: on ? "Remove from the shortlist" : "Add to the shortlist", run: () => toggleShort(person, j) },
                  { label: "Not interested", run: () => onSkip(j) },
                ]} />
                <button className="btn" disabled={busy} title={closed ? "Applications have closed. Checking it still adds it to My jobs, with a tailored resume and the rest." : "Score it and add it to My jobs"} onClick={() => onCheck(j.url, j.company)}>{busy ? "In the queue" : "Check fit"}</button>
              </div>
            </div>
          );
        })}
      </div>
    </>
  );
}

function Mark({ name }: { name: string }) {
  const [a, b] = colorsFor(name);
  return <div className="co" style={{ background: `linear-gradient(135deg, ${a}, ${b})` }}>{companyMark(name)}</div>;
}
