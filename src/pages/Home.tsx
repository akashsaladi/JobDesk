import { useMemo } from "react";
import { Icon } from "../icons";
import { useApp, scoreOf, reportNum, type Application } from "../state";
import { startRun, useRuns } from "../runs";
import { asButton, companyMark, Score, StatusChip, Skeleton } from "../ui/bits";
import { colorsFor } from "../state";
import { HomeUpkeep } from "./tracker/HomeUpkeep";
import { CheckJob } from "../ui/CheckJob";
import { StartCard } from "../ui/StartCard";
import { needResume } from "../ui/ResumeFirst";
import { niceDate } from "../dates";
import { nextUp, type NextUp } from "../fit";

/** The words of the "Next up" card. Only a good fit is put forward. */
function nextWords({ job, kind, score }: NextUp<Application>) {
  const name = `${job.company}, ${job.role}`;
  const fit = score == null ? "" : ` (${score} out of 5)`;
  if (kind === "good") return { eyebrow: "Next up", title: `Good fit to look at next: ${name}`, text: `Fit ${score} out of 5` };
  if (kind === "unchecked") return { eyebrow: "Not checked yet", title: name, text: "This job has no fit score yet, so Job Desk can't say how well it matches." };
  return {
    eyebrow: "Worth a second look", title: name,
    text: `${kind === "skip" ? `The report advises skipping this one${fit}.` : `Best of the jobs you haven't decided on, but a weak fit${fit}.`} Read the report before you spend time on it.`,
  };
}

export default function Home() {
  const { personName, person, data, fresh, go, refresh } = useApp();
  const runs = useRuns().filter((r) => r.person === person);
  const apps = data.applications;

  const next = useMemo(() => nextUp(apps), [apps]);
  const words = next && nextWords(next);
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
        {count(["Evaluated"])} to decide on · {count(["Applied", "Responded"])} waiting for a reply · {count(["Interview", "Assessment"])} in interviews
      </p>

      <StartCard />

      {next && words && (
        <div className="card next" style={{ marginBottom: 16 }}>
          <div className="row between" style={{ gap: 16 }}>
            <div style={{ minWidth: 0 }}>
              <div className="eyebrow">{words.eyebrow}</div>
              <h2 style={{ margin: 0, overflowWrap: "anywhere" }}>{words.title}</h2>
              <div className="small">{words.text}</div>
            </div>
            <button className="btn primary pill" onClick={() => go({ name: "job", n: next.job.n })}>Open <span className="arr"><Icon name="arrow" size="sm" /></span></button>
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
        <div className="card stat"><b>{apps.filter((a) => scoreOf(a.score) != null).length}</b><span>Jobs checked</span></div>
        <div className="card stat"><b>{count(["Evaluated"])}</b><span>To decide on</span></div>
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

/** `picked`: the row is being chosen from a list instead of opened. */
export function JobRow({ a, onOpen, picked, off }: { a: Application; onOpen: () => void; picked?: boolean; off?: boolean }) {
  const [c1, c2] = colorsFor(a.company);
  return (
    <div className={`item job${picked ? " cmp-on" : ""}`} {...asButton(onOpen)} {...(picked == null ? {} : { role: "checkbox", "aria-checked": picked, "aria-disabled": off })}>
      <div className="co" style={{ background: `linear-gradient(135deg, ${c1}, ${c2})` }}>{companyMark(a.company)}</div>
      <div style={{ minWidth: 0 }}><div className="t">{a.role}</div><div className="s">{a.company}{a.location ? ` · ${a.location}` : ""} · {niceDate(a.date)}</div></div>
      <StatusChip status={a.status} />
      <Score value={scoreOf(a.score)} />
      {picked == null ? <Icon name="right" size="sm" style={{ color: "var(--faint)" }} /> : <span className="cmp-box" aria-hidden="true">{picked && <Icon name="check" size="sm" />}</span>}
    </div>
  );
}
