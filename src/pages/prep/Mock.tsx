// Practice for online tests: a timed test and the coding problem list. A running test is kept
// in the store, so leaving the page or closing the app doesn't lose it.
import { useCallback, useEffect, useRef, useState } from "react";
import { openUrl } from "@tauri-apps/plugin-opener";
import { store, useApp } from "../../state";
import { cliId, task } from "../../runs";
import { Icon } from "../../icons";
import { Skeleton } from "../../ui/bits";
import { fail } from "../../ui/notify";
import { JobSelect, kit, kitNow, reportPath } from "./common";
import "./mock.css";

type Q = { id: string; section: string; q: string; code?: string; options: string[]; right: number; why: string };
type State = "new" | "helped" | "solved";
type Problem = { id: string; title: string; level: string; url: string; hint: string; state: State };
type Problems = { patterns: { id: string; name: string; cue: string; word: string | null; problems: Problem[] }[]; today: { done: string[]; next: string[] }; solved: number; helped: number; total: number };
type Home = {
  sections: { id: string; name: string; about: string; count: number; last: { right: number; total: number } | null }[];
  made: { id: string; company: string; role: string; count: number }[];
  problems: Problems; job: { sections: string[] } | null;
};
type Made = { job?: { company: string; role: string }; names: Record<string, string>; questions: Q[] };
type Test = Made & { id: string; started: number; ends: number; at: number; said: (number | null)[]; later: number[]; ended?: number; again?: boolean };

const clock = (ms: number) => { const s = Math.max(0, Math.ceil(ms / 1000)); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`; };
const slot = (person: string) => `kit.mock.${person}`;

export default function Mock({ view, job: first }: { view: "test" | "code"; job?: string }) {
  const { person, data } = useApp();
  const [n, setN] = useState(first ?? "");
  const [home, setHome] = useState<Home | null>(null);
  const [test, setTestState] = useState<Test | null>(() => store.get<Test | null>(slot(person), null));
  const setTest = (t: Test | null) => { store.set(slot(person), t); setTestState(t); };
  const job = data.applications.find((a) => a.n === n);
  const report = job && reportPath(job);
  const load = useCallback(() => kitNow<Home>(person, { action: "kit-mock-home", report }).then(setHome, (e) => fail("Could not open the practice tests", e)), [person, report]);
  useEffect(() => { load(); }, [load]);

  const start = async (what: { sections?: string[]; made?: string; count: number }) => {
    try {
      const m = await kitNow<Made>(person, { action: "kit-mock-make", ...what });
      begin(m);
    } catch (e) { fail("Could not start the test", e); }
  };
  const begin = (m: Made, again = false) => {
    const now = Date.now();
    setTest({ ...m, id: `t${now.toString(36)}${Math.random().toString(36).slice(2, 8)}`, started: now, ends: now + m.questions.length * 75_000, at: 0, said: m.questions.map(() => null), later: [], again });
  };
  const forJob = () => {
    if (!job) return;
    task({
      title: `Making a test for ${job.company}`, typical: 120, failTitle: `Could not make a test for ${job.company}`,
      work: async (step, onCancel) => { const h = await kit<{ kept: number }>(person, { action: "kit-mock-job", company: job.company, role: job.role, report, cli: cliId() }, (e) => { if (e.type === "status") step(e.label); }); onCancel(h.cancel); return h.done; },
      done: (r) => { load(); return { title: `A test for ${job.company} is ready`, desc: `${r.kept} questions passed the check.` }; },
    });
  };

  if (view === "test" && test) return <Running key={test.id} person={person} test={test} onChange={setTest} onClose={() => { setTest(null); load(); }} onAgain={(m) => begin(m, true)} />;
  if (!home) return <Skeleton rows={4} />;
  const pick = <JobSelect apps={data.applications} value={n} onChange={setN} placeholder="For any job" style={{ maxWidth: 360 }} />;
  if (view === "code") return <Coding person={person} report={report} pick={pick} list={home.problems} onList={(problems) => setHome({ ...home, problems })} />;
  const made = job && home.made.find((m) => m.company === job.company && m.role === job.role);
  return (
    <div className="mock">
      {pick}
      {job && <div className="card">
        <h3>For {job.company}, {job.role}</h3>
        <p className="small">{made ? `${made.count} questions on the skills this job asks for.` : "A test on the skills this job asks for. Making it uses your AI plan once."} {job.company} didn't write these.</p>
        <div className="row">
          {made && <button className="btn primary" onClick={() => start({ made: made.id, count: 10 })}>Start this test</button>}
          <button className="btn" disabled={!report} onClick={forJob}><Icon name="bulb" size="sm" />{made ? "Add more questions" : "Make this test"}</button>
          {!report && <span className="small">Check the job first, so its skills are known.</span>}
        </div>
      </div>}
      <General key={n} home={home} onStart={start} />
    </div>
  );
}

function General({ home, onStart }: { home: Home; onStart: (w: { sections: string[]; count: number }) => void }) {
  const [on, setOn] = useState<string[]>(home.job?.sections ?? ["quant", "logical", "verbal"]);
  const [count, setCount] = useState(20);
  return (
    <div className="card">
      <h3>General test</h3>
      <p className="small">Works without internet and without AI. About 75 seconds for each question, like most online tests.</p>
      <div className="mock-parts">{home.sections.map((s) => <label key={s.id} className={on.includes(s.id) ? "on" : ""}>
        <input type="checkbox" checked={on.includes(s.id)} onChange={(e) => setOn(e.target.checked ? [...on, s.id] : on.filter((x) => x !== s.id))} />
        <span><b>{s.name}</b><span className="small">{s.about}{s.last ? `. Last time ${s.last.right} of ${s.last.total}` : ""}</span></span>
      </label>)}</div>
      <div className="row">
        <div className="seg" role="group" aria-label="How many questions">{[10, 20, 30].map((c) => <button key={c} className={count === c ? "on" : ""} aria-pressed={count === c} onClick={() => setCount(c)}>{c} questions</button>)}</div>
        <button className="btn primary" disabled={!on.length} onClick={() => onStart({ sections: on, count })}>Start the test</button>
      </div>
    </div>
  );
}

function Running({ person, test: t, onChange, onClose, onAgain }: { person: string; test: Test; onChange: (t: Test) => void; onClose: () => void; onAgain: (m: Made) => void }) {
  const [now, setNow] = useState(Date.now());
  const saved = useRef(false);
  const end = () => { if (!t.ended) onChange({ ...t, ended: Math.min(Date.now(), t.ends) }); };
  useEffect(() => { if (t.ended) return; const i = setInterval(() => setNow(Date.now()), 500); return () => clearInterval(i); }, [t.ended]);
  useEffect(() => { if (!t.ended && now >= t.ends) end(); }, [now]); // eslint-disable-line react-hooks/exhaustive-deps
  // The engine keeps a test once, however often it is asked.
  useEffect(() => {
    if (!t.ended || saved.current) return;
    saved.current = true;
    kitNow(person, { action: "kit-mock-save", test: { id: t.id, at: new Date(t.started).toISOString(), minutes: (t.ended - t.started) / 60_000, job: t.job, again: t.again, answers: t.questions.map((q, i) => ({ id: q.id, section: q.section, ok: t.said[i] === q.right })) } }).catch((e) => fail("The result could not be kept", e));
  }, [t.ended]); // eslint-disable-line react-hooks/exhaustive-deps

  if (t.ended) {
    const wrong = t.questions.filter((q, i) => t.said[i] !== q.right);
    const parts = [...new Set(t.questions.map((q) => q.section))];
    return (
      <div className="mock">
        <div className="card">
          <h2>{t.questions.length - wrong.length} of {t.questions.length} right</h2>
          <ul className="mock-score">{parts.map((s) => { const own = t.questions.filter((q) => q.section === s); return <li key={s}><b>{t.names[s] ?? s}</b> {own.filter((q) => !wrong.includes(q)).length} of {own.length}</li>; })}</ul>
          <div className="row">
            {wrong.length > 0 && <button className="btn primary" onClick={() => onAgain({ job: t.job, names: t.names, questions: wrong })}>Try the wrong ones again</button>}
            <button className="btn" onClick={onClose}>Done</button>
          </div>
        </div>
        {t.questions.map((q, i) => <div key={q.id} className="card mock-q">
          <div className="small">{t.names[q.section] ?? q.section} · {t.said[i] === q.right ? "Right" : t.said[i] == null ? "Not answered" : "Wrong"}</div>
          <b>{q.q}</b>{q.code && <pre>{q.code}</pre>}
          {t.said[i] != null && t.said[i] !== q.right && <p>You chose: {q.options[t.said[i]!]}</p>}
          <p>Answer: <b>{q.options[q.right]}</b></p><p className="small">{q.why}</p>
        </div>)}
      </div>
    );
  }
  const q = t.questions[t.at], open = t.said.filter((s) => s == null).length;
  const move = (at: number) => onChange({ ...t, at });
  return (
    <div className="mock">
      <div className="row between"><b>{t.job ? t.job.company : "Practice test"}</b><span className="mock-clock" role="timer">{clock(t.ends - now)}</span></div>
      <div className="mock-dots">{t.questions.map((x, i) => <button key={x.id} className={`${i === t.at ? "now" : ""}${t.said[i] != null ? " done" : ""}${t.later.includes(i) ? " later" : ""}`} aria-current={i === t.at} aria-label={`Question ${i + 1}${t.said[i] != null ? ", answered" : ""}${t.later.includes(i) ? ", marked for later" : ""}`} onClick={() => move(i)}>{i + 1}</button>)}</div>
      <div className="card mock-q">
        <div className="small">{t.names[q.section] ?? q.section}</div>
        <h2>{q.q}</h2>{q.code && <pre>{q.code}</pre>}
        <div className="mock-options" role="radiogroup" aria-label="Answers">{q.options.map((o, i) => <label key={o} className={t.said[t.at] === i ? "on" : ""}>
          <input type="radio" name={q.id} checked={t.said[t.at] === i} onChange={() => onChange({ ...t, said: t.said.map((s, k) => (k === t.at ? i : s)) })} /><span>{o}</span></label>)}</div>
        <div className="row">
          <button className="btn" disabled={!t.at} onClick={() => move(t.at - 1)}>Back</button>
          <button className="btn primary" disabled={t.at === t.questions.length - 1} onClick={() => move(t.at + 1)}>Next</button>
          <button className="btn ghost" aria-pressed={t.later.includes(t.at)} onClick={() => onChange({ ...t, later: t.later.includes(t.at) ? t.later.filter((x) => x !== t.at) : [...t.later, t.at] })}>{t.later.includes(t.at) ? "Marked for later" : "Mark for later"}</button>
        </div>
      </div>
      <div className="row"><button className="btn" onClick={end}>Finish the test</button><span className="small">{open ? `${open} not answered yet` : "All answered"}</span></div>
    </div>
  );
}

function Coding({ person, report, pick, list, onList }: { person: string; report?: string; pick: React.ReactNode; list: Problems; onList: (p: Problems) => void }) {
  const all = list.patterns.flatMap((p) => p.problems);
  const mark = async (id: string, state: State) => {
    try { onList((await kitNow<{ problems: Problems }>(person, { action: "kit-mock-problem", id, state, report })).problems); } catch (e) { fail("Could not save that", e); }
  };
  const row = (p: Problem) => <li key={p.id}>
    <div><button className="link-btn" onClick={() => { openUrl(p.url).catch((e) => fail("Could not open the page", e)); }}>{p.title}</button><span className="small"> {p.level}</span>
      <details><summary className="small">Hint</summary><p className="small">{p.hint}</p></details></div>
    <select className="input" aria-label={`${p.title}: how it went`} value={p.state} onChange={(e) => mark(p.id, e.target.value as State)}><option value="new">Not started</option><option value="helped">Solved with help</option><option value="solved">Solved</option></select>
  </li>;
  const today = list.today.next.map((id) => all.find((p) => p.id === id)).filter((p): p is Problem => !!p);
  return (
    <div className="mock">
      {pick}
      <div className="card">
        <h3>{today.length ? "For today" : "Done for today"}</h3>
        <p className="small">{list.solved} solved, {list.helped} with help, of {list.total}. Problems open on LeetCode. The ones you needed help with come back after some days.</p>
        <ul className="mock-list">{today.map(row)}</ul>
      </div>
      {list.patterns.map((p) => <details key={p.id} className="card mock-pattern" open={!!p.word}>
        <summary><b>{p.name}</b> <span className="small">{p.problems.filter((x) => x.state === "solved").length} of {p.problems.length}{p.word ? ` · the job mentions ${p.word}` : ""}</span></summary>
        <p className="small">{p.cue}</p><ul className="mock-list">{p.problems.map(row)}</ul>
      </details>)}
    </div>
  );
}
