// Insights: how the search is going, which skills keep coming up, and patterns
// in replies and rejections (career-ops needs 5 applications for those).
import { useCallback, useEffect, useRef, useState } from "react";
import { useApp } from "../state";
import { call } from "../engine";
import { Skeleton, statusLabel } from "../ui/bits";
import { Markdown } from "../ui/Markdown";
import "../ui/trust.css";

type Stats = { available: boolean; stats?: null | { tracker: { total: number; avgScore: number | null; topScore: number | null; activeApps: number }; funnel: { everApplied: number; everResponded: number; everInterview: number; everOffer: number; responseRate: number; interviewRate: number; smallSample: boolean }; followups?: { appliedWithoutFollowup: number } } };
type Gap = { skill: string; reports: number; tier: string; weightedScore: number };
type Upskill = { available: boolean; reason?: string | null; data?: { error?: string; gaps?: Gap[] } | null };
type Patterns = { available: boolean; patterns?: unknown };

/** One of the reads on this screen. "failed": no answer, or the engine could not work it out. */
function useRead<T extends { available: boolean }>(person: string, route: string) {
  const [got, setGot] = useState<T | "failed" | null>(null);
  const asked = useRef(0);
  const again = useCallback(() => {
    const mine = ++asked.current;
    const end = (x: T | "failed") => { if (asked.current === mine) setGot(x); };
    setGot(null);
    call<T>(person, route).then((r) => end(r?.available === true ? r : "failed"), () => end("failed"));
  }, [person, route]);
  useEffect(() => { again(); return () => { asked.current++; }; }, [again]);
  return { got, again };
}
const Unread = ({ what, again }: { what: string; again: () => void }) => (
  <div role="alert"><p className="small" style={{ marginTop: 0 }}>{what} could not be read.</p><button className="btn" onClick={again}>Try again</button></div>
);

export default function Insights() {
  const { person } = useApp();
  const { got: s, again: readStats } = useRead<Stats>(person, "stats");
  const { got: u, again: readSkills } = useRead<Upskill>(person, "upskill");
  const { got: p, again: readPatterns } = useRead<Patterns>(person, "patterns");

  const st = s && s !== "failed" && s.stats?.tracker?.total && s.stats.funnel ? s.stats : null;
  // The engine's rates are already out of 100.
  const pct = (x?: number) => (x == null ? "–" : `${Math.round(x)}%`);
  const skills = u && u !== "failed" ? u.data : null;
  const gaps = skills?.gaps ?? [];
  const noFollowup = st?.followups?.appliedWithoutFollowup ?? 0;
  const max = Math.max(1, ...gaps.map((g) => g.weightedScore));

  return (
    <div className="page on">
      <h1>Insights</h1>
      <p className="lead">What is working, and what to learn next.</p>
      {!s ? <Skeleton rows={2} /> : s === "failed" ? <div className="card"><Unread what="Your numbers" again={readStats} /></div> : !st ? <div className="card small">Not enough data yet. Check a few jobs first.</div> : (
        <>
          <div className="grid" style={{ marginBottom: 18 }}>
            <div className="card stat"><b>{st.tracker.total}</b><span>In My jobs</span></div>
            <div className="card stat"><b>{st.funnel.everApplied}</b><span>Applied</span></div>
            <div className="card stat"><b>{pct(st.funnel.responseRate)}</b><span>Got a reply</span></div>
            <div className="card stat"><b>{pct(st.funnel.interviewRate)}</b><span>Reached interview</span></div>
            <div className="card stat"><b>{typeof st.tracker.avgScore === "number" ? st.tracker.avgScore.toFixed(1) : st.tracker.avgScore ?? "–"}</b><span>Average fit</span></div>
          </div>
          <div className="card" style={{ marginBottom: 18 }}>
            <h2>Your funnel</h2>
            {([["My jobs", st.tracker.total], ["Applied", st.funnel.everApplied], ["Replied", st.funnel.everResponded], ["Interview", st.funnel.everInterview], ["Offer", st.funnel.everOffer]] as [string, number][]).map(([l, v]) => (
              <div key={l} className="row" role="img" aria-label={l === "My jobs" ? `In My jobs: ${v}` : `${l}: ${v} of ${st.tracker.total}`} style={{ gap: 12, marginBottom: 8 }}>
                <span style={{ width: 80 }} className="small">{l}</span>
                <div className="bar" style={{ flex: 1, margin: 0, height: 10 }}><b style={{ width: v > 0 ? `${Math.min(100, Math.max(2, (100 * v) / st.tracker.total))}%` : 0 }} /></div>
                <b style={{ width: 30, textAlign: "right" }}>{v}</b>
              </div>
            ))}
            {st.funnel.smallSample && <p className="small" style={{ margin: "8px 0 0" }}>Still a small sample, so the rates will move a lot.</p>}
            {noFollowup > 0 && <p className="small" style={{ margin: "6px 0 0" }}>{noFollowup} {noFollowup === 1 ? "application has" : "applications have"} had no follow-up yet.</p>}
          </div>
        </>
      )}
      <div className="card" style={{ marginBottom: 18 }}>
        <h2>Skills that keep coming up</h2>
        {!u ? <Skeleton rows={3} /> : u === "failed" ? <Unread what="The skills" again={readSkills} /> : !gaps.length ? <p className="small">{skills?.error ? "Not enough data yet. Check a few more jobs first." : "No missing skills found in your checked jobs yet."}</p> : (
          <>
            <p className="small" style={{ marginTop: 0 }}>Asked for in jobs you checked, but not on your resume. Skills asked for often come first, and jobs with a low fit count for more.</p>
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
        {!p ? <Skeleton rows={2} /> : p === "failed" || !p.patterns ? <Unread what="The patterns" again={readPatterns} />
          : typeof p.patterns === "string" ? <Markdown text={p.patterns} /> : <PatternsFound found={p.patterns} again={readPatterns} />}
      </div>
    </div>
  );
}

const sent = (n: number) => `${n} sent ${n === 1 ? "application" : "applications"}`;
const isNum = (x: unknown): x is number => typeof x === "number" && Number.isFinite(x);
const rows = (x: any): any[] => (Array.isArray(x) ? x.filter((r) => r && typeof r === "object") : []);
const text = (x: unknown) => (typeof x === "string" ? x.replaceAll(" -- ", ": ").replaceAll("portals.yml", "your job preferences") : "");
const OUTCOMES = [["positive", "Moved forward"], ["awaiting", "Waiting for a reply"], ["negative", "Not selected"]];

/** What analyze-patterns.mjs found, in words. Any part of it may be missing. */
function PatternsFound({ found, again }: { found: any; again: () => void }) {
  if (found.error) {
    const few = isNum(found.current) || found.noData || /not enough|no applications/i.test(String(found.error));
    if (!few) return <Unread what="The patterns" again={again} />;
    return <p className="small">Not enough applications yet. Patterns need {sent(isNum(found.threshold) ? found.threshold : 5)}{isNum(found.current) ? `; you have sent ${found.current}` : ""}.</p>;
  }
  const states = Object.entries(found.funnel ?? {}).filter((e): e is [string, number] => isNum(e[1]) && e[1] > 0)
    .map(([k, n]) => `${statusLabel(k === "skip" ? "SKIP" : k.charAt(0).toUpperCase() + k.slice(1))}: ${n}`);
  const fits = OUTCOMES.map(([k, label]) => ({ label, s: found.scoreComparison?.[k] })).filter(({ s }) => isNum(s?.avg) && s.count > 0);
  const advice = rows(found.recommendations).filter((r) => text(r.action));
  const missing = rows(found.techStackGaps).filter((g) => typeof g.skill === "string").slice(0, 5).map((g) => g.skill);
  const total = found.metadata?.total;
  return (
    <div className="patterns">
      {isNum(total) && <p className="small" style={{ marginTop: 0 }}>From {total} {total === 1 ? "job" : "jobs"} in My jobs.</p>}
      <h3>What to try</h3>
      {advice.length ? <ul>{advice.map((r, i) => <li key={i}>{text(r.action)}{text(r.reasoning) && <div className="small">{text(r.reasoning)}</div>}</li>)}</ul>
        : <p className="small">Nothing stands out yet.</p>}
      {fits.length > 0 && <><h3>Average fit by result</h3><ul>{fits.map(({ label, s }) => <li key={label}>{label}: {s.avg} out of 5 ({s.count} {s.count === 1 ? "job" : "jobs"})</li>)}</ul></>}
      {states.length > 0 && <><h3>Where your jobs are now</h3><p className="small">{states.join(" · ")}</p></>}
      {missing.length > 0 && <><h3>Skills missing in jobs that didn't work out</h3><p className="small">{missing.join(", ")}</p></>}
      <details className="full-data"><summary>Show the full data</summary><pre className="log">{JSON.stringify(found, null, 2)}</pre></details>
    </div>
  );
}
