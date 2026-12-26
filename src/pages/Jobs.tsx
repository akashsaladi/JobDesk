import { useMemo, useState } from "react";
import { Icon } from "../icons";
import { useApp, scoreOf } from "../state";
import { Skeleton } from "../ui/bits";
import { JobRow } from "./Home";
import { JobsUpkeep } from "./tracker/Upkeep";

const FILTERS: [string, string, string[]][] = [
  ["all", "All", []],
  ["ready", "Not applied yet", ["Evaluated"]],
  ["waiting", "Waiting for reply", ["Applied", "Responded"]],
  ["interviews", "Interviews", ["Assessment", "Interview", "Offer", "Hired"]],
  ["closed", "Closed", ["Rejected", "Discarded", "SKIP"]],
];

export default function Jobs() {
  const { data, fresh, go, loading, refresh } = useApp();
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
        <button className="btn ghost" onClick={() => refresh()} title="Reload from the tracker"><Icon name="refresh" size="sm" className={loading ? "spin" : ""} />Reload</button></div>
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
          <input className="input search-in" placeholder="Search company or role" value={q} onChange={(e) => setQ(e.target.value)} />
          <div className="seg" role="group" aria-label="Sort by" style={{ flexShrink: 0, whiteSpace: "nowrap" }}><button className={sort === "new" ? "on" : ""} aria-pressed={sort === "new"} onClick={() => setSort("new")}>Newest</button><button className={sort === "fit" ? "on" : ""} aria-pressed={sort === "fit"} onClick={() => setSort("fit")}>Best fit</button></div>
        </div>
      </div>
      {!fresh && data.applications.length === 0 ? <Skeleton rows={5} /> :
        list.length === 0 ? <div className="card" style={{ textAlign: "center", color: "var(--muted)" }}>{data.applications.length ? "No jobs match." : "No jobs yet. Check one from Home."}</div> :
          <div className="list">{list.map((a) => <JobRow key={a.n} a={a} onOpen={() => go({ name: "job", n: a.n })} />)}</div>}
    </div>
  );
}
