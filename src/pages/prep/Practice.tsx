// Practice interview: one question at a time, feedback on each answer.
// A session lives outside the component, so leaving the tab or the page
// doesn't lose it, and an answer still being read comes back when it's done.
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { useApp, store } from "../../state";
import { cliId } from "../../runs";
import { Icon } from "../../icons";
import { Empty } from "../../ui/bits";
import { Markdown } from "../../ui/Markdown";
import { fail, notify } from "../../ui/notify";
import { JobSelect, kit, kitNow, reportPath } from "./common";
import { modKey } from "../../os";
import "./kit.css";
import { isOffline } from "../../phone";

const ROUNDS = [
  ["screen", "Recruiter or HR call"], ["hiring-manager", "Hiring manager"], ["technical", "Technical"],
  ["system-design", "Design or case study"], ["behavioral", "Behavioural"],
] as const;
type Round = (typeof ROUNDS)[number][0];
type Turn = { q: string; a?: string; feedback?: string | null; rating?: string | null; tags?: string[] };
type Session = {
  company: string; role: string; report?: string; round: Round; date: string; file?: string; note?: string | null;
  turns: Turn[]; draft: string; ended?: { file: string | null; answered: number }; summary?: string; error?: string;
};
type Busy = { label: string; since: number; cancel?: () => void } | null;

// One session and one running step per person, shared by every mount of this tab.
const state = new Map<string, { s: Session | null; busy: Busy }>();
const subs = new Set<() => void>();
const get = (p: string) => state.get(p) ?? (state.set(p, { s: revive(store.get<Session | null>(`kit.practice.${p}`, null)), busy: null }), state.get(p)!);
/** After a restart nothing is running: an answer that was still being read goes back in the box. */
function revive(s: Session | null) {
  const last = s?.turns.at(-1);
  if (!s || s.ended || !last?.a || last.feedback) return s;
  return { ...s, turns: [...s.turns.slice(0, -1), { q: last.q }], draft: last.a };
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

const args = (s: Session) => ({ company: s.company, role: s.role, report: s.report, round: s.round, date: s.date, file: s.file, turns: s.turns.map(({ q, a, tags }) => ({ q, a, tags })), cli: cliId() });

/** Ask for the next question (and feedback on the last answer, if there is one). */
async function step(p: string) {
  const s = get(p).s;
  if (!s) return;
  const answering = !!s.turns.at(-1)?.a;
  put(p, { busy: { label: answering ? "Reading your answer…" : "Getting the first question…", since: Date.now() } });
  patchS(p, (x) => ({ ...x, error: undefined }));
  try {
    const h = await kit<{ file: string; note: string | null; feedback: string | null; rating: string | null; tags: string[]; question: string }>(p, { action: "kit-practice", ...args(s) },
      (e) => { if (e.type === "status") put(p, { busy: { ...(get(p).busy ?? { since: Date.now() }), label: e.label } }); });
    put(p, { busy: { ...(get(p).busy ?? { label: "", since: Date.now() }), cancel: h.cancel } });
    const r = await h.done;
    patchS(p, (x) => {
      const turns = [...x.turns];
      if (answering) turns[turns.length - 1] = { ...turns[turns.length - 1], feedback: r.feedback, rating: r.rating, tags: r.tags };
      return { ...x, file: r.file, note: x.turns.length ? x.note : r.note, turns: [...turns, { q: r.question }] };
    });
  } catch (e) {
    // The reply only exists on this phone's request, so after a dropped connection it is lost.
    const msg = isOffline(e) ? "The connection to your computer dropped, so this reply can't reach the phone. Asking again uses your AI account once more." : e instanceof Error ? e.message : String(e);
    // The answer goes back in the box so nothing typed is lost.
    patchS(p, (x) => {
      if (!answering) return { ...x, error: msg };
      const turns = [...x.turns]; const last = turns[turns.length - 1];
      turns[turns.length - 1] = { q: last.q };
      return { ...x, turns, draft: last.a ?? "", error: /stopped/i.test(msg) ? undefined : msg };
    });
  } finally { put(p, { busy: null }); }
}

export default function Practice() {
  const { person, data } = useApp();
  const { s, busy } = useSession(person);
  const [n, setN] = useState("");
  const [round, setRound] = useState<Round>("behavioral");
  const job = data.applications.find((a) => a.n === n);

  const start = () => {
    if (!job) return;
    put(person, { s: { company: job.company, role: job.role, report: reportPath(job), round, date: localDay(), turns: [], draft: "" } });
    step(person);
  };

  if (!s) return (
    <div className="kit">
      <div className="card" style={{ maxWidth: 680 }}>
        <h2 style={{ marginTop: 0 }}>Practise before the real thing</h2>
        <p className="small">Job Desk plays the interviewer for the job you pick. It asks one question at a time; you type your answer the way you'd say it, and it tells you what worked and what to sharpen. Each answer takes about half a minute to read, and uses your AI plan.</p>
        <div className="stack" style={{ gap: 12, marginTop: 6 }}>
          <JobSelect apps={data.applications} value={n} onChange={setN} placeholder="Which job is the interview for?" />
          <div>
            <div className="small" style={{ marginBottom: 6, fontWeight: 600 }}>What kind of interview?</div>
            <div className="seg kit-rounds">{ROUNDS.map(([k, label]) => <button key={k} className={round === k ? "on" : ""} onClick={() => setRound(k)}>{label}</button>)}</div>
          </div>
          <div><button className="btn primary" disabled={!job} onClick={start}><Icon name="mic" size="sm" />Start practice</button></div>
        </div>
      </div>
    </div>
  );
  return <Chat person={person} s={s} busy={busy} />;
}

function Chat({ person, s, busy }: { person: string; s: Session; busy: Busy }) {
  const [now, setNow] = useState(Date.now());
  const end = useRef<HTMLDivElement>(null);
  const box = useRef<HTMLTextAreaElement>(null);
  useEffect(() => { if (!busy) return; const t = setInterval(() => setNow(Date.now()), 1000); return () => clearInterval(t); }, [busy]);
  useEffect(() => { end.current?.scrollIntoView({ block: "nearest", behavior: "smooth" }); }, [s.turns.length, !!busy, !!s.ended]);
  useEffect(() => { if (!busy && !s.ended) box.current?.focus(); }, [busy, s.ended]);

  const last = s.turns.at(-1);
  const waiting = !!last && !last.a && !s.ended;
  const label = ROUNDS.find(([k]) => k === s.round)?.[1] ?? "";
  const answered = s.turns.filter((t) => t.a).length;

  const send = () => {
    const a = s.draft.trim();
    if (!a || busy || !waiting) return;
    if (a.length > 6000) { fail("That answer is very long", "Keep it under 6000 characters. In a real interview, two minutes is plenty."); return; }
    patchS(person, (x) => ({ ...x, draft: "", turns: [...x.turns.slice(0, -1), { ...x.turns[x.turns.length - 1], a }] }));
    step(person);
  };
  const finish = async () => {
    busy?.cancel?.();
    try {
      const r = await kitNow<{ file: string | null; answered: number }>(person, { action: "kit-practice-end", ...args(s) });
      patchS(person, (x) => ({ ...x, ended: r, turns: x.turns.filter((t) => t.a) }));
      if (r.file) notify({ type: "ok", title: "Practice saved", desc: "Your answers are kept with your interview notes, for later prep.", dur: 5000 });
    } catch (e) { fail("Could not save the practice", e); }
  };
  const overall = async () => {
    put(person, { busy: { label: "Looking over the whole interview…", since: Date.now() } });
    try {
      const h = await kit<{ summary: string }>(person, { action: "kit-practice-summary", ...args(s) });
      put(person, { busy: { label: "Looking over the whole interview…", since: Date.now(), cancel: h.cancel } });
      const r = await h.done;
      patchS(person, (x) => ({ ...x, summary: r.summary }));
    } catch (e) { if (!/stopped/i.test(String(e))) fail("Could not get the overall read", e); }
    finally { put(person, { busy: null }); }
  };
  const again = () => { busy?.cancel?.(); put(person, { s: null, busy: null }); };

  return (
    <div className="kit">
      <div className="row between" style={{ marginBottom: 10, gap: 10 }}>
        <div><b>{s.company}</b>, {s.role} <span className="small">· {label} · {answered} answered</span></div>
        <div className="row" style={{ gap: 8 }}>
          {!s.ended && <button className="btn" onClick={finish} disabled={!!busy && !answered}><Icon name="check" size="sm" />End practice</button>}
          {s.ended && <button className="btn" onClick={again}><Icon name="refresh" size="sm" />Start another</button>}
        </div>
      </div>
      {s.note && <div className="card small" style={{ background: "var(--info-soft)", boxShadow: "none", marginBottom: 10 }}>{s.note}</div>}

      <div className="kit-chat">
        {s.turns.map((t, i) => (
          <div key={i} style={{ display: "contents" }}>
            <div className="kit-msg them"><span className="who">Interviewer</span>{t.q}</div>
            {t.a && <div className="kit-msg me"><span className="who">You</span>{t.a}</div>}
            {t.feedback && <div className={`kit-feedback ${t.rating ?? ""}`}>
              <div className="row between" style={{ marginBottom: 6 }}><b className="small">Feedback</b>{t.rating && <Rating r={t.rating} />}</div>
              <div className="md"><Markdown text={t.feedback} /></div>
            </div>}
          </div>
        ))}
        {busy && <div className="kit-wait"><Icon name="loader" size="sm" />{busy.label} {Math.max(0, Math.round((now - busy.since) / 1000))} s
          {busy.cancel && <button className="btn ghost" style={{ padding: "2px 10px" }} onClick={() => busy.cancel?.()}>Stop</button>}</div>}
        {s.error && !busy && <div className="card" style={{ background: "var(--bad-soft)", boxShadow: "none" }}>
          <div className="small">{s.error}</div>
          <button className="btn" style={{ marginTop: 8 }} onClick={() => step(person)}>Try again</button>
        </div>}
        {s.turns.length === 0 && !busy && !s.error && !s.ended && <Empty icon="mic" title="Ready when you are"><button className="btn primary" onClick={() => step(person)}>Ask the first question</button></Empty>}
        <div ref={end} />
      </div>

      {waiting && !busy && <div className="kit-answer">
        <textarea ref={box} className="input" placeholder="Type your answer the way you'd say it out loud." value={s.draft}
          onChange={(e) => patchS(person, (x) => ({ ...x, draft: e.target.value }))}
          onKeyDown={(e) => { if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) { e.preventDefault(); send(); } }} />
        <div className="row between" style={{ marginTop: 8 }}>
          <span className="small">{modKey}+Enter sends. Aim for about two minutes spoken: the point first, then the story.</span>
          <button className="btn primary" disabled={!s.draft.trim()} onClick={send}>Send answer<Icon name="send" size="sm" /></button>
        </div>
      </div>}

      {s.ended && <Done s={s} busy={!!busy} onOverall={overall} />}
    </div>
  );
}

function Done({ s, busy, onOverall }: { s: Session; busy: boolean; onOverall: () => void }) {
  const rated = s.turns.filter((t) => t.a);
  const count = (r: string) => rated.filter((t) => t.rating === r).length;
  const gaps = rated.filter((t) => t.rating === "gap");
  return (
    <div className="card" style={{ marginTop: 14 }}>
      <h2 style={{ marginTop: 0 }}>How it went</h2>
      {rated.length === 0 ? <p className="small">You didn't answer any questions, so nothing was saved.</p> : <>
        <p className="small">{rated.length} {rated.length === 1 ? "answer" : "answers"}: {count("strong")} strong, {count("solid")} solid, {count("gap")} to work on.</p>
        {gaps.length > 0 && <><b className="small">Work on these before the interview:</b><ul className="small">{gaps.map((t, i) => <li key={i}>{t.q}</li>)}</ul></>}
        {s.summary ? <div className="md" style={{ marginTop: 10 }}><Markdown text={s.summary} /></div>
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
