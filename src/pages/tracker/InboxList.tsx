// The Find inbox with a quick match score (no AI), a shortlist, and
// "Check all shortlisted", which checks the shortlist one job at a time.
import { useEffect, useMemo, useRef, useState } from "react";
import { openUrl } from "@tauri-apps/plugin-opener";
import { Icon } from "../../icons";
import { useApp, reportNum, colorsFor, store, dataRootOf, type InboxJob } from "../../state";
import { openFile } from "../../ui/PdfReader";
import { useRuns } from "../../runs";
import { companyMark } from "../../ui/bits";
import { trackerNow, type Fit, type FitResult } from "../../tracker";
import { useShortlist, toggleShort, addShort, dropShort, useQueue, startQueue, stopQueue, clearQueue } from "../../queue";
import { isHaveloc, openHaveloc } from "../../haveloc";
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

export function InboxList({ jobs, onCheck, onSkip }: { jobs: InboxJob[]; onCheck: (url: string, label: string) => void; onSkip: (j: InboxJob) => void }) {
  const { person, root, data, refresh, go } = useApp();
  const [fit, setFit] = useState<FitResult | null>(() => fitCache.get(person)?.r ?? null);
  const [sort, setSortState] = useState<"fit" | "new">(() => store.get("inboxSort", "fit"));
  const setSort = (s: "fit" | "new") => { setSortState(s); store.set("inboxSort", s); };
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
    const rows = [...jobs];
    if (sort === "new") return rows.sort(byDate);
    return rows.sort((a, b) => {
      const x = score(a.url), y = score(b.url);
      if (x != null && y != null && x !== y) return y - x;
      if ((x == null) !== (y == null)) return x == null ? 1 : -1;
      return byDate(a, b);
    });
  }, [jobs, sort, fit]); // eslint-disable-line react-hooks/exhaustive-deps

  const openUrls = useMemo(() => new Set(open.map((j) => j.url)), [open]);
  const short = shortlist.filter((s) => openUrls.has(s.url));
  const picked = new Set(short.map((s) => s.url));
  const best = list.filter((j) => (score(j.url) ?? 0) >= 3 && !picked.has(j.url)).slice(0, 10);

  // Links in finished-check notes open the newest copy of the list.
  const apps = useRef(data.applications);
  apps.current = data.applications;
  const openReport = (rn?: number) => {
    const a = rn ? apps.current.find((x) => Number(reportNum(x)) === rn) : undefined;
    go(a ? { name: "job", n: a.n } : { name: "jobs" });
  };
  const checkAll = () => startQueue(person, short, { onDone: () => refresh(), actions: (r) => [{ label: "Open the job", primary: true, run: () => openReport(r.reportN) }] });

  const done = queue ? queue.items.filter((x) => x.state === "done").length : 0;
  const failed = queue ? queue.items.filter((x) => x.state === "failed").length : 0;
  const cur = queue?.items.find((x) => x.state === "running");
  const step = queue?.runId ? runs.find((r) => r.id === queue.runId)?.step : undefined;
  const pos = queue ? queue.items.findIndex((x) => x.state === "running") + 1 : 0;

  return (
    <>
      <div className="row between tk-tools">
        <div className="seg">
          <button className={sort === "fit" ? "on" : ""} onClick={() => setSort("fit")} title="Jobs whose title, place and pay match your profile come first">Best match</button>
          <button className={sort === "new" ? "on" : ""} onClick={() => setSort("new")}>Newest</button>
        </div>
        <div className="row" style={{ gap: 8 }}>
          {fit && fit.roles === 0 && <span className="small">Add the roles you want to your profile to sort by match.</span>}
          {best.length > 0 && <button className="btn ghost" onClick={() => addShort(person, best)}><Icon name="star" size="sm" />Shortlist the {best.length} best</button>}
        </div>
      </div>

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
        {list.slice(0, 300).map((j) => {
          const f = fit?.scores[j.url];
          const lab = fitLabel(f);
          const on = picked.has(j.url);
          const busy = queue?.running && queue.items.some((x) => x.url === j.url && (x.state === "waiting" || x.state === "running"));
          return (
            <div key={j.url} className="item act">
              <Mark name={j.company} />
              <div style={{ minWidth: 0 }}>
                <div className="t">{j.role}</div>
                <div className="s">{j.company}{j.location ? ` · ${j.location}` : ""}{j.compensation ? ` · ${j.compensation}` : ""}{j.postedAt ? ` · ${j.postedAt}` : ""}</div>
              </div>
              <div className="row" style={{ gap: 4 }}>
                {lab && <span className={`chip plain ${lab[1]}`} title={`${f!.reason}. A quick match on title, place and pay, without AI.`}>{lab[0]}</span>}
                <button className={`btn ghost tk-star${on ? " on" : ""}`} title={on ? "Remove from the shortlist" : "Add to the shortlist"} aria-pressed={on} disabled={busy} onClick={() => toggleShort(person, j)}><Icon name="star" size="sm" /></button>
                {j.url.startsWith("local:jds/")
                  ? <button className="btn ghost" title="Read the saved job description" onClick={() => openFile(`${dataRootOf(root, person)}\\jds\\${j.url.slice(10)}`, j.role || j.company)}><Icon name="doc" size="sm" /></button>
                  : <button className="btn ghost" title="Open the posting" onClick={() => (isHaveloc(j.url) ? openHaveloc(person, j.url) : openUrl(j.url))}><Icon name="ext" size="sm" /></button>}
                <button className="btn ghost" title="Not interested" onClick={() => onSkip(j)}><Icon name="x" size="sm" /></button>
                <button className="btn" disabled={busy} onClick={() => onCheck(j.url, j.company)}>{busy ? "In the queue" : "Check fit"}</button>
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
