// Two to four jobs side by side, from what is already saved: the reports, the postings' own
// words and the job lists. No AI. Only "Read what they ask for" goes online, when pressed.
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { openUrl } from "@tauri-apps/plugin-opener";
import { Icon } from "../icons";
import { latexNow, lib } from "../engine";
import { onConnected } from "../phone";
import { dataRootOf, reportNum, scoreOf, useApp, type Application, type InboxJob } from "../state";
import { compare, findPicked, inboxKey, jobKey, MOST, type Cell, type Side } from "../compare";
import { advice, legitimacy, matchOf } from "../report-view";
import { canRead, type Requirements } from "../student";
import { useRequirements } from "../ui/Requirements";
import { Empty, StatusChip } from "../ui/bits";
import { fail } from "../ui/notify";
import { openFile } from "../ui/PdfReader";
import { joinPath } from "../os";
import { isHaveloc, openHaveloc } from "../haveloc";
import { useShortlist } from "../queue";
import { closesAt, shortDay } from "./tracker/InboxList";
import { readPicks, savePicks } from "./compare-picks";

type Read = Pick<Side, "report" | "asks">;

/** One checked job's report and the posting kept in it. A failed read says so; it isn't "not stated". */
async function readJob(person: string, a: Application): Promise<Read> {
  const rn = reportNum(a);
  if (!rn) return { report: null, asks: null };
  const [report, asks] = await Promise.all([
    (async (): Promise<Side["report"]> => {
      const r = await lib<{ content: string } | null>(person, "career-ops", "readReport", rn);
      if (!r) return null;
      const h = await lib<{ fields: { label: string; value: string }[]; legitimacy?: string; body: string }>(person, "report-header", "readReport", r.content);
      return { advice: advice(h.fields, h.body), genuine: h.legitimacy ? legitimacy(h.legitimacy).label : "", match: matchOf(h.body) };
    })().catch(() => "failed" as const),
    latexNow<Requirements>(person, { action: "find-report-requirements", report: rn, title: a.role }).then((r) => (Array.isArray(r?.says) ? r : "failed" as const), () => "failed" as const),
  ]);
  return { report, asks };
}

export default function Compare() {
  const { data, person, root, fresh, go } = useApp();
  const [keys, setKeys] = useState(() => readPicks(person));
  const choose = (next: string[]) => { setKeys(next); savePicks(person, next); };
  const { found, lost } = useMemo(() => findPicked(keys, data.applications, data.inbox), [keys, data]);

  // Reports are read once per job, and again after a new check gave it another report.
  const [read, setRead] = useState<Record<string, Read>>({});
  const asked = useRef(new Set<string>());
  const idOf = (a: Application) => `${a.n} ${reportNum(a) ?? ""}`;
  const apps = found.flatMap((f) => (f.app ? [f.app] : []));
  const need = apps.map(idOf).join("\n");
  const now = useRef(apps); now.current = apps;
  const load = useCallback((again: boolean) => {
    for (const a of now.current) {
      const id = idOf(a);
      if (asked.current.has(id) && !again) continue;
      asked.current.add(id);
      readJob(person, a).then((r) => setRead((all) => ({ ...all, [id]: r })));
    }
  }, [person]);
  useEffect(() => { load(false); }, [load, need]);
  useEffect(() => onConnected(() => load(true)), [load]);

  const jobs = found.flatMap((f) => (f.job ? [f.job] : []));
  // The same key as the inbox uses, so what it has read already is there at once.
  const sig = useMemo(() => data.inbox.filter((j) => !j.done).map((j) => j.url).join("\n"), [data.inbox]);
  const req = useRequirements(person, sig, jobs.length > 0);
  const toRead = jobs.filter((j) => canRead(j.url) && !req.jobs[j.url]?.read && !req.failed[j.url]);

  const sides = found.map((f): Side => {
    if (f.app) return { key: f.key, checked: true, score: scoreOf(f.app.score), location: f.app.location || undefined, report: read[idOf(f.app)]?.report, asks: read[idOf(f.app)]?.asks };
    const j = f.job, closes = closesAt(j);
    return {
      key: f.key, checked: false, score: null, report: null, pay: j.compensation || undefined,
      // Campus jobs keep their closing date in the place; it has a row of its own.
      location: (j.location ?? "").split(/\s*[·|]\s*/).filter((x) => x && !/^apply (?:by|before)\b/i.test(x)).join(" · ") || undefined,
      closes: closes ? `${shortDay(closes)}${closes.getTime() < Date.now() ? " (closed)" : ""}` : undefined,
      asks: req.jobs[j.url] ?? (req.state === "loading" ? undefined : req.state === "failed" ? "failed" : null),
    };
  });
  const [onlyDiff, setOnlyDiff] = useState(false);
  const [quotes, setQuotes] = useState(false);
  const parts = compare(sides);
  const same = parts.reduce((n, p) => n + p.rows.filter((r) => r.same).length, 0);
  const shown = parts.map((p) => ({ ...p, rows: p.rows.filter((r) => !onlyDiff || !r.same) })).filter((p) => p.rows.length);
  const failed = sides.some((s) => s.report === "failed" || s.asks === "failed");

  const shortlist = useShortlist(person);
  const has = new Set(found.map((f) => f.key));
  const more = data.applications.filter((a) => !has.has(jobKey(a.n))).reverse();
  const starred = data.inbox.filter((j) => !j.done && !has.has(inboxKey(j.url)) && shortlist.some((s) => s.url === j.url));
  const adder = found.length < MOST && more.length + starred.length > 0 && (
    <select className="input cmp-add" aria-label="Add a job to compare" value="" onChange={(e) => e.target.value && choose([...found.map((f) => f.key), e.target.value])}>
      <option value="">Add a job…</option>
      {more.length > 0 && <optgroup label="My jobs">{more.map((a) => <option key={a.n} value={jobKey(a.n)}>{a.company}, {a.role}</option>)}</optgroup>}
      {starred.length > 0 && <optgroup label="Shortlisted in Find jobs">{starred.map((j) => <option key={j.url} value={inboxKey(j.url)}>{j.company}, {j.role}</option>)}</optgroup>}
    </select>
  );

  const openPosting = (j: InboxJob) => {
    if (j.url.startsWith("local:jds/")) openFile(joinPath(dataRootOf(root, person), "jds", j.url.slice(10)), j.role || j.company);
    else if (isHaveloc(j.url)) openHaveloc(person, j.url);
    else openUrl(j.url).catch((e) => fail("Could not open the posting", e));
  };

  return (
    <div className="page on cmp-page">
      <h1>Compare jobs</h1>
      <p className="lead">What is known about each job, side by side. Job Desk doesn't pick one for you.</p>
      {lost > 0 && fresh && <p className="small" role="status">{lost === 1 ? "One job you chose is" : `${lost} jobs you chose are`} no longer in your lists.</p>}
      {found.length < 2 ? (
        <div className="card"><Empty icon="compare" title={found.length ? "Add one more job" : "Choose the jobs to compare"}>
          <p>{found.length ? `${found[0].app?.company ?? found[0].job?.company} is here already. ` : ""}Take jobs you have checked, or ones you shortlisted with the star in Find jobs.</p>
          <div className="row" style={{ gap: 8, flexWrap: "wrap", justifyContent: "center" }}>{adder}<button className="btn" onClick={() => go({ name: "jobs" })}>Open My jobs</button><button className="btn" onClick={() => go({ name: "find" })}>Open Find jobs</button></div>
        </Empty></div>
      ) : <>
        <div className="row cmp-tools">
          <label className="small"><input type="checkbox" checked={onlyDiff} onChange={(e) => setOnlyDiff(e.target.checked)} />Only show what differs{same > 0 ? ` (${same} ${same === 1 ? "row is" : "rows are"} the same)` : ""}</label>
          <label className="small"><input type="checkbox" checked={quotes} onChange={(e) => setQuotes(e.target.checked)} />Show the postings' own words</label>
          <span style={{ flex: 1 }} />{adder}
        </div>
        {req.reading ? <div className="row tk-read" role="status"><Icon name="loader" size="sm" className="spin" /><span className="small">Reading postings: {req.reading.done} of {req.reading.total}</span><button className="btn ghost" onClick={req.stop}>Stop</button></div>
          : (toRead.length > 0 && req.state !== "loading") || req.note ? <div className="row tk-read">
            {toRead.length > 0 && <button className="btn" onClick={() => req.read(toRead.map((j) => j.url))}><Icon name="eye" size="sm" />Read what {toRead.length === 1 ? "1 job asks" : `${toRead.length} jobs ask`} for</button>}
            <span className="small" role="status">{req.note || "Opens each posting on its job site. Free, no AI, and nothing about you is sent."}</span></div> : null}
        {failed && <div className="row tk-read"><span className="small" role="alert">Some of this couldn't be read.</span><button className="btn ghost" onClick={() => { load(true); if (jobs.length) req.retry(); }}>Try again</button></div>}

        <div className="cmp-wrap" tabIndex={0} role="region" aria-label="Jobs side by side">
          <table className="cmp" style={{ minWidth: `calc(var(--cmp-label) + ${found.length} * var(--cmp-col))` }}>
            <thead><tr><td className="cmp-corner" />
              {found.map((f) => {
                const x = f.app ?? f.job;
                return <th key={f.key} scope="col">
                  <div className="cmp-head"><button className="tk-open" title={f.app ? "Open the job" : "Open the posting"} onClick={() => (f.app ? go({ name: "job", n: f.app.n }) : openPosting(f.job))}>{x.role}</button>
                    <button className="btn ghost" aria-label={`Take ${x.company}, ${x.role} out`} title="Take it out" onClick={() => choose(found.filter((o) => o !== f).map((o) => o.key))}><Icon name="x" size="sm" /></button></div>
                  <div className="small">{x.company}</div>
                  {f.app ? <StatusChip status={f.app.status} /> : <span className="chip plain c-neutral">In your inbox</span>}
                </th>;
              })}
            </tr></thead>
            {shown.map((p) => (
              <tbody key={p.title}>
                <tr className="cmp-part"><th colSpan={found.length + 1} scope="rowgroup"><span>{p.title}</span></th></tr>
                {p.rows.map((r) => <tr key={r.id} data-row={r.id}><th scope="row">{r.label}</th>{r.cells.map((c, i) => <td key={found[i].key}><Said c={c} quotes={quotes} /></td>)}</tr>)}
              </tbody>
            ))}
          </table>
          {shown.length === 0 && <p className="small" style={{ padding: 16 }}>Nothing differs between these jobs.</p>}
        </div>
        <p className="small">The fit comes from each job's report. The rest is found in the postings by simple rules, so the posting itself decides. "Not stated" means the posting was read and doesn't say.</p>
      </>}
    </div>
  );
}

function Said({ c, quotes }: { c: Cell; quotes: boolean }) {
  if (!c.known) return <span className="cmp-not">{c.lines[0]}</span>;
  return <>
    {c.lines.map((l, i) => <div key={i} style={c.tone && (c.toned ? c.toned.includes(l) : i === 0) ? { color: c.tone, fontWeight: 600 } : undefined}>{l}</div>)}
    {quotes && c.quotes.map((q) => <q key={q}>{q}</q>)}
  </>;
}
