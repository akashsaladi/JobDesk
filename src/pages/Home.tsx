import { useMemo } from "react";
import { Icon } from "../icons";
import { useApp, scoreOf, reportNum, type Application } from "../state";
import { startRun, useRuns } from "../runs";
import { companyMark, Score, StatusChip, Skeleton } from "../ui/bits";
import { colorsFor } from "../state";
import { HomeUpkeep } from "./tracker/HomeUpkeep";
import { CheckJob } from "../ui/CheckJob";
import { StartCard } from "../ui/StartCard";
import { needResume } from "../ui/ResumeFirst";

export default function Home() {
  const { personName, person, data, fresh, go, refresh } = useApp();
  const runs = useRuns().filter((r) => r.person === person);
  const apps = data.applications;

  const next = useMemo(() => apps.filter((a) => a.status === "Evaluated").sort((a, b) => (scoreOf(b.score) ?? 0) - (scoreOf(a.score) ?? 0))[0], [apps]);
  const count = (s: string[]) => apps.filter((a) => s.includes(a.status)).length;
  const hour = new Date().getHours();
  const hello = hour < 12 ? "Good morning" : hour < 17 ? "Good afternoon" : "Good evening";
  const recent = [...apps].reverse().slice(0, 6);

  const check = async (url: string, host: string) => {
    if (await needResume(person)) return;
    startRun({
      person, kind: "evaluate", input: url, label: host,
      onDone: () => refresh(),
      actions: (r) => [{ label: "Open the job", primary: true, run: () => openReport(r.reportN) }],
    });
  };
  const openReport = (rn?: number) => {
    const a = rn ? data.applications.find((x) => Number(reportNum(x)) === rn) : undefined;
    go(a ? { name: "job", n: a.n } : { name: "jobs" });
  };

  return (
    <div className="page on">
      <h1>{hello}, {personName.split(" ")[0]}</h1>
      <p className="lead">
        {count(["Evaluated"])} ready to apply · {count(["Applied", "Responded"])} waiting for a reply · {count(["Interview", "Assessment"])} in interviews
      </p>

      <StartCard />

      {next && (
        <div className="card next" style={{ marginBottom: 16 }}>
          <div className="row between" style={{ gap: 16 }}>
            <div style={{ minWidth: 0 }}>
              <div className="eyebrow">Next up</div>
              <h2 style={{ margin: 0 }}>Apply to {next.company}, {next.role}</h2>
              <div className="small">Fit {scoreOf(next.score) ?? "?"} out of 5{next.notes ? ` · ${next.notes.split(";")[0]}` : ""}</div>
            </div>
            <button className="btn primary pill" onClick={() => go({ name: "job", n: next.n })}>Open <span className="arr"><Icon name="arrow" size="sm" /></span></button>
          </div>
        </div>
      )}

      <div className="card" style={{ marginBottom: 16 }}>
        <h2>Check a new job</h2>
        <CheckJob onCheck={check} />
        <div className="small" style={{ marginTop: 8 }}>Job Desk reads the posting (and, for a link, makes sure it is still open), then scores how well it matches your resume. It takes 2 to 4 minutes, and you can keep working meanwhile.</div>
      </div>

      {runs.some((r) => r.state === "running") && (
        <div className="stack" style={{ gap: 8, marginBottom: 16 }}>
          {runs.filter((r) => r.state === "running").map((r) => (
            <div key={r.id} className="run-row fade-in">
              <Icon name="loader" className="spin" />
              <div style={{ flex: 1, minWidth: 0 }}><b>{r.label}</b><div className="small">{r.step}</div></div>
              <button className="btn ghost" onClick={() => r.cancel?.()}>Stop</button>
            </div>
          ))}
        </div>
      )}

      <HomeUpkeep />

      <div className="grid" style={{ marginBottom: 22 }}>
        <div className="card stat"><b>{apps.length}</b><span>Jobs checked</span></div>
        <div className="card stat"><b>{count(["Evaluated"])}</b><span>Ready to apply</span></div>
        <div className="card stat"><b>{count(["Applied", "Responded", "Assessment", "Interview", "Offer", "Hired"])}</b><span>Applied</span></div>
        <div className="card stat"><b>{count(["Interview", "Assessment", "Offer", "Hired"])}</b><span>Interviews</span></div>
      </div>

      <div className="row between" style={{ marginBottom: 10 }}>
        <h2 style={{ margin: 0 }}>Recent jobs</h2>
        <button className="link-btn" onClick={() => go({ name: "jobs" })}>See all</button>
      </div>
      {!fresh && apps.length === 0 ? <Skeleton rows={3} /> : apps.length === 0 ? (
        <div className="card" style={{ textAlign: "center", color: "var(--muted)" }}>No jobs yet. Paste a job link above to check your first one.</div>
      ) : (
        <div className="list">{recent.map((a) => <JobRow key={a.n} a={a} onOpen={() => go({ name: "job", n: a.n })} />)}</div>
      )}
    </div>
  );
}

export function JobRow({ a, onOpen }: { a: Application; onOpen: () => void }) {
  const [c1, c2] = colorsFor(a.company);
  return (
    <div className="item job" onClick={onOpen} role="button" tabIndex={0} onKeyDown={(e) => e.key === "Enter" && onOpen()}>
      <div className="co" style={{ background: `linear-gradient(135deg, ${c1}, ${c2})` }}>{companyMark(a.company)}</div>
      <div style={{ minWidth: 0 }}><div className="t">{a.role}</div><div className="s">{a.company}{a.location ? ` · ${a.location}` : ""} · {a.date}</div></div>
      <StatusChip status={a.status} />
      <Score value={scoreOf(a.score)} />
      <Icon name="right" size="sm" style={{ color: "var(--faint)" }} />
    </div>
  );
}
