import { useMemo, useState } from "react";
import { Icon } from "../icons";
import { useApp, scoreOf } from "../state";
import { Skeleton } from "../ui/bits";
import { JobRow } from "./Home";
import { jobKey, MOST } from "../compare";
import { savePicks } from "./compare-picks";
import { JobsUpkeep } from "./tracker/Upkeep";

const FILTERS: [string, string, string[]][] = [
  ["all", "All", []],
  ["ready", "Not applied yet", ["Evaluated"]],
  ["waiting", "Waiting for reply", ["Applied", "Responded"]],
  ["interviews", "Interviews", ["Assessment", "Interview", "Offer", "Hired"]],
  ["closed", "Closed", ["Rejected", "Discarded", "SKIP"]],
];

export default function Jobs() {
  const { data, person, fresh, go, loading, refresh } = useApp();
  // Choosing jobs to compare. null: rows open the job, as always.
  const [picks, setPicks] = useState<string[] | null>(null);
  const pick = (n: string) => setPicks((p) => (!p ? p : p.includes(n) ? p.filter((x) => x !== n) : p.length < MOST ? [...p, n] : p));
  const [f, setF] = useState("all");
  const [q, setQ] = useState("");
  const [sort, setSort] = useState<"new" | "fit">("new");
  const list = useMemo(() => {
    const st = FILTERS.find((x) => x[0] === f)![2];
    const s = q.trim().toLowerCase();
    const rows = data.applications.filter((a) => (!st.length || st.includes(a.status)) && (!s || `${a.company} ${a.role} ${a.notes}`.toLowerCase().includes(s)));
    return sort === "fit" ? rows.sort((a, b) => (scoreOf(b.score) ?? 0) - (scoreOf(a.score) ?? 0)) : rows.reverse();
  }, [data, f, q, sort]);

  return (
    <div className="page on">
      <div className="row between"><h1>My jobs</h1>
        <div className="row" style={{ gap: 8 }}>
          {data.applications.length > 1 && !picks && <button className="btn" onClick={() => setPicks([])}><Icon name="compare" size="sm" />Compare jobs</button>}
          <button className="btn ghost" onClick={() => refresh()} title="Reload from the tracker"><Icon name="refresh" size="sm" className={loading ? "spin" : ""} />Reload</button></div></div>
      <p className="lead">Every job you have checked, {sort === "fit" ? "best fit first" : "newest first"}.</p>
      <JobsUpkeep />
      <div className="row between" style={{ marginBottom: 14, flexWrap: "wrap", gap: 10 }}>
        <div className="filters">
          {FILTERS.map(([id, label, st]) => {
            const n = st.length ? data.applications.filter((a) => st.includes(a.status)).length : data.applications.length;
            return <button key={id} className="filter" aria-pressed={f === id} style={f === id ? { background: "var(--brand-soft)", color: "var(--brand)", boxShadow: "0 0 0 1px var(--brand)" } : undefined} onClick={() => setF(id)}>{label} {n}</button>;
          })}
        </div>
        <div className="row" style={{ gap: 8 }}>
          <input className="input search-in" aria-label="Search company or role" placeholder="Search company or role" value={q} onChange={(e) => setQ(e.target.value)} />
          <div className="seg" role="group" aria-label="Sort by" style={{ flexShrink: 0, whiteSpace: "nowrap" }}><button className={sort === "new" ? "on" : ""} aria-pressed={sort === "new"} onClick={() => setSort("new")}>Newest</button><button className={sort === "fit" ? "on" : ""} aria-pressed={sort === "fit"} onClick={() => setSort("fit")}>Best fit</button></div>
        </div>
      </div>
      {!fresh && data.applications.length === 0 ? <Skeleton rows={5} /> :
        list.length === 0 ? <div className="card" style={{ textAlign: "center", color: "var(--muted)" }}>{data.applications.length ? "No jobs match." : "No jobs yet. Check one from Home."}</div> :
          <div className="list">{list.map((a) => picks
            ? <JobRow key={a.n} a={a} picked={picks.includes(a.n)} off={picks.length >= MOST && !picks.includes(a.n)} onOpen={() => pick(a.n)} />
            : <JobRow key={a.n} a={a} onOpen={() => go({ name: "job", n: a.n })} />)}</div>}
      {picks && (
        <div className="cmp-bar" role="group" aria-label="Compare jobs">
          <span role="status">{picks.length === 0 ? `Choose 2 to ${MOST} jobs from the list.` : `${picks.length} chosen${picks.length === 1 ? ". Choose at least one more." : picks.length >= MOST ? ", the most that fit side by side." : "."}`}</span>
          <div className="row" style={{ gap: 8 }}>
            <button className="btn ghost" onClick={() => setPicks(null)}>Cancel</button>
            <button className="btn primary" disabled={picks.length < 2} onClick={() => { savePicks(person, picks.map(jobKey)); go({ name: "compare" }); }}>Compare</button>
          </div>
        </div>
      )}
    </div>
  );
}
