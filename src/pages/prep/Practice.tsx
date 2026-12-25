// Practice interview: one question at a time. Feedback comes after each answer, or for all
// of them at the end, like a real interview. Answers are typed, dictated or recorded.
// A session lives outside the component, so leaving the tab or the page
// doesn't lose it, and an answer still being read comes back when it's done.
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { useApp, store } from "../../state";
import { cliId } from "../../runs";
import { Icon } from "../../icons";
import { Empty } from "../../ui/bits";
import { Markdown } from "../../ui/Markdown";
import { fail, notify } from "../../ui/notify";
import { interviewJobs, JobSelect, kit, kitNow, reportPath, useAsked, type PrepAsk } from "./common";
import { isPhone, modKey } from "../../os";
import { bothAtOnce, clock, dictation, hint, howSaid, hush, sayAloud, sizeOf, useRecorder, useVoice, type Take } from "./voice";
import "./kit.css";
import "./practice.css";
import { isOffline } from "../../phone";

const ROUNDS = [
  ["screen", "Recruiter or HR call"], ["hiring-manager", "Hiring manager"], ["technical", "Technical"], ["resume", "My resume"],
  ["system-design", "Design or case study"], ["behavioral", "Behavioural"], ["ai-screen", "AI interviewer"],
] as const;
type Round = (typeof ROUNDS)[number][0];
const isRound = (r: string | undefined): r is Round => ROUNDS.some(([k]) => k === r);
const ROUND_NOTE: Partial<Record<Round, string>> = {
  resume: "One or two words from your resume first, then one project, deeper with each question. Interviews for AI and data jobs do this a lot.",
  "ai-screen": "Some companies start with a computer instead of a person. Three minutes for each answer, no hints, and feedback only at the end.",
};
/** Seconds for one answer when a computer holds the interview. */
const LIMIT = 180;
const STYLES = [["friendly", "Friendly"], ["normal", "Normal"], ["tough", "Tough"]] as const;
type Style = (typeof STYLES)[number][0];
const COUNTS = [3, 5, 8];
type How = { style: Style; count: number; atEnd: boolean; speak: boolean };
const HOW: How = { style: "normal", count: 5, atEnd: false, speak: false };
const howKey = "kit.practice.how";

const FELT = [["well", "Went well"], ["soso", "So-so"], ["stuck", "Got stuck"]] as const;
type Felt = (typeof FELT)[number][0];
type Try = { a: string; feedback?: string | null; rating?: string | null; tags?: string[]; secs?: number };
type Turn = {
  q: string; a?: string; feedback?: string | null; rating?: string | null; tags?: string[];
  /** Seconds it took out loud, when it was recorded. */
  secs?: number;
  /** How the person thought it went. "": not said yet. Practices from before this was asked don't have it. */
  felt?: Felt | "";
  /** Earlier answers to the same question, the first one first. */
  tries?: Try[];
  /** When the question was asked, and whether the time ran out without an answer. */
  at?: number; late?: boolean;
};
type Session = {
  company: string; role: string; report?: string; round: Round; date: string; file?: string; note?: string | null;
  turns: Turn[]; draft: string; ended?: { file: string | null; answered: number }; summary?: string; error?: string;
  id?: number; about?: string; style?: Style; count?: number; project?: string;
  /** The questions, when they are chosen before the start. */
  plan?: string[];
  atEnd?: boolean;
  /** An answer being given once more. */
  redo?: { i: number; draft: string };
};
type Busy = { key: object; label: string; since: number; cancel?: () => void } | null;
type Ready = { about: string; note: string | null; questions: string[]; project: string | null; projects: string[] };

// One session and one running step per person, shared by every mount of this tab.
const state = new Map<string, { s: Session | null; busy: Busy }>();
const subs = new Set<() => void>();
const get = (p: string) => state.get(p) ?? (state.set(p, { s: revive(store.get<Session | null>(`kit.practice.${p}`, null)), busy: null }), state.get(p)!);
/** After a restart nothing is running: an answer that was still being read goes back in the box. */
function revive(s: Session | null): Session | null {
  if (!s) return s;
  const i = s.turns.findIndex((t) => t.tries?.length && !t.feedback);
  if (i >= 0) return { ...s, turns: s.turns.map((t, k) => (k === i ? undo(t) : t)), redo: { i, draft: s.turns[i].a ?? "" } };
  const last = s.turns.at(-1);
  if (s.ended || !last) return s;
  // The clock of a question starts again.
  if (s.atEnd) return last.a || last.late ? s : { ...s, turns: [...s.turns.slice(0, -1), { ...last, at: Date.now() }] };
  if (!last.a || last.feedback) return s;
  return { ...s, turns: [...s.turns.slice(0, -1), { q: last.q }], draft: last.a };
}
/** Back to the answer before the last try. */
function undo(t: Turn): Turn {
  const tries = [...(t.tries ?? [])], old = tries.pop();
  return old ? { q: t.q, ...old, tries: tries.length ? tries : undefined } : t;
}
function put(p: string, patch: Partial<{ s: Session | null; busy: Busy }>) {
  const next = { ...get(p), ...patch };
  state.set(p, next);
  if ("s" in patch) store.set(`kit.practice.${p}`, next.s);
  subs.forEach((f) => f());
}
const patchS = (p: string, f: (s: Session) => Session) => { const s = get(p).s; if (s) put(p, { s: f(s) }); };
function useSession(p: string) {
  return useSyncExternalStore((f) => { subs.add(f); return () => subs.delete(f); }, () => get(p));
}

// Recordings, by person, question and try. In memory only: they go with the practice, or with the app.
const takes = new Map<string, Take>();
function keepTake(p: string, key: string, t: Take | null) {
  const old = takes.get(key);
  if (old) URL.revokeObjectURL(old.url);
  if (t) takes.set(key, t); else takes.delete(key);
  put(p, {});
}
const dropTakes = (p: string) => { for (const [k, t] of takes) if (k.startsWith(`${p}:`)) { URL.revokeObjectURL(t.url); takes.delete(k); } };
/** The question read aloud last, so coming back to the tab doesn't read it again. */
let spoken = "";

const args = (s: Session) => ({
  company: s.company, role: s.role, report: s.report, round: s.round, date: s.date, file: s.file, style: s.style, count: s.count, plan: s.plan, project: s.project,
  turns: s.turns.map(({ q, a, tags, rating, secs, late }) => ({ q, a, tags, rating, secs, late })), cli: cliId(),
});

/** One AI run. When the person ended it or went on to something else, what it brings is dropped. */
async function run<T>(p: string, label: string, action: { action: `kit-${string}` } & Record<string, unknown>, got: (r: T) => void, lost: (msg: string) => void) {
  const key = {};
  const mine = () => get(p).busy?.key === key;
  put(p, { busy: { key, label, since: Date.now() } });
  try {
    const h = await kit<T>(p, action, (e) => {
      if (e.type !== "status" || !mine()) return;
      put(p, { busy: { ...get(p).busy!, label: e.label } });
      const { file } = e as { file?: string };
      if (file) patchS(p, (x) => ({ ...x, file }));
    });
    if (!mine()) { h.cancel(); h.done.catch(() => {}); return; }
    put(p, { busy: { ...get(p).busy!, cancel: h.cancel } });
    const r = await h.done;
    if (!mine()) return;
    put(p, { busy: null });
    got(r);
  } catch (e) {
    if (!mine()) return;
    put(p, { busy: null });
    // The reply only exists on this phone's request, so after a dropped connection it is lost.
    const msg = isOffline(e) ? "The connection to your computer dropped, so this reply can't reach the phone. Asking again uses your AI account once more." : e instanceof Error ? e.message : String(e);
    lost(/stopped\.$/i.test(msg) ? "" : msg);
  }
}

/** Ask for the next question (and feedback on the last answer, if there is one). */
function step(p: string) {
  const s = get(p).s;
  if (!s) return;
  const answering = !!s.turns.at(-1)?.a;
  patchS(p, (x) => ({ ...x, error: undefined }));
  run<{ file: string | null; note: string | null; feedback: string | null; rating: string | null; tags: string[]; question: string | null }>(p, answering ? "Reading your answer…" : "Getting the first question…", { action: "kit-practice", ...args(s) },
    (r) => {
      patchS(p, (x) => {
        const turns = [...x.turns];
        if (answering) turns[turns.length - 1] = { ...turns[turns.length - 1], feedback: r.feedback, rating: r.rating, tags: r.tags };
        return { ...x, file: r.file ?? x.file, note: x.turns.length ? x.note : r.note, turns: r.question ? [...turns, { q: r.question }] : turns };
      });
      if (answering && !r.question) finish(p);
    },
    // The answer goes back in the box so nothing typed is lost.
    (msg) => patchS(p, (x) => {
      if (!answering) return { ...x, error: msg || undefined };
      const last = x.turns[x.turns.length - 1];
      return { ...x, turns: [...x.turns.slice(0, -1), { q: last.q }], draft: last.a ?? "", error: msg || undefined };
    }));
}

/** Feedback on all the answers, in one run. */
function review(p: string) {
  const s = get(p).s;
  if (!s) return;
  patchS(p, (x) => ({ ...x, error: undefined }));
  run<{ file: string; items: { feedback: string | null; rating: string | null; tags: string[] }[]; summary: string | null }>(p, "Reading all your answers…", { action: "kit-practice-review", ...args(s) },
    (r) => patchS(p, (x) => {
      let k = 0;
      return { ...x, file: r.file, summary: r.summary ?? undefined, turns: x.turns.map((t) => (t.a ? { ...t, ...r.items[k++] } : t)) };
    }),
    (msg) => patchS(p, (x) => ({ ...x, error: msg || undefined })));
}

/** The same question once more. Both answers stay on the screen; the later one is in the saved practice. */
function again(p: string, i: number, a: string, secs?: number) {
  const s = get(p).s, old = s?.turns[i];
  if (!s || !old?.a) return;
  const first: Try = { a: old.a, feedback: old.feedback, rating: old.rating, tags: old.tags, secs: old.secs };
  patchS(p, (x) => ({ ...x, redo: undefined, turns: x.turns.map((t, k) => (k === i ? { q: t.q, a, secs, tries: [...(t.tries ?? []), first] } : t)) }));
  run<{ file: string; feedback: string; rating: string | null; tags: string[] }>(p, "Comparing it with your first try…", { action: "kit-practice-again", ...args(get(p).s!), at: i, first: { a: first.a, rating: first.rating, tags: first.tags } },
    (r) => patchS(p, (x) => ({ ...x, file: r.file, turns: x.turns.map((t, k) => (k === i ? { ...t, feedback: r.feedback, rating: r.rating, tags: r.tags } : t)) })),
    (msg) => {
      patchS(p, (x) => ({ ...x, redo: { i, draft: a }, turns: x.turns.map((t, k) => (k === i ? undo(t) : t)) }));
      if (msg) fail("Could not get feedback on this try", msg);
    });
}

/** Save the answers and end the questions. True when there was something to save. */
async function finish(p: string) {
  const s = get(p).s;
  if (!s) return false;
  get(p).busy?.cancel?.();
  const key = {};
  put(p, { busy: { key, label: "Saving your answers…", since: Date.now() } });
  try {
    const r = await kitNow<{ file: string | null; answered: number }>(p, { action: "kit-practice-end", ...args(s) });
    patchS(p, (x) => ({ ...x, file: r.file ?? undefined, ended: r, error: undefined, turns: x.turns.filter((t) => t.a || t.late) }));
    if (r.file) notify({ type: "ok", title: "Practice saved", desc: "Your answers are kept with your interview notes, for later prep.", dur: 5000 });
    return r.answered > 0;
  } catch (e) { fail("Could not save the practice", e); return false; }
  finally { if (get(p).busy?.key === key) put(p, { busy: null }); }
}

/** The next chosen question, or the end and its feedback. */
async function goOn(p: string) {
  const s = get(p).s, next = s?.plan?.[s.turns.length];
  if (next) patchS(p, (x) => ({ ...x, turns: [...x.turns, { q: next, at: Date.now() }] }));
  else if (await finish(p)) review(p);
}

export default function Practice() {
  const { person } = useApp();
  const { s, busy } = useSession(person);
  const asked = useAsked("practice");
  const [who] = useState(person);
  const [setup, setSetup] = useState(!!asked);
  const mine = who === person;
  if (s && !(setup && mine)) return <Chat key={person} person={person} s={s} busy={busy} />;
  return <Setup key={person} person={person} asked={mine ? asked : null} open={s} onDone={() => setSetup(false)} />;
}

/* ===== Before it starts ===== */

function Setup({ person, asked, open, onDone }: { person: string; asked: PrepAsk | null; open: Session | null; onDone: () => void }) {
  const { data } = useApp();
  const [n, setN] = useState(asked?.job ?? "");
  const [given, setGiven] = useState(() => { const q = asked?.questions?.map((x) => x.trim()).filter(Boolean); return q?.length ? q : null; });
  const [round, setRound] = useState<Round>(isRound(asked?.round) ? asked.round : given ? "technical" : "behavioral");
  const [how, setHowState] = useState<How>(() => ({ ...HOW, ...store.get<Partial<How>>(howKey, {}) }));
  const setHow = (x: Partial<How>) => { const next = { ...how, ...x }; setHowState(next); store.set(howKey, next); };
  const [project, setProject] = useState("");
  const [ready, setReady] = useState<Ready | null>(null);
  const [starting, setStarting] = useState(false);
  const voice = useVoice();
  const job = data.applications.find((a) => a.n === n);
  const jobs = interviewJobs(data.applications);
  const ai = round === "ai-screen";
  const atEnd = ai || how.atEnd;
  const count = given?.length ?? how.count;
  const report = job && reportPath(job);
  const ask = () => kitNow<Ready>(person, { action: "kit-practice-ready", company: job?.company ?? "", role: job?.role ?? "", report, round, project: round === "resume" ? project : "", count: how.count });

  // What it will be about: read from the person's own files, no AI.
  useEffect(() => {
    let old = false;
    setReady(null);
    if (!given) ask().then((r) => { if (!old) setReady(r); }, () => {});
    return () => { old = true; };
  }, [person, n, round, project, how.count, !given]); // eslint-disable-line react-hooks/exhaustive-deps

  const start = async () => {
    setStarting(true);
    try {
      const r = given ? null : await ask();
      const plan = given ?? (atEnd ? r?.questions : undefined);
      const first = plan?.[0] ?? r?.questions[0];
      if (open && !open.ended && open.turns.some((t) => t.a)) {
        get(person).busy?.cancel?.();
        await kitNow(person, { action: "kit-practice-end", ...args(open) });
        notify({ type: "ok", title: "Your earlier practice is saved", dur: 4000 });
      }
      dropTakes(person); spoken = "";
      put(person, { busy: null, s: {
        id: Date.now(), company: job?.company ?? "", role: job?.role ?? "", report, round, date: localDay(), style: ai ? "normal" : how.style, atEnd, plan, count: plan?.length ?? how.count, project: r?.project ?? undefined,
        about: r?.about ?? `This interview is about the ${count === 1 ? "question" : `${count} questions`} you picked.`, note: r?.note, turns: first ? [{ q: first, at: Date.now() }] : [], draft: "",
      } });
      onDone();
      if (!first) step(person);
    } catch (e) { fail("Could not start the practice", e); }
    finally { setStarting(false); }
  };
  const answered = open && !open.ended ? open.turns.filter((t) => t.a).length : 0;

  return (
    <div className="kit pr">
      {answered > 0 && <div className="card small pr-note">You have a practice open{open?.company ? ` for ${open.company}` : ""}, with {answered} answered. It is saved when you start a new one. <button className="btn ghost" onClick={onDone}>Go back to it</button></div>}
      <div className="card pr-setup">
        <h2>Practise before the real thing</h2>
        <p className="small">Job Desk plays the interviewer, one question at a time. Answer the way you would say it: type, dictate or record yourself. A recording stays in this window and is not kept.</p>
        <div className="stack" style={{ gap: 14 }}>
          {job && !jobs.includes(job)
            ? <div className="row"><span><b>{job.company}</b>, {job.role}</span><button className="btn ghost" onClick={() => setN("")}>Change</button></div>
            : jobs.length ? <JobSelect apps={data.applications} value={n} onChange={setN} placeholder="No job in mind, just practise" />
            : <div className="small">You have no jobs to pick yet, so this is a general practice.</div>}
          {given
            ? <div><Label>You will be asked these, in this order</Label><ol className="small pr-given">{given.map((q, i) => <li key={i}>{q}</li>)}</ol><button className="btn ghost" onClick={() => setGiven(null)}>Use other questions</button></div>
            : <>
              <div>
                <Label>What kind of interview?</Label>
                <Seg wrap value={round} of={ROUNDS} onPick={setRound} label="Kind of interview" />
                {ROUND_NOTE[round] && <div className="small pr-under">{ROUND_NOTE[round]}</div>}
              </div>
              {round === "resume" && ready && ready.projects.length > 1 && <label><Label>Which project?</Label>
                <select className="input" value={project} onChange={(e) => setProject(e.target.value)}><option value="">The one closest to this job</option>{ready.projects.map((x) => <option key={x} value={x}>{x}</option>)}</select></label>}
            </>}
          <div className="pr-pair">
            {!given && <div><Label>How many questions?</Label><Seg value={how.count} of={COUNTS.map((c) => [c, String(c)] as const)} onPick={(c) => setHow({ count: c })} label="How many questions" /></div>}
            {!ai && !atEnd && <div><Label>Interviewer</Label><Seg value={how.style} of={STYLES} onPick={(x) => setHow({ style: x })} label="Interviewer" /></div>}
          </div>
          {!ai && <div>
            <Label>When do you want feedback?</Label>
            <Seg value={how.atEnd ? "end" : "each"} of={[["each", "After each answer"], ["end", "All at the end"]] as const} onPick={(x) => setHow({ atEnd: x === "end" })} label="When to get feedback" />
          </div>}
          {voice && <div className="row"><button className={`toggle${how.speak ? "" : " off"}`} role="switch" aria-checked={how.speak} aria-label="Read the questions aloud" onClick={() => setHow({ speak: !how.speak })} /><span>Read the questions aloud</span></div>}
          {ready && <div className="small pr-about">{ready.about}{ready.note && <><br />{ready.note}</>}</div>}
          <div>
            <button className="btn primary" disabled={starting} onClick={start}><Icon name={starting ? "loader" : "mic"} size="sm" />Start practice</button>
            <div className="small pr-under">{atEnd
              ? `No waiting between questions. Uses your AI plan once, after the last answer.${given ? "" : " The questions are made from your own files, so they don't follow up on what you say."}`
              : `Each answer takes about half a minute to read, and uses your AI plan: ${count === 1 ? "once" : `${count} times`} in all.${given ? "" : " The next question follows from what you say."}`}</div>
          </div>
        </div>
      </div>
    </div>
  );
}

const Label = ({ children }: { children: string }) => <div className="small pr-label">{children}</div>;
function Seg<T extends string | number>({ value, of, onPick, label, wrap }: { value: T; of: readonly (readonly [T, string])[]; onPick: (v: T) => void; label: string; wrap?: boolean }) {
  return <div className={`seg${wrap ? " kit-rounds" : ""}`} role="group" aria-label={label}>{of.map(([k, text]) => <button key={k} className={value === k ? "on" : ""} aria-pressed={value === k} onClick={() => onPick(k)}>{text}</button>)}</div>;
}

/* ===== The interview ===== */

function Chat({ person, s, busy }: { person: string; s: Session; busy: Busy }) {
  const [now, setNow] = useState(Date.now());
  const [speak, setSpeakState] = useState(() => !!store.get<Partial<How>>(howKey, {}).speak);
  const [hinted, setHinted] = useState(-1);
  const end = useRef<HTMLDivElement>(null);
  const box = useRef<HTMLTextAreaElement>(null);
  const recFor = useRef("");
  const voice = useVoice();
  const rec = useRecorder((t) => keepTake(person, recFor.current, t));

  const cur = s.turns.length - 1, last = s.turns[cur];
  const ai = s.round === "ai-screen";
  // Nothing is said about the answers while a practice with its feedback at the end goes on.
  const quiet = !!s.atEnd && !s.ended;
  // The person says how it went before the feedback shows, and before the next question.
  const unseen = s.turns.some((t) => t.felt === "" && t.feedback);
  const waiting = !!last && !last.a && !last.late && !s.ended && !unseen;
  const { redo } = s;
  const at = redo ? redo.i : cur;
  const draft = redo ? redo.draft : s.draft;
  const takeKey = `${person}:${at}:${redo ? (s.turns[at]?.tries?.length ?? 0) + 1 : 0}`;
  const take = takes.get(takeKey);
  const label = ROUNDS.find(([k]) => k === s.round)?.[1] ?? "";
  const answered = s.turns.filter((t) => t.a).length;
  const left = ai && waiting && last.at ? Math.min(LIMIT, LIMIT - (now - last.at) / 1000) : null;
  const timed = left !== null;

  useEffect(() => { if (!busy && !timed) return; setNow(Date.now()); const t = setInterval(() => setNow(Date.now()), 1000); return () => clearInterval(t); }, [!!busy, timed]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { end.current?.scrollIntoView({ block: "nearest", behavior: "smooth" }); }, [s.turns.length, !!busy, !!s.ended, unseen]);
  useEffect(() => { if (!busy && (waiting || redo)) box.current?.focus(); }, [!!busy, waiting, redo?.i, cur]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => hush, []);
  const question = waiting && !busy && !redo ? last.q : "";
  useEffect(() => {
    const id = `${person}:${s.id}:${cur}`;
    if (!speak || !voice || !question || spoken === id) return;
    spoken = id;
    sayAloud(question);
  }, [speak, voice, question, cur]); // eslint-disable-line react-hooks/exhaustive-deps

  const setSpeak = (on: boolean) => { setSpeakState(on); store.set(howKey, { ...HOW, ...store.get<Partial<How>>(howKey, {}), speak: on }); if (!on) hush(); };
  const setDraft = (text: string) => patchS(person, (x) => (x.redo ? { ...x, redo: { ...x.redo, draft: text } } : { ...x, draft: text }));
  const record = () => { recFor.current = takeKey; rec.start(); box.current?.focus(); };

  const send = (timeUp = false) => {
    const a = draft.trim();
    if (busy || (!a && !timeUp) || !(waiting || redo)) return;
    if (a.length > 6000 && !timeUp) { fail("That answer is very long", "Keep it under 6000 characters. In a real interview, two minutes is plenty."); return; }
    const secs = rec.state === "on" ? rec.secs : take?.secs;
    rec.stop(); hush();
    if (redo) { again(person, redo.i, a, secs); return; }
    patchS(person, (x) => ({ ...x, draft: "", error: undefined, turns: [...x.turns.slice(0, -1), a ? { ...x.turns[x.turns.length - 1], a, secs, felt: "" } : { ...x.turns[x.turns.length - 1], late: true }] }));
    if (s.atEnd) goOn(person); else step(person);
  };
  useEffect(() => { if (left !== null && left <= 0) send(true); }, [left !== null && left <= 0]); // eslint-disable-line react-hooks/exhaustive-deps

  const overall = () => run<{ summary: string }>(person, "Looking over the whole interview…", { action: "kit-practice-summary", ...args(s) },
    (r) => patchS(person, (x) => ({ ...x, summary: r.summary })), (msg) => { if (msg) fail("Could not get the overall read", msg); });
  const another = () => { busy?.cancel?.(); rec.stop(); dropTakes(person); put(person, { s: null, busy: null }); };
  const feel = (i: number, felt: Felt) => patchS(person, (x) => ({ ...x, turns: x.turns.map((t, k) => (k === i ? { ...t, felt } : t)) }));
  const showAll = () => patchS(person, (x) => ({ ...x, turns: x.turns.map((t) => (t.felt === "" ? { ...t, felt: undefined } : t)) }));
  const under = !rec.possible || rec.problem ? `${rec.problem} ${dictation ?? ""}`.trim()
    : rec.state === "on" ? (rec.silent ? "Nothing heard yet. Is the microphone muted?" : bothAtOnce && dictation ? dictation : "Speak as you would to a person. Then write the main points in the box.")
    : take && !draft.trim() ? "The feedback reads the text, so write the main points of what you said in the box."
    : sizeOf(draft) || "Aim for about two minutes spoken: the point first, then the story.";

  return (
    <div className="kit pr">
      <div className="row between pr-head">
        <div>{s.company ? <><b>{s.company}</b>, {s.role}</> : <b>General practice</b>} <span className="small">· {label} · {s.count && waiting ? `question ${s.turns.length} of ${s.count}` : `${answered} answered`}</span></div>
        <div className="row" style={{ gap: 8 }}>
          {voice && !s.ended && <button className="btn ghost" aria-pressed={speak} onClick={() => setSpeak(!speak)}>{speak ? "Stop reading aloud" : "Read aloud"}</button>}
          {!s.ended && <button className="btn" onClick={() => { rec.stop(); finish(person); }} disabled={!!busy && !answered}><Icon name="check" size="sm" />End practice</button>}
          {s.ended && <button className="btn" onClick={another}><Icon name="refresh" size="sm" />Start another</button>}
        </div>
      </div>
      {(s.about || s.note) && <div className="card small pr-note">{s.about}{s.about && s.note && <br />}{s.note}</div>}

      <div className="kit-chat">
        {s.turns.map((t, i) => (unseen && i === cur && !t.a ? null :
          <div key={i} style={{ display: "contents" }}>
            <div className="kit-msg them"><span className="who">Interviewer</span>{ai && i > 0 && "Thank you. "}{t.q}
              {voice && !t.a && !t.late && !s.ended && <button className="btn ghost pr-say" onClick={() => sayAloud(t.q)}><Icon name="play" size="sm" />Read it to me</button>}</div>
            {t.tries?.map((old, k) => <details key={k} className="pr-old"><summary className="small">{k ? `Try ${k + 1}` : "Your first try"}{old.rating && <Rating r={old.rating} />}</summary>
              <div className="pr-old-in"><div style={{ whiteSpace: "pre-wrap" }}>{old.a}</div><Listen take={takes.get(`${person}:${i}:${k}`)} />{old.feedback && <div className="md"><Markdown text={old.feedback} /></div>}</div></details>)}
            {t.a && <div className="kit-msg me"><span className="who">{t.tries?.length ? "You, once more" : "You"}</span>{t.a}</div>}
            {t.late && <div className="small pr-said">The time ran out before you answered.</div>}
            {t.a && !quiet && <Said t={t} take={takes.get(`${person}:${i}:${t.tries?.length ?? 0}`)} />}
            {t.felt === "" && !quiet && (t.feedback || busy) && <div className="pr-felt" role="group" aria-label="How did that go?"><b className="small">How did that go?</b>
              {FELT.map(([k, text]) => <button key={k} className="btn" onClick={() => feel(i, k)}>{text}</button>)}
              {t.feedback && <span className="small">Pick one to see the feedback.</span>}</div>}
            {t.feedback && t.felt !== "" && <div className={`kit-feedback ${t.rating ?? ""}`}>
              <div className="row between" style={{ marginBottom: 6 }}><b className="small">Feedback</b>{t.rating && <Rating r={t.rating} />}</div>
              {judged(t) && <p className="small" style={{ marginTop: 0 }}>{judged(t)}</p>}
              <div className="md"><Markdown text={t.feedback} /></div>
              {!busy && !redo && !quiet && <button className="btn pr-again" onClick={() => patchS(person, (x) => ({ ...x, redo: { i, draft: "" } }))}><Icon name="refresh" size="sm" />Try that answer again</button>}
            </div>}
          </div>
        ))}
        {busy && <div className="kit-wait" role="status"><Icon name="loader" size="sm" />{busy.label} {Math.max(0, Math.round((now - busy.since) / 1000))} s
          {busy.cancel && <button className="btn ghost" style={{ padding: "2px 10px" }} onClick={() => busy.cancel?.()}>Stop</button>}</div>}
        {s.error && !busy && <div className="card" style={{ background: "var(--bad-soft)", boxShadow: "none" }}>
          <div className="small">{s.error}</div>
          <button className="btn" style={{ marginTop: 8 }} onClick={() => (s.ended ? review(person) : draft.trim() ? send() : step(person))}>Try again</button>
        </div>}
        {s.turns.length === 0 && !busy && !s.error && !s.ended && <Empty icon="mic" title="Ready when you are"><button className="btn primary" onClick={() => step(person)}>Ask the first question</button></Empty>}
        {unseen && s.atEnd && <div><button className="btn ghost" onClick={showAll}>Show all the feedback now</button></div>}
        <div ref={end} />
      </div>

      {(waiting || redo) && !busy && <div className="kit-answer">
        {redo && <div className="row between pr-redo"><span><b className="small">Once more:</b> {s.turns[redo.i]?.q}</span><button className="btn ghost" onClick={() => { rec.stop(); patchS(person, (x) => ({ ...x, redo: undefined })); }}>Leave it</button></div>}
        {hinted === at && <ul className="small pr-hint">{hint(s.turns[at].q).map((x) => <li key={x}>{x}</li>)}</ul>}
        <textarea ref={box} className="input" aria-label="Your answer" placeholder="Answer the way you would say it out loud." value={draft}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => { if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) { e.preventDefault(); send(); } }} />
        <div className="row between pr-tools">
          <div className="row pr-left">
            {rec.can && (rec.state === "on"
              ? <button className="btn pr-rec on" onClick={rec.stop}><i /><span>Stop {clock(rec.secs)}</span><span className="pr-level"><span ref={rec.meter} /></span></button>
              : <button className="btn pr-rec" disabled={rec.state === "asking"} onClick={record}><Icon name="mic" size="sm" />{take ? "Record again" : "Record my answer"}</button>)}
            {rec.state !== "on" && <Listen take={take} />}
            {rec.problem && rec.possible && <button className="btn ghost" onClick={record}>Try the microphone again</button>}
            {!ai && hinted !== at && <button className="btn ghost" onClick={() => { setHinted(at); box.current?.focus(); }}><Icon name="bulb" size="sm" />Give me a hint</button>}
          </div>
          <div className="row" style={{ gap: 10 }}>
            {left !== null && <span className={`small pr-clock${left < 30 ? " low" : ""}`} role="timer"><Icon name="clock" size="sm" />{clock(Math.ceil(left))} left</span>}
            <button className="btn primary" disabled={!draft.trim()} onClick={() => send()} title={isPhone ? undefined : `${modKey}+Enter`}>Send answer<Icon name="send" size="sm" /></button>
          </div>
        </div>
        <div className="small pr-under">{under}</div>
      </div>}

      {s.ended && !unseen && <Done s={s} busy={!!busy} onOverall={overall} onReview={() => review(person)} />}
    </div>
  );
}

/** How an answer was said: worked out here, without AI. */
function Said({ t, take }: { t: Turn; take?: Take }) {
  const { line, tip } = howSaid(t.a ?? "", t.q, t.secs);
  return <div className="small pr-said"><span>{line}{tip && <> <b>{tip}</b></>}</span><Listen take={take} /></div>;
}

function Listen({ take }: { take?: Take }) {
  const el = useRef<HTMLAudioElement>(null);
  const [on, setOn] = useState(false);
  const [at, setAt] = useState(0);
  if (!take) return null;
  return <span className="pr-listen">
    <button className="btn ghost" onClick={() => { const a = el.current; if (!a) return; if (on) { a.pause(); a.currentTime = 0; } else a.play().catch((e) => fail("Could not play the recording", e)); }}><Icon name={on ? "x" : "play"} size="sm" />{on ? `Stop ${clock(at)}` : `Listen back, ${clock(take.secs)}`}</button>
    <audio ref={el} src={take.url} onPlay={() => { hush(); setOn(true); }} onPause={() => setOn(false)} onEnded={() => setOn(false)} onTimeUpdate={(e) => setAt(e.currentTarget.currentTime)} />
  </span>;
}

const ORDER = ["gap", "solid", "strong"], FEEL = ["stuck", "soso", "well"];
/** Where the person's own view and the feedback differ. */
function judged(t: Turn) {
  if (!t.felt || !t.rating) return "";
  const d = FEEL.indexOf(t.felt) - ORDER.indexOf(t.rating);
  return d === 0 ? "You judged this one right." : d > 0 ? "You thought this went better than it did. Look at what to sharpen." : "This went better than you thought.";
}

function Done({ s, busy, onOverall, onReview }: { s: Session; busy: boolean; onOverall: () => void; onReview: () => void }) {
  const rated = s.turns.filter((t) => t.a);
  const count = (r: string) => rated.filter((t) => t.rating === r).length;
  const gaps = rated.filter((t) => t.rating === "gap");
  const late = s.turns.filter((t) => t.late);
  const own = rated.filter((t) => t.felt && t.rating);
  const right = own.filter((t) => FEEL.indexOf(t.felt!) === ORDER.indexOf(t.rating!)).length;
  // Answers without feedback: the interview was ended early, or its feedback comes at the end.
  const unread = !!s.atEnd && !rated.some((t) => t.feedback);
  return (
    <div className="card" style={{ marginTop: 14 }}>
      <h2 style={{ marginTop: 0 }}>How it went</h2>
      {rated.length === 0 ? <p className="small">You didn't answer any questions, so nothing was saved.</p> : <>
        <p className="small">{rated.length} {rated.length === 1 ? "answer" : "answers"}{unread ? "." : `: ${count("strong")} strong, ${count("solid")} solid, ${count("gap")} to work on.`}
          {own.length > 1 && ` You judged ${right} of ${own.length} the way the feedback did.`}</p>
        {gaps.length > 0 && <><b className="small">Work on these before the interview:</b><ul className="small">{gaps.map((t, i) => <li key={i}>{t.q}</li>)}</ul></>}
        {late.length > 0 && <><b className="small">No answer in time:</b><ul className="small">{late.map((t, i) => <li key={i}>{t.q}</li>)}</ul></>}
        {s.summary ? <div className="md" style={{ marginTop: 10 }}><Markdown text={s.summary} /></div>
          : unread ? !busy && !s.error && <><button className="btn primary" onClick={onReview}><Icon name="bulb" size="sm" />Get feedback on {rated.length === 1 ? "my answer" : "all my answers"}</button><div className="small pr-under">Uses your AI plan once.</div></>
          : <button className="btn" disabled={busy} onClick={onOverall}><Icon name="bulb" size="sm" />Get an overall read with AI</button>}
      </>}
    </div>
  );
}

function Rating({ r }: { r: string }) {
  const [cls, label] = r === "strong" ? ["c-applied", "Strong"] : r === "gap" ? ["c-bad", "Needs work"] : ["c-info", "Solid"];
  return <span className={`chip ${cls}`}>{label}</span>;
}

function localDay() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}
