// After an interview: what they asked, how it went, and progress over time.
// Writing it down needs no AI. The look over it is a separate button, because it uses the AI plan.
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useApp } from "../../state";
import { cliId, task } from "../../runs";
import { Icon } from "../../icons";
import { Dialog, Empty, Skeleton } from "../../ui/bits";
import { Field, FormNote, useForm } from "../../ui/form";
import { Markdown } from "../../ui/Markdown";
import { fail, notify, ok } from "../../ui/notify";
import { JobSelect, interviewJobs, kit, kitNow, prepGo, reportPath, useAsked, type PrepAsk } from "./common";
import { keptGet, keptSet, useKept } from "./afterKept";
import "./kit.css";
import "./after.css";

type Rating = "strong" | "solid" | "gap";
const FELT: [Rating, string][] = [["strong", "Went well"], ["solid", "So-so"], ["gap", "Got stuck"]];
const READS: Record<Rating, [string, string]> = { strong: ["c-applied", "Strong"], solid: ["c-info", "Solid"], gap: ["c-bad", "Needs work"] };
const ROUNDS: [string, string][] = [
  ["screen", "Recruiter or HR call"], ["hiring-manager", "Hiring manager"], ["technical", "Technical"], ["system-design", "Design or case study"],
  ["behavioral", "Behavioural"], ["onsite", "On site, several talks"], ["final", "Final round"],
];
const roundLabel = (r: string) => ROUNDS.find(([k]) => k === r)?.[1] ?? r;

type Turn = { q: string; a: string; rating: Rating | null };
type ReviewQ = { q: string; felt: Rating | null; rating: Rating | null; good: string; fix: string; better: string; check: string[] };
type Review = { questions: ReviewQ[]; good: string; fix: string; next: string; story: string; thanks: string; checkThanks: string[] };
type Same = { file: string; interviewer: string; first: string; questions: number };
/** The form, and after saving the interview it became. */
type Form = {
  n: string; round: string; date: string; interviewer: string; turns: Turn[];
  /** Set while questions are added to a saved interview. */
  file?: string;
  saved?: { file: string; company: string; role: string; questions: string[]; stuck: string[] };
  next: string; review?: Review;
};
type SessionRow = { file: string; company: string; role: string; round: string; date: string; real: boolean; answered: number; strong: number; solid: number; gap: number };
type Skill = { name: string; need: string | null; state: "weak" | "none" | "seen" | "good"; gap: string };
type Progress = {
  sessions: SessionRow[];
  total: { real: number; practice: number; answered: number; strong: number; solid: number; gap: number };
  hard: { kind: string; label: string; gaps: number; rated: number; questions: string[]; job: string | null; round: string }[];
  skills: Skill[] | null;
  about: { n: string; company: string; role: string; start: string | null } | null;
  steps: { text: string; why: string; button: string; to: PrepAsk }[];
  tests: { at: string | null; right: number; total: number; sections: { name: string; right: number; total: number }[] }[];
  problems: { solved: number; helped: number; total: number } | null;
};
type Opened = { session: SessionRow & { interviewer: string; turns: Turn[] }; review: string | null };

const pad = (n: number) => String(n).padStart(2, "0");
const localDay = (d = new Date()) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const dayText = (d: string) => new Date(`${d.slice(0, 10)}T12:00`).toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" });
const many = (n: number, one: string, more = `${one}s`) => `${n} ${n === 1 ? one : more}`;
const blank = (): Turn => ({ q: "", a: "", rating: null });
const fresh = (n = "", round = "screen"): Form => ({ n, round, date: localDay(), interviewer: "", turns: [blank()], next: "" });
const formKey = (person: string) => `kit.after.${person}`;
const busyKey = (person: string) => `now.after.${person}`;
const copy = (text: string) => navigator.clipboard.writeText(text).then(() => ok("Copied"), () => fail("Could not copy it", "Select the text and copy it yourself."));

type View = "write" | "progress";
let lastView: View = "write";

export default function After() {
  const { person } = useApp();
  const asked = useAsked("after");
  const [view, setViewState] = useState<View>(asked?.job ? "write" : lastView);
  const setView = (v: View) => { lastView = v; setViewState(v); };

  /** Start on a job, unless something half-written would be lost. */
  const write = useCallback((n: string) => {
    const f = keptGet<Form>(formKey(person), fresh());
    if (!f.saved && f.n !== n && f.turns.some((t) => t.q.trim() || t.a.trim())) notify({ type: "info", title: "You have an interview half written", desc: "Save that one first, then write down the next." });
    else if (f.saved || f.n !== n) keptSet(formKey(person), fresh(n, f.round));
    setView("write");
  }, [person]);
  useEffect(() => { if (asked?.job) write(asked.job); }, []); // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <div className="kit">
      <div className="seg" style={{ marginBottom: 14 }}>
        <button className={view === "write" ? "on" : ""} aria-pressed={view === "write"} onClick={() => setView("write")}>Write it down</button>
        <button className={view === "progress" ? "on" : ""} aria-pressed={view === "progress"} onClick={() => setView("progress")}>Your progress</button>
      </div>
      {view === "write" ? <Write key={person} /> : <Progressed key={person} onWrite={write} onOpen={(f) => { keptSet(formKey(person), f); setView("write"); }} />}
    </div>
  );
}

/* ===== Write it down ===== */

function Write() {
  const { person, data } = useApp();
  const [f, setF] = useKept<Form>(formKey(person), fresh());
  const [busy, setBusy] = useState(false);
  const [same, setSame] = useState<Same[] | null>(null);
  const [focus, setFocus] = useState(-1);
  const boxes = useRef<(HTMLInputElement | null)[]>([]);
  // A job that said no after the interview is still worth writing down.
  const apps = useMemo(() => data.applications.map((a) => (a.status === "Rejected" || a.status === "Hired" ? { ...a, status: "Evaluated" } : a)), [data.applications]);
  const job = data.applications.find((a) => a.n === f.n);
  useEffect(() => { if (focus >= 0) { boxes.current[focus]?.focus(); setFocus(-1); } }, [focus]);

  const form = useForm({ job: f.n, date: f.date, questions: f.turns.map((t) => t.q.trim()).join("") }, {
    job: [(v) => !v && "Pick the job."],
    date: [(v) => !v && "Pick the day.", (v) => v > localDay() && "That day is still to come."],
    questions: [(v) => !v && "Write at least one question they asked."],
  });
  if (f.saved) return <Saved f={f} setF={setF} />;

  const set = (patch: Partial<Form>) => setF({ ...f, ...patch });
  const turn = (i: number, patch: Partial<Turn>) => set({ turns: f.turns.map((t, k) => (k === i ? { ...t, ...patch } : t)) });
  const add = () => { set({ turns: [...f.turns, blank()] }); setFocus(f.turns.length); };
  const drop = (i: number) => set({ turns: f.turns.length > 1 ? f.turns.filter((_, k) => k !== i) : [blank()] });

  const save = async (how: { file?: string; separate?: boolean } = {}) => {
    if (!job) { fail("Pick the job first", "It is no longer in your list."); return; }
    setBusy(true);
    try {
      const file = how.file ?? f.file;
      const turns = f.turns.filter((t) => t.q.trim());
      const r = await kitNow<{ saved: boolean; same?: Same[]; file: string; added: number; kept: number }>(person, {
        action: "kit-debrief-save", company: job.company, role: job.role, round: f.round, date: f.date, interviewer: f.interviewer, turns, file, separate: how.separate,
      });
      if (!r.saved) { setSame(r.same ?? []); return; }
      setSame(null);
      setF({ ...f, file: undefined, review: undefined, saved: { file: r.file, company: job.company, role: job.role, questions: turns.map((t) => t.q.trim()), stuck: turns.filter((t) => t.rating === "gap").map((t) => t.q.trim()) } });
      form.reset();
      ok("Interview saved", r.kept ? `${many(r.kept, "question was", "questions were")} there already and stayed as ${r.kept === 1 ? "it was" : "they were"}.` : undefined);
    } catch (e) { fail("Could not save the interview", e); }
    finally { setBusy(false); }
  };

  return (
    <div className="card">
      <h2 style={{ marginTop: 0 }}>{f.file ? "Add more questions" : "What did they ask?"}</h2>
      <p className="small" style={{ marginTop: 0 }}>{f.file ? "The questions you saved before stay as they are. Add the ones you remembered later." : "Do this on the same day, while you still remember. Short notes are fine. Saving does not use AI."}</p>
      <div className="af-head">
        <Field label="Job" required error={form.error("job")}><JobSelect apps={apps} value={f.n} onChange={(n) => set({ n })} /></Field>
        <Field label="Kind of interview"><select className="input" value={f.round} disabled={!!f.file} onChange={(e) => set({ round: e.target.value })} aria-label="Kind of interview">{ROUNDS.map(([k, label]) => <option key={k} value={k}>{label}</option>)}</select></Field>
        <Field label="Day" required error={form.error("date")}><input type="date" className="input" value={f.date} max={localDay()} disabled={!!f.file} onChange={(e) => set({ date: e.target.value })} aria-label="Day" {...form.bind("date")} /></Field>
      </div>

      <ol className="af-turns">
        {f.turns.map((t, i) => (
          <li key={i} className="af-turn">
            <div className="row" style={{ gap: 8 }}>
              <span className="af-n" aria-hidden>{i + 1}</span>
              <input ref={(el) => { boxes.current[i] = el; }} className="input" placeholder="What did they ask?" aria-label={`Question ${i + 1}`} value={t.q} onChange={(e) => turn(i, { q: e.target.value })}
                onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); e.currentTarget.closest("li")?.querySelector("textarea")?.focus(); } }} />
              <button className="icon-btn" title="Remove" aria-label={`Remove question ${i + 1}`} onClick={() => drop(i)}><Icon name="x" size="sm" /></button>
            </div>
            <textarea className="input" rows={2} placeholder="What did you say? A few words are enough." aria-label={`Your answer to question ${i + 1}`} value={t.a} onChange={(e) => turn(i, { a: e.target.value })}
              onKeyDown={(e) => { if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) { e.preventDefault(); add(); } }} />
            <div className="seg" role="group" aria-label={`How question ${i + 1} went`}>
              {FELT.map(([k, label]) => <button key={k} className={t.rating === k ? "on" : ""} aria-pressed={t.rating === k} onClick={() => turn(i, { rating: t.rating === k ? null : k })}><i className={`af-dot ${k}`} />{label}</button>)}
            </div>
          </li>
        ))}
      </ol>
      {form.error("questions") && <p className="small" role="alert" style={{ color: "var(--bad)", margin: "8px 0 0" }}>{form.error("questions")}</p>}
      <button className="btn" style={{ marginTop: 10 }} onClick={add}><Icon name="plus" size="sm" />Add a question</button>

      {!f.file && <Field label="Who talked to you?" hint="Optional. Their job, like: Team lead" style={{ marginTop: 16, maxWidth: 420 }}>
        <input className="input" value={f.interviewer} maxLength={120} onChange={(e) => set({ interviewer: e.target.value })} />
      </Field>}
      <div className="row af-end">
        <FormNote form={form} />
        {f.file && <button className="btn ghost" onClick={() => setF(fresh(f.n, f.round))}>Cancel</button>}
        <button className="btn primary" disabled={busy} onClick={form.submit(() => save())}>{f.file ? "Add them" : "Save"}</button>
      </div>

      <Dialog open={!!same} onClose={() => setSame(null)} kind="alert" label="Same interview?">
        {same && <>
          <h2>Is this the same interview?</h2>
          <p className="small">You already saved {same.length === 1 ? "one" : same.length} for this job, kind and day. Saved questions are never changed. New ones can be added.</p>
          <div className="stack" style={{ gap: 8 }}>
            {same.map((s) => <button key={s.file} className="btn af-same" disabled={busy} onClick={() => save({ file: s.file })}>Add to {same.length === 1 ? "it" : "this one"}<span className="small">{many(s.questions, "question")}{s.first ? `, first: ${s.first}` : ""}</span></button>)}
            <button className="btn" disabled={busy} onClick={() => save({ separate: true })}>No, it was another one</button>
          </div>
          <div className="row" style={{ justifyContent: "flex-end", marginTop: 12 }}><button className="btn ghost" onClick={() => setSame(null)}>Cancel</button></div>
        </>}
      </Dialog>
    </div>
  );
}

/* ===== Saved, and the look over it ===== */

function Saved({ f, setF }: { f: Form; setF: (f: Form) => void }) {
  const { person, data } = useApp();
  const [running] = useKept<string | null>(busyKey(person), null);
  const s = f.saved!;
  const job = data.applications.find((a) => a.n === f.n);
  const round = f.round === "onsite" || f.round === "final" ? undefined : f.round;

  const look = () => {
    keptSet(busyKey(person), s.file);
    task({
      title: `Looking over your interview at ${s.company}`, typical: 120, failTitle: "Could not look over the interview", again: look,
      work: async (step, onCancel) => {
        const h = await kit<Review & { file: string }>(person, { action: "kit-debrief-review", file: s.file, report: job ? reportPath(job) : undefined, next: f.next, cli: cliId() }, (e) => { if (e.type === "status") step(e.label); });
        onCancel(h.cancel);
        return h.done;
      },
      done: (r) => {
        // Only on the screen when this interview is still the one that is open.
        const now = keptGet<Form>(formKey(person), fresh());
        if (now.saved?.file === s.file) keptSet(formKey(person), { ...now, review: r });
        return { title: `Your interview at ${s.company} is looked over`, desc: "It is kept in Your progress and in the job's guide." };
      },
    }).finally(() => keptSet(busyKey(person), null));
  };

  return (
    <div className="stack" style={{ gap: 14 }}>
      <div className="card">
        <div className="row" style={{ gap: 8 }}><Icon name="check-c" style={{ color: "var(--ok)" }} /><h2 style={{ margin: 0 }}>Saved: {s.company}, {roundLabel(f.round).toLowerCase()}</h2></div>
        <p className="small">{many(s.questions.length, "question")} from {dayText(f.date)}. {s.stuck.length ? `${s.stuck.length === 1 ? "The one" : `The ${s.stuck.length}`} you got stuck on ${s.stuck.length === 1 ? "is" : "are"} marked in your question list, to practise.` : "Your practice and plans will use them."}</p>
        <div className="row" style={{ gap: 8, flexWrap: "wrap" }}>
          {s.stuck.length > 0 && <button className="btn primary" onClick={() => prepGo({ tab: "practice", job: f.n, questions: s.stuck, round })}><Icon name="mic" size="sm" />Practise what got you stuck</button>}
          <button className="btn" disabled={!!running} onClick={() => setF({ ...fresh(f.n, f.round), date: f.date, file: s.file })}><Icon name="plus" size="sm" />Add more questions</button>
          <button className="btn" onClick={() => setF(fresh("", f.round))}>Write down another interview</button>
        </div>
      </div>
      {f.review ? <Reviewed r={f.review} /> : (
        <div className="card">
          <h2 style={{ marginTop: 0 }}>Want it looked over?</h2>
          <p className="small">The AI reads your notes, your resume and your stories. It tells you what went well and what to fix, writes a stronger answer for each weak one from your real facts, drafts a thank-you note, and guesses what the next round looks at. It takes a minute or two and uses your AI plan.</p>
          <Field label="What do you know about the next round?" hint="Optional, like: a panel on Friday with two engineers">
            <input className="input" value={f.next} maxLength={400} disabled={!!running} onChange={(e) => setF({ ...f, next: e.target.value })} />
          </Field>
          <button className="btn primary" style={{ marginTop: 12 }} disabled={!!running} onClick={look}><Icon name={running ? "loader" : "bulb"} size="sm" />{running ? "Looking it over…" : "Look it over with AI"}</button>
        </div>
      )}
    </div>
  );
}

const Chip = ({ r }: { r: Rating }) => <span className={`chip ${READS[r][0]}`}>{READS[r][1]}</span>;
const CheckNumbers = ({ list }: { list: string[] }) => (list.length ? <p className="small af-check"><Icon name="alert" size="sm" />Not in your resume or notes: {list.join(", ")}. Only say it if it is true.</p> : null);

function Reviewed({ r }: { r: Review }) {
  return (
    <>
      <div className="af-two">
        {r.good && <div className="card"><h2 style={{ marginTop: 0 }}>What went well</h2><Markdown text={r.good} /></div>}
        {r.fix && <div className="card"><h2 style={{ marginTop: 0 }}>Fix this first</h2><Markdown text={r.fix} /></div>}
      </div>
      <div className="card">
        <h2 style={{ marginTop: 0 }}>Question by question</h2>
        <ol className="af-read">
          {r.questions.map((q, i) => (
            <li key={i}>
              <div className="row between" style={{ alignItems: "flex-start" }}><b>{q.q}</b>{q.rating && <Chip r={q.rating} />}</div>
              {q.felt && q.rating && q.felt !== q.rating && <p className="small">You felt: {FELT.find(([k]) => k === q.felt)?.[1].toLowerCase()}. Your notes read {q.rating === "strong" || (q.rating === "solid" && q.felt === "gap") ? "better" : "weaker"} than that.</p>}
              {q.good && <p className="small"><b>Good:</b> {q.good}</p>}
              {q.fix && <p className="small"><b>Missing:</b> {q.fix}</p>}
              {q.better && <div className="af-better"><span className="small"><b>A stronger answer</b></span><Markdown text={q.better} /><CheckNumbers list={q.check} /></div>}
            </li>
          ))}
        </ol>
      </div>
      {r.next && <div className="card"><h2 style={{ marginTop: 0 }}>What the next round may look at</h2><p className="small">A guess from this interview. Nobody at the company said it.</p><Markdown text={r.next} /></div>}
      {r.thanks && <div className="card">
        <div className="row between"><h2 style={{ margin: 0 }}>Thank-you note</h2><button className="btn" onClick={() => copy(r.thanks)}><Icon name="copy" size="sm" />Copy</button></div>
        <p className="small">Send it within a day. Read it first, put in the name, and change what doesn't sound like you.</p>
        <div className="af-note">{r.thanks}</div>
        <CheckNumbers list={r.checkThanks} />
      </div>}
      {r.story && <div className="card row between" style={{ flexWrap: "wrap" }}>
        <span className="small" style={{ flex: "1 1 220px" }}>You told something that could be a story of its own: <b>{r.story}</b></span>
        <button className="btn" onClick={() => prepGo({ tab: "stories" })}><Icon name="book" size="sm" />Add it to My stories</button>
      </div>}
    </>
  );
}

/* ===== Your progress ===== */

const STATE: Record<Skill["state"], [string, string]> = { weak: ["c-bad", "Needs work"], none: ["c-neutral", "Not practised"], seen: ["c-info", "Practised"], good: ["c-applied", "Going well"] };

function Progressed({ onWrite, onOpen }: { onWrite: (n: string) => void; onOpen: (f: Form) => void }) {
  const { person, data } = useApp();
  const [n, setN] = useState("");
  const [p, setP] = useState<Progress | null>(null);
  const [bad, setBad] = useState(false);
  const [open, setOpen] = useState<string | null>(null);
  const [all, setAll] = useState(false);
  const turn = useRef(0);

  const load = useCallback(async () => {
    const mine = ++turn.current;
    setBad(false);
    try {
      const jobs = data.applications.map((a) => ({ n: a.n, company: a.company, role: a.role, status: a.status }));
      // The ones with an interview first: the engine takes the nearest of them.
      const first = interviewJobs(data.applications).map((a) => a.n);
      jobs.sort((a, b) => (first.indexOf(a.n) + 1 || 1e6) - (first.indexOf(b.n) + 1 || 1e6));
      const r = await kitNow<Progress>(person, { action: "kit-progress", job: n, jobs });
      if (mine === turn.current) setP(r);
    } catch (e) { if (mine === turn.current) { setBad(true); fail("Could not read your progress", e); } }
  }, [person, n, data.applications]);
  useEffect(() => { load(); }, [load]);

  const go = (to: PrepAsk) => { if (to.tab === "after") onWrite(to.job ?? ""); else prepGo(to); };
  if (!p) return bad ? <Empty icon="chart" title="Your progress could not be read"><button className="btn" onClick={load}>Try again</button></Empty> : <Skeleton rows={4} />;
  const sessions = p.sessions ?? [], shown = all ? sessions : sessions.slice(0, 8);
  const rated = p.total.strong + p.total.solid + p.total.gap;
  const most = Math.max(1, ...sessions.map((s) => s.answered));

  return (
    <div className="stack" style={{ gap: 14 }}>
      <JobSelect apps={data.applications} value={n} onChange={setN} placeholder="All jobs" style={{ maxWidth: 420 }} />

      {p.steps.length > 0 && <div className="card">
        <h2 style={{ marginTop: 0 }}>What to do next</h2>
        {p.about && <p className="small" style={{ marginTop: 0 }}>For {p.about.company}, {p.about.role}.{p.about.start ? ` The interview is on ${dayText(p.about.start)}.` : ""}</p>}
        <ol className="af-steps">
          {p.steps.map((s, i) => (
            <li key={i}><div><b>{s.text}</b><div className="small">{s.why}</div></div><button className={`btn${i ? "" : " primary"}`} onClick={() => go(s.to)}>{s.button}</button></li>
          ))}
        </ol>
      </div>}

      {p.about && p.skills && p.skills.length > 0 && <div className="card">
        <h2 style={{ marginTop: 0 }}>What {p.about.company} asks for</h2>
        <p className="small" style={{ marginTop: 0 }}>How your answers on each skill went so far, in practice and in interviews.</p>
        <ul className="af-skills">
          {p.skills.map((k) => (
            <li key={k.name}><div><b>{k.name}</b>{k.need === "nice" && <span className="small"> · nice to have</span>}{k.state !== "good" && k.gap && <div className="small">{k.gap}</div>}</div><span className={`chip ${STATE[k.state][0]}`}>{STATE[k.state][1]}</span></li>
          ))}
        </ul>
      </div>}

      {sessions.length === 0
        ? <Empty icon="chart" title={n ? "Nothing for this job yet" : "Nothing practised yet"}><p className="small">Do a practice interview, or write down a real one. Then you can see here how your answers change.</p></Empty>
        : <div className="card">
            <h2 style={{ marginTop: 0 }}>How your answers went</h2>
            <p className="small" style={{ marginTop: 0 }}>{many(p.total.answered, "answer")} in {many(p.total.practice, "practice session")} and {many(p.total.real, "real interview")}. {trend(sessions, rated)}</p>
            {rated > 0 && <div className="af-key small" aria-hidden><span><i className="af-dot strong" />Strong</span><span><i className="af-dot solid" />Solid</span><span><i className="af-dot gap" />Needs work</span></div>}
            <ul className="af-sessions">
              {shown.map((s) => (
                <li key={s.file}><button onClick={() => setOpen(s.file)}>
                  <span className="af-what"><b>{s.company}</b><span className="small">{s.real ? "Real interview" : "Practice"} · {roundLabel(s.round)} · {dayText(s.date)}</span></span>
                  <Bar s={s} most={most} />
                  <Icon name="right" size="sm" />
                </button></li>
              ))}
            </ul>
            {sessions.length > shown.length && <button className="btn ghost" onClick={() => setAll(true)}>Show all {sessions.length}</button>}
          </div>}

      {p.hard.length > 0 && <div className="card">
        <h2 style={{ marginTop: 0 }}>Questions that keep going badly</h2>
        <ul className="af-steps">
          {p.hard.map((h) => {
            const job = n || h.job || undefined;
            return <li key={h.kind}><div><b>{h.label}</b><div className="small">{h.gaps} of {h.rated} answers needed work. Last one: {h.questions[0]}</div></div><button className="btn" onClick={() => prepGo({ tab: "practice", job, questions: h.questions, round: h.round === "onsite" || h.round === "final" ? undefined : h.round })}>Practise these</button></li>;
          })}
        </ul>
      </div>}

      {(p.tests.length > 0 || p.problems) && <div className="card row between" style={{ flexWrap: "wrap" }}>
        <div style={{ flex: "1 1 240px" }}><b>Practice tests</b><div className="small">
          {p.tests[0] && <>Last one{p.tests[0].at ? `, ${dayText(localDay(new Date(p.tests[0].at)))}` : ""}: {p.tests[0].right} of {p.tests[0].total} right{p.tests[1] ? `. The one before: ${p.tests[1].right} of ${p.tests[1].total}` : ""}. </>}
          {p.problems && <>Coding problems: {p.problems.solved} of {p.problems.total} solved{p.problems.helped ? `, ${p.problems.helped} with help` : ""}.</>}
        </div></div>
        <button className="btn" onClick={() => prepGo({ tab: "tests", ...(n ? { job: n } : {}) })}>Open the tests</button>
      </div>}

      <Session file={open} onClose={() => setOpen(null)} onOpen={onOpen} />
    </div>
  );
}

/** The change in words, once there is enough to compare: the older half of the rated sessions with the newer one. */
function trend(sessions: SessionRow[], rated: number) {
  if (!rated) return "The older ones have no rating.";
  const list = sessions.filter((s) => s.strong + s.solid + s.gap > 0);
  if (list.length < 4) return "";
  const half = Math.floor(list.length / 2);
  const share = (xs: SessionRow[]) => { const good = xs.reduce((t, s) => t + s.strong + s.solid, 0), of = xs.reduce((t, s) => t + s.strong + s.solid + s.gap, 0); return `${good} of ${of}`; };
  return `Strong or solid: ${share(list.slice(half))} answers at first, ${share(list.slice(0, half))} lately.`;
}

/** One session's answers as a bar: its length is how many, its colours how they went. */
function Bar({ s, most }: { s: SessionRow; most: number }) {
  const parts = FELT.map(([k]) => [k, s[k]] as const).filter(([, c]) => c > 0);
  const words = parts.length ? parts.map(([k, c]) => `${c} ${READS[k][1].toLowerCase()}`).join(", ") : `${s.answered} answered`;
  const left = s.answered - parts.reduce((t, [, c]) => t + c, 0);
  return (
    <span className="af-how">
      <span className="af-bar" title={words} style={{ width: `${Math.max(8, (s.answered / most) * 100)}%` }} aria-hidden>
        {parts.map(([k, c]) => <i key={k} className={k} style={{ flexGrow: c }} />)}{left > 0 && <i style={{ flexGrow: left }} />}
      </span>
      <span className="small">{words}</span>
    </span>
  );
}

/** A past session, to read again. */
function Session({ file, onClose, onOpen }: { file: string | null; onClose: () => void; onOpen: (f: Form) => void }) {
  const { person, data } = useApp();
  const [o, setO] = useState<Opened | null>(null);
  useEffect(() => {
    if (!file) return;
    let here = true;
    setO(null);
    kitNow<Opened>(person, { action: "kit-progress", file }).then((r) => { if (here) setO(r); }).catch((e) => { if (here) { fail("Could not open it", e); onClose(); } });
    return () => { here = false; };
  }, [file, person]); // eslint-disable-line react-hooks/exhaustive-deps
  const s = o?.session;
  const job = s && data.applications.find((a) => a.company === s.company && a.role === s.role);
  const form = (s && job) ? { ...fresh(job.n, s.round), date: s.date } : null;
  return (
    <Dialog open={!!file} onClose={onClose} label="A past session" wide>
      {!s ? <Skeleton rows={4} /> : <>
        <h2>{s.company}, {s.role}</h2>
        <p className="small">{s.real ? "Real interview" : "Practice"} · {roundLabel(s.round)} · {dayText(s.date)}{s.interviewer ? ` · ${s.interviewer}` : ""}</p>
        <div className="af-past">
          {s.turns.map((t, i) => (
            <div key={i}>
              <div className="row between" style={{ alignItems: "flex-start" }}><b>{t.q}</b>{t.rating && (s.real ? <span className={`chip ${READS[t.rating][0]}`}>{FELT.find(([k]) => k === t.rating)?.[1]}</span> : <Chip r={t.rating} />)}</div>
              <p className="af-said">{t.a || <span className="small">You did not note an answer.</span>}</p>
            </div>
          ))}
          {o.review && <div className="af-kept"><h2>Looked over</h2><Markdown text={o.review} /></div>}
        </div>
        <div className="row" style={{ justifyContent: "flex-end", gap: 8, marginTop: 14, flexWrap: "wrap" }}>
          {s.real && form && <button className="btn" onClick={() => onOpen({ ...form, file: s.file })}>Add more questions</button>}
          {s.real && form && <button className="btn" onClick={() => onOpen({ ...form, saved: { file: s.file, company: s.company, role: s.role, questions: s.turns.map((t) => t.q), stuck: s.turns.filter((t) => t.rating === "gap").map((t) => t.q) } })}>{o.review ? "Look it over again" : "Look it over with AI"}</button>}
          <button className="btn primary" onClick={onClose}>Close</button>
        </div>
      </>}
    </Dialog>
  );
}
