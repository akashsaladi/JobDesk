// Insights: how the search is going, which skills keep coming up, and patterns
// in replies and rejections (career-ops needs 5 applications for those).
import { useEffect, useState } from "react";
import { useApp } from "../state";
import { call } from "../engine";
import { Skeleton } from "../ui/bits";
import { Markdown } from "../ui/Markdown";

type Stats = { available: boolean; stats?: { tracker: { total: number; avgScore: number | null; topScore: number | null; activeApps: number }; funnel: { everApplied: number; everResponded: number; everInterview: number; everOffer: number; responseRate: number; interviewRate: number; smallSample: boolean }; followups?: { appliedWithoutFollowup: number } } };
type Gap = { skill: string; reports: number; tier: string; weightedScore: number };
type Upskill = { available: boolean; reason?: string | null; data?: { gaps: Gap[]; metadata: { reportsRead: number } } };
type Patterns = { available: boolean; patterns?: unknown; reason?: string; message?: string };

export default function Insights() {
  const { person } = useApp();
  const [s, setS] = useState<Stats | null>(null);
  const [u, setU] = useState<Upskill | null>(null);
  const [p, setP] = useState<Patterns | null>(null);
  useEffect(() => {
    call<Stats>(person, "stats").then(setS).catch(() => setS({ available: false }));
    call<Upskill>(person, "upskill").then(setU).catch(() => setU({ available: false }));
    call<Patterns>(person, "patterns").then(setP).catch(() => setP({ available: false }));
  }, [person]);

  const st = s?.stats;
  const pct = (x?: number) => (x == null ? "–" : `${Math.round(x <= 1 ? x * 100 : x)}%`);
  const gaps = u?.data?.gaps ?? [];
  const max = Math.max(1, ...gaps.map((g) => g.weightedScore));

  return (
    <div className="page on">
      <h1>Insights</h1>
      <p className="lead">What is working, and what to learn next.</p>
      {!s ? <Skeleton rows={2} /> : !st ? <div className="card small">Not enough data yet. Check a few jobs first.</div> : (
        <>
          <div className="grid" style={{ marginBottom: 18 }}>
            <div className="card stat"><b>{st.tracker.total}</b><span>Jobs checked</span></div>
            <div className="card stat"><b>{st.funnel.everApplied}</b><span>Applied</span></div>
            <div className="card stat"><b>{pct(st.funnel.responseRate)}</b><span>Got a reply</span></div>
            <div className="card stat"><b>{pct(st.funnel.interviewRate)}</b><span>Reached interview</span></div>
            <div className="card stat"><b>{st.tracker.avgScore ?? "–"}</b><span>Average fit</span></div>
          </div>
          <div className="card" style={{ marginBottom: 18 }}>
            <h2>Your funnel</h2>
            {[["Checked", st.tracker.total], ["Applied", st.funnel.everApplied], ["Replied", st.funnel.everResponded], ["Interview", st.funnel.everInterview], ["Offer", st.funnel.everOffer]].map(([l, v]) => (
              <div key={l as string} className="row" style={{ gap: 12, marginBottom: 8 }}>
                <span style={{ width: 80 }} className="small">{l}</span>
                <div className="bar" style={{ flex: 1, margin: 0, height: 10 }}><b style={{ width: `${Math.max(2, (100 * (v as number)) / Math.max(1, st.tracker.total))}%` }} /></div>
                <b style={{ width: 30, textAlign: "right" }}>{v}</b>
              </div>
            ))}
            {st.funnel.smallSample && <p className="small" style={{ margin: "8px 0 0" }}>Still a small sample, so the rates will move a lot.</p>}
            {!!st.followups?.appliedWithoutFollowup && <p className="small" style={{ margin: "6px 0 0" }}>{st.followups.appliedWithoutFollowup} applications have had no follow-up yet.</p>}
          </div>
        </>
      )}
      <div className="card" style={{ marginBottom: 18 }}>
        <h2>Skills that keep coming up</h2>
        {!u ? <Skeleton rows={3} /> : !gaps.length ? <p className="small">{u.reason ?? "No missing skills found in your checked jobs yet."}</p> : (
          <>
            <p className="small" style={{ marginTop: 0 }}>Asked for in jobs you checked, but not on your resume. Learning the top ones lifts the most scores.</p>
            {gaps.slice(0, 10).map((g) => (
              <div key={g.skill} className="row" style={{ gap: 12, marginBottom: 8 }}>
                <b style={{ width: 120 }}>{g.skill}</b>
                <div className="bar" style={{ flex: 1, margin: 0, height: 8 }}><b style={{ width: `${(100 * g.weightedScore) / max}%` }} /></div>
                <span className="small" style={{ width: 90, textAlign: "right" }}>{g.reports} {g.reports === 1 ? "job" : "jobs"}</span>
              </div>
            ))}
          </>
        )}
      </div>
      <div className="card">
        <h2>Patterns</h2>
        {!p ? <Skeleton rows={2} /> : !p.available || !p.patterns
          ? <p className="small">{p.message ?? p.reason ?? "Patterns appear once you have at least 5 applications with outcomes."}</p>
          : typeof p.patterns === "string" ? <Markdown text={p.patterns} /> : <pre className="log">{JSON.stringify(p.patterns, null, 2).slice(0, 4000)}</pre>}
      </div>
    </div>
  );
}
