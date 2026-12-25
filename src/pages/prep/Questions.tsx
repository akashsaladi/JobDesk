// Questions: a few to answer each day, the hard ones more often. engine/interview-questions.mjs
// decides which ones; here they are answered, one card at a time.
import { useCallback, useEffect, useRef, useState } from "react";
import { useApp } from "../../state";
import { useWants } from "../../my-field";
import { cliId, task } from "../../runs";
import { Icon } from "../../icons";
import { Empty, Skeleton } from "../../ui/bits";
import { fail, notify } from "../../ui/notify";
import { JobSelect, kit, kitNow, prepGo, useAsked } from "./common";
import "./questions.css";

type Said = "knew" | "almost" | "no";
type Card = { id: string; q: string; points: string[]; topic: string; level: string | null; why?: string; label: string; notes: string[]; removable: boolean; jobs: string[]; state: "new" | "learning" | "known"; said: Said | null };
type Topic = { id: string; name: string; on: boolean; total: number; known: number; learning: number; fresh: number };
type List = { topics: Topic[]; questions: Card[]; today: string[]; more: string[]; job: { n: string; company: string; report: boolean; own: number; guide: boolean } | null };
const SAY: [Said, string, string][] = [["no", "Didn't know", "1"], ["almost", "Almost", "2"], ["knew", "Knew it", "3"]];

export default function Questions() {
  const { person, data } = useApp();
  const asked = useAsked("questions");
  const roles = useWants(person)?.roles;
  const rolesKey = JSON.stringify(roles ?? []);
  const [job, setJob] = useState(asked?.job ?? "");
  const [list, setList] = useState<List | null>(null);
  const [line, setLine] = useState<string[]>([]);
  const [at, setAt] = useState(0);
  const [shown, setShown] = useState(false);
  const [mine, setMine] = useState("");
  const [own, setOwn] = useState("");
  const [busy, setBusy] = useState(false);
  const which = useRef("");
  which.current = `${person}\n${job}`;

  const load = useCallback(async (restart: boolean) => {
    const key = `${person}\n${job}`;
    try {
      const l = await kitNow<List>(person, { action: "kit-questions", job: job || undefined, roles: JSON.parse(rolesKey) });
      if (which.current !== key) return;
      setList(l);
      if (restart) { setLine(l.today); const i = l.today.findIndex((id) => !l.questions.find((q) => q.id === id)?.said); setAt(i < 0 ? l.today.length : i); setShown(false); setMine(""); }
    } catch (e) { if (which.current === key) { setList((x) => x ?? { topics: [], questions: [], today: [], more: [], job: null }); fail("Could not read your questions", e); } }
  }, [person, job, rolesKey]);
  useEffect(() => { load(true); }, [load]);

  const card = list?.questions.find((q) => q.id === line[at]);
  const say = async (said: Said) => {
    if (!card || busy) return;
    setBusy(true);
    try {
      await kitNow(person, { action: "kit-question-answer", id: card.id, said });
      setList((l) => l && { ...l, questions: l.questions.map((q) => (q.id === card.id ? { ...q, said } : q)) });
      setAt((i) => i + 1); setShown(false); setMine("");
      if (at + 1 >= line.length) load(false);
    } catch (e) { fail("Could not save that", e); }
    finally { setBusy(false); }
  };
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (!card || e.ctrlKey || e.metaKey || e.altKey || (e.target as HTMLElement).closest("input, textarea, select, button, a, summary, [role=dialog]")) return;
      const hit = SAY.find((s) => s[2] === e.key);
      if (!shown && (e.key === " " || e.key === "Enter")) { e.preventDefault(); setShown(true); }
      else if (shown && hit) { e.preventDefault(); say(hit[0]); }
    };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  });

  const add = async (questions: { q: string; points?: string[]; inferred?: boolean }[], from?: "guide") => {
    try {
      const r = await kitNow<{ added: number; skipped: number }>(person, { action: "kit-question-add", job: job || undefined, questions, from });
      notify({ type: "ok", title: r.added ? `${r.added} ${r.added === 1 ? "question" : "questions"} added` : "You have that already" });
      setOwn(""); load(true);
    } catch (e) { fail("Could not add it", e); }
  };
  const fromGuide = async () => {
    try {
      const r = await kitNow<{ questions: { q: string; points: string[]; inferred: boolean; have: boolean }[] }>(person, { action: "kit-question-guide", job });
      const some = r.questions.filter((q) => !q.have);
      if (some.length) add(some, "guide"); else notify({ type: "info", title: "Nothing new in the guide", desc: "Its questions are in your list already." });
    } catch (e) { fail("Could not read the guide", e); }
  };
  const make = () => {
    const company = list?.job?.company ?? "this job";
    task({
      title: `Making questions for ${company}`, typical: 60, failTitle: `Could not make questions for ${company}`,
      work: async (step, onCancel) => { const h = await kit<{ added: number }>(person, { action: "kit-question-make", job, cli: cliId() }, (e) => { if (e.type === "status") step(e.label); }); onCancel(h.cancel); return h.done; },
      done: (r) => { load(true); return { title: `${r.added} new ${r.added === 1 ? "question" : "questions"} for ${company}` }; },
    });
  };
  const topic = async (t: Topic) => {
    try { await kitNow(person, { action: "kit-question-topic", id: t.id, on: !t.on }); load(true); } catch (e) { fail("Could not change that", e); }
  };
  const remove = async () => {
    if (!card) return;
    try { await kitNow(person, { action: "kit-question-remove", id: card.id }); load(true); } catch (e) { fail("Could not remove it", e); }
  };

  if (!list) return <Skeleton rows={4} />;
  const name = list.topics.find((t) => t.id === card?.topic)?.name;
  return (
    <div className="qs">
      <div className="row between qs-head">
        <p className="small">A few each day. What you find hard comes back sooner. No AI is used here.</p>
        <JobSelect apps={data.applications} value={job} onChange={setJob} placeholder="For any job" style={{ maxWidth: 320 }} />
      </div>
      {card ? <section className="card qs-card" aria-label="Question">
        <div className="small">{at + 1} of {line.length}{name ? ` · ${name}` : ""}{card.level ? ` · ${card.level}` : ""}{card.label ? ` · ${card.label}` : ""}</div>
        <h2>{card.q}</h2>
        {!shown ? <>
          <textarea className="input" rows={3} aria-label="Your answer" placeholder="Say your answer out loud, or type it here. It isn't saved." value={mine} onChange={(e) => setMine(e.target.value)} />
          <div className="row"><button className="btn primary" onClick={() => setShown(true)}>Show the answer</button><button className="btn ghost" onClick={() => { setAt(at + 1); setMine(""); }}>Skip</button></div>
        </> : <>
          {mine.trim() && <div className="qs-mine"><b className="small">Your answer</b><p>{mine}</p></div>}
          {card.points.length ? <><b className="small">{card.topic === "me" ? "Think about" : "A good answer has"}</b><ul>{card.points.map((p) => <li key={p}>{p}</li>)}</ul></> : <p className="small">No answer is noted for this one. Practise it to get feedback.</p>}
          {card.notes.map((n) => <p key={n} className="small">{n}</p>)}
          {card.why && <p className="small">Why this one: {card.why}</p>}
          <div className="row qs-say">{SAY.map(([k, label, key]) => <button key={k} className={`btn${k === "knew" ? " primary" : ""}`} disabled={busy} onClick={() => say(k)}>{label}<span className="small pc-only"> {key}</span></button>)}</div>
          <div className="row">
            <button className="btn ghost" onClick={() => prepGo({ tab: "practice", job: job || card.jobs[0], questions: [card.q] })}><Icon name="mic" size="sm" />Practise with feedback</button>
            {card.removable && <button className="btn ghost" onClick={remove}><Icon name="trash" size="sm" />Remove</button>}
          </div>
        </>}
      </section> : <Empty icon="check-c" title={line.length ? "Done for today" : "Nothing is due today"}>
        <p className="small">The ones you found hard come back tomorrow.</p>
        {list.more.length > 0 && <button className="btn" onClick={() => { setLine(list.more.slice(0, 5)); setAt(0); setShown(false); }}>Do 5 more</button>}
      </Empty>}

      <div className="card">
        <h3>Add questions{list.job ? ` for ${list.job.company}` : ""}</h3>
        <form className="row" onSubmit={(e) => { e.preventDefault(); if (own.trim()) add([{ q: own.trim() }]); }}>
          <input className="input" aria-label="Your question" placeholder="A question you were asked, or want to be ready for" value={own} onChange={(e) => setOwn(e.target.value)} />
          <button className="btn" disabled={!own.trim()}>Add</button>
        </form>
        {list.job && <div className="row" style={{ marginTop: 10 }}>
          {list.job.guide && <button className="btn" onClick={fromGuide}>Take them from the guide</button>}
          {list.job.report && <button className="btn" onClick={make}><Icon name="bulb" size="sm" />Make 5 with AI</button>}
          {list.job.report && <span className="small">Making them uses your AI plan once.</span>}
        </div>}
      </div>

      <div className="card">
        <h3>Topics</h3>
        <p className="small">The ones for your field are on. Press one to turn it on or off.</p>
        <div className="qs-topics">{list.topics.map((t) => <button key={t.id} className={t.on ? "on" : ""} aria-pressed={t.on} onClick={() => topic(t)}><b>{t.name}</b><span className="small">{t.known} known · {t.learning} learning · {t.fresh} new</span></button>)}</div>
      </div>
    </div>
  );
}
