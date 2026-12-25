// What one job asks for, against what the person has, with questions and a test for it.
// What to do tonight comes first; the rest is there to look through.
import { useCallback, useEffect, useState, useSyncExternalStore } from "react";
import { useApp, type Application } from "../../state";
import { cliId, task } from "../../runs";
import { Icon } from "../../icons";
import { Empty, Skeleton } from "../../ui/bits";
import { fail } from "../../ui/notify";
import { kit, kitNow, prepGo, reportPath } from "./common";
import "./job-pack.css";

type Skill = { name: string; need: "must" | "nice"; quote: string; from: "posting" | "report"; have: "strong" | "some" | "none"; evidence: string; gap: string };
type Question = { q: string; points: string[]; topic: string; level: "basic" | "medium" | "hard"; why: string };
type Step =
  | { do: "learn"; skill: string; have: "some" | "none"; gap: string }
  | { do: "practise"; project: string; questions: string[] }
  | { do: "test"; count: number };
export type Pack = {
  company: string; role: string; date: string; changed: boolean; leftOut: number;
  handed: { questions: boolean; test: boolean };
  skills: Skill[]; questions: Question[]; test: { section: string }[]; ask: string[]; tonight: Step[];
};

// The jobs being prepared now. Kept outside the component, so the button still knows after
// a look at another page.
const making = new Set<string>();
const subs = new Set<() => void>();
const setMaking = (key: string, on: boolean) => { if (on) making.add(key); else making.delete(key); subs.forEach((f) => f()); };
const subscribe = (f: () => void) => { subs.add(f); return () => { subs.delete(f); }; };

export default function JobPack({ job }: { job: Application }) {
  const { person } = useApp();
  const key = `${person}\n${job.company}\n${job.role}`;
  const busy = useSyncExternalStore(subscribe, () => making.has(key));
  const [got, setGot] = useState<{ key: string; pack: Pack | null; error?: string } | null>(null);
  const [tries, setTries] = useState(0);
  const report = reportPath(job);

  // Reads it again when a run ends, whoever started it.
  useEffect(() => {
    let on = true;
    kitNow<{ pack?: Pack | null }>(person, { action: "kit-pack", company: job.company, role: job.role })
      .then((r) => { if (on) setGot({ key, pack: r.pack ?? null }); })
      .catch((e) => { if (on) setGot({ key, pack: null, error: e instanceof Error ? e.message : String(e) }); });
    return () => { on = false; };
  }, [person, key, job.company, job.role, busy, tries]);

  const make = (): void => {
    if (making.has(key)) return;
    setMaking(key, true);
    task({
      title: `Getting you ready for ${job.company}`, typical: 240, failTitle: `Could not prepare you for ${job.company}`,
      work: async (step, onCancel) => {
        const h = await kit<{ pack: Pack }>(person, { action: "kit-pack-make", company: job.company, role: job.role, report, cli: cliId() }, (e) => { if (e.type === "status") step(e.label); });
        onCancel(h.cancel);
        return h.done;
      },
      done: (r) => ({ title: `Your preparation for ${job.company} is ready`, desc: `${r.pack.questions.length} questions, and what to do tonight.` }),
      again: make,
    }).finally(() => setMaking(key, false));
  };
  const share = useCallback(async () => {
    try {
      const r = await kitNow<{ pack: Pack }>(person, { action: "kit-pack-share", company: job.company, role: job.role });
      setGot({ key, pack: r.pack });
    } catch (e) { fail("Could not add them", e); }
  }, [person, key, job.company, job.role]);

  if (got?.key !== key) return <Skeleton rows={3} />;
  if (got.error) return <Empty icon="alert" title="Could not open this"><p className="small">{got.error}</p><button className="btn" onClick={() => setTries((n) => n + 1)}>Try again</button></Empty>;
  if (!got.pack) return (
    <div className="card jp-start">
      <h2>Prepare for {job.role} at {job.company}</h2>
      <p>Job Desk reads this job and your resume side by side. You get:</p>
      <ul>
        <li>what the job asks for, and the line in your resume that shows you have it</li>
        <li>what is missing, and what to do about it before the interview</li>
        <li>likely questions about your own projects, and a short test on the skills</li>
      </ul>
      {report
        ? <><button className="btn primary" disabled={busy} onClick={make}><Icon name={busy ? "loader" : "target"} size="sm" />{busy ? "Preparing you…" : "Prepare me for this job"}</button>
          <p className="small">{busy ? "You can look at other pages. It carries on, and tells you when it's ready." : "It takes a few minutes and uses your AI plan once, or twice when too little of the first answer fits your resume."}</p></>
        : <p className="small"><b>Check this job first.</b> Then Job Desk knows what it asks for and can prepare you.</p>}
    </div>
  );
  return <PackView pack={got.pack} n={job.n} busy={busy} onMake={report ? make : undefined} onShare={share} />;
}

const GROUPS: [Skill["have"], string, string, string][] = [
  ["strong", "You have it", "check-c", "Say these with the proof next to them."],
  ["some", "You have part of it", "compare", "Say what you did, and be open about the rest."],
  ["none", "Missing", "flag", "Your resume doesn't show these. Know what to say when they come up."],
];
const LEVEL = { basic: "Basic", medium: "Medium", hard: "Hard" };
const day = (iso: string) => new Date(`${iso}T00:00:00`).toLocaleDateString(undefined, { day: "numeric", month: "long" });
const many = (n: number, one: string) => `${n} ${one}${n === 1 ? "" : "s"}`;

/** A pack on the screen. `n` is the job's tracker number. */
export function PackView({ pack, n, busy, onMake, onShare }: { pack: Pack; n: string; busy: boolean; onMake?: () => void; onShare: () => void }) {
  const practise = (questions: string[]) => prepGo({ tab: "practice", job: n, questions });
  const missed = (pack.questions.length > 0 && !pack.handed.questions) || (pack.test.length > 0 && !pack.handed.test);
  const again = onMake && <button className="btn" disabled={busy} onClick={onMake}><Icon name={busy ? "loader" : "refresh"} size="sm" />{busy ? "Preparing you…" : "Make it again"}</button>;
  const sections = [...new Set(pack.test.map((t) => t.section))];
  return (
    <div className="jp stack">
      {pack.tonight.length > 0 && <section className="card next" aria-label="What to do tonight">
        <div className="eyebrow">Tonight</div>
        <ol className="jp-tonight">
          {pack.tonight.slice(0, 3).map((s) => <li key={s.do}><Tonight step={s} n={n} onPractise={practise} /></li>)}
        </ol>
      </section>}

      {pack.changed && <div className="jp-note" role="status">
        <span>Your resume changed since this was made. Make it again to use the new one. That uses your AI plan.</span>{again}
      </div>}

      {pack.skills.length > 0 && <section>
        <h2>What this job asks for</h2>
        {GROUPS.map(([have, label, icon, hint]) => {
          const list = pack.skills.filter((s) => s.have === have).sort((a, b) => Number(b.need === "must") - Number(a.need === "must"));
          return list.length > 0 && <div key={have} className={`jp-group ${have}`}>
            <h3><Icon name={icon} size="sm" />{label} <span>{list.length}</span></h3>
            <p className="small">{hint}</p>
            <ul className="list jp-skills">{list.map((s) => <SkillRow key={s.name} s={s} />)}</ul>
          </div>;
        })}
      </section>}

      {pack.questions.length > 0 && <section>
        <div className="row between jp-head">
          <h2>Questions you may get</h2>
          <div className="row">
            {pack.handed.questions && <button className="btn" onClick={() => prepGo({ tab: "questions", job: n })}><Icon name="calendar" size="sm" />Practise a few each day</button>}
            <button className="btn primary" onClick={() => practise(pack.questions.map((q) => q.q))}><Icon name="mic" size="sm" />Practise these</button>
          </div>
        </div>
        <p className="small">Made from this job and your resume, so the real ones will differ. Answer out loud first, then open one to compare. The practice interview uses your AI plan for each answer.</p>
        <div className="list">{pack.questions.map((q) => (
          <details key={q.q} className="jp-q">
            <summary><Icon name="right" size="sm" /><span>{q.q}</span><span className="chip plain c-neutral">{LEVEL[q.level]}</span></summary>
            <div>
              <b className="small">A good answer has</b>
              <ul>{q.points.map((p) => <li key={p}>{p}</li>)}</ul>
              <p className="small">Topic: {q.topic}. {q.why}</p>
            </div>
          </details>
        ))}</div>
      </section>}

      {pack.test.length > 0 && <section>
        <div className="row between jp-head">
          <h2>Test yourself</h2>
          {pack.handed.test && <button className="btn" onClick={() => prepGo({ tab: "tests", job: n })}><Icon name="clock" size="sm" />Take the test</button>}
        </div>
        <p className="small">{many(pack.test.length, "question")} to choose an answer for, on {sections.join(", ")}.</p>
      </section>}

      {pack.ask.length > 0 && <section>
        <h2>What to ask them</h2>
        <p className="small">Pick one or two for the end, when they ask if you have questions.</p>
        <ul className="card jp-ask">{pack.ask.map((q) => <li key={q}>{q}</li>)}</ul>
      </section>}

      {missed && <div className="jp-note"><span>Some of this could not be added to your daily practice or your tests.</span><button className="btn" onClick={onShare}>Add it now</button></div>}
      <div className="row between jp-foot">
        <span className="small">Made on {day(pack.date)}.{pack.leftOut > 0 && ` ${many(pack.leftOut, "item")} left out: not backed up by your resume or the posting, or not complete.`}</span>
        {!pack.changed && again}
      </div>
    </div>
  );
}

function Tonight({ step: s, n, onPractise }: { step: Step; n: string; onPractise: (q: string[]) => void }) {
  if (s.do === "learn") return <div><b>{s.have === "none" ? `Close the biggest gap: ${s.skill}` : `Get surer about ${s.skill}`}</b><p>{s.gap}</p></div>;
  if (s.do === "practise") return <>
    <div><b>Answer {many(s.questions.length, "question")} out loud{s.project && `, starting with ${s.project}`}</b><p>{s.questions[0]}</p></div>
    <button className="btn primary" onClick={() => onPractise(s.questions)}><Icon name="mic" size="sm" />{s.questions.length === 1 ? "Practise it" : `Practise ${s.questions.length}`}</button>
  </>;
  return <>
    <div><b>Take the short test</b><p>{many(s.count, "question")} on what this job asks for. It shows what to read once more.</p></div>
    <button className="btn" onClick={() => prepGo({ tab: "tests", job: n })}><Icon name="clock" size="sm" />Start the test</button>
  </>;
}

function SkillRow({ s }: { s: Skill }) {
  return (
    <li className="jp-skill">
      <div className="jp-name"><b>{s.name}</b><span className={`chip plain ${s.need === "must" ? "c-ready" : "c-neutral"}`}>{s.need === "must" ? "Must have" : "Nice to have"}</span></div>
      <dl>
        <dt>{s.from === "posting" ? "The posting says" : "Your fit report says"}</dt><dd>{s.quote}</dd>
        {s.evidence && <><dt>Your resume says</dt><dd className="proof">{s.evidence.replace(/^\s*[-*+]\s+/, "").replace(/\*\*|`/g, "")}</dd></>}
        {s.gap && <><dt>What to do</dt><dd>{s.gap}</dd></>}
      </dl>
    </li>
  );
}
