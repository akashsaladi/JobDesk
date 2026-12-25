// One prep guide made easy to study, and the card that says what is ready for an interview.
// Both come from engine/interview-ready.mjs, which reads files and uses no AI.
import { useEffect, useRef, useState, type ReactNode } from "react";
import { openUrl } from "@tauri-apps/plugin-opener";
import { call } from "../../engine";
import { isPhone, modKey } from "../../os";
import { useApp, type Application } from "../../state";
import { Icon } from "../../icons";
import { Skeleton } from "../../ui/bits";
import { Markdown } from "../../ui/Markdown";
import { fail, ok, useNotes } from "../../ui/notify";
import { printBox } from "../../ui/viewers/print";
import { JobSelect, kitNow, prepGo } from "./common";
import "./guide.css";

const many = (n: number, one: string, more = `${one}s`) => `${n} ${n === 1 ? one : more}`;
const dayName = (d: Date, weekday = false) => d.toLocaleDateString(undefined, { ...(weekday ? { weekday: "long" as const } : {}), day: "numeric", month: "long" });
const fromIso = (s: string) => new Date(`${s.slice(0, 10)}T00:00`);

/* ===== What is ready ===== */
type Round = { title: string; start: string };
type Step = "pack" | "guide" | "plan" | "stories" | "practice";
export type Look = {
  n: string;
  guide: { file: string; made: string } | null;
  questions: { total: number; practised: number; left: string[] };
  stories: { total: number; asked: number; fit: number; missing: string[] };
  practice: { sessions: number; answers: number; last: string | null };
  tests: { total: number; waiting: number; cleared: number; failed: number };
  plan: { next: Round | null; past: Round | null; sessions: number; left: number };
  /** Missing when the engine can't say, null when there is none yet. */
  pack?: { questions: number; changed: boolean } | null;
  done: Record<Step, boolean>;
  todo: Step | "after" | null;
};
/** `done` is null when there is nothing to do or not to do about it. */
type Line = { key: string; done: boolean | null; text: string; more?: string; label: string; go: () => void };

function whenIs(start: string) {
  const d = new Date(start), now = new Date();
  const days = Math.round((+new Date(d.getFullYear(), d.getMonth(), d.getDate()) - +new Date(now.getFullYear(), now.getMonth(), now.getDate())) / 86_400_000);
  const near = days <= 0 ? "today" : days === 1 ? "tomorrow" : `in ${days} days`;
  return `${dayName(d, true)} at ${d.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}, ${near}`;
}

type Ways = { onMake: () => void; onGuide: () => void; onPack: () => void };
function linesOf(r: Look, w: Ways): Line[] {
  const job = r.n, { plan, stories, questions, practice, tests } = r;
  const list: Line[] = [];
  const over = !plan.next && !!plan.past && r.todo === "after";
  list.push(plan.next
    ? { key: "plan", done: true, text: `${plan.next.title}: ${whenIs(plan.next.start)}`, more: plan.left ? `${many(plan.left, "prep session")} left in your plan` : undefined, label: "Open the plan", go: () => prepGo({ tab: "plan", job }) }
    : over
      ? { key: "after", done: false, text: `${plan.past!.title} was on ${dayName(new Date(plan.past!.start))}`, more: "Note what they asked while you remember it.", label: "Note how it went", go: () => prepGo({ tab: "after", job }) }
      : { key: "plan", done: false, text: "No interview date noted yet", more: "With a date, Job Desk can spread your prep over the days before it.", label: "Add the date", go: () => prepGo({ tab: "plan", job }) });
  if (r.pack !== undefined) list.push(r.pack
    ? { key: "pack", done: true, text: `Prepared for this job, with ${many(r.pack.questions, "question")}`, more: r.pack.changed ? "Your resume changed since then." : undefined, label: "Show it", go: w.onPack }
    : { key: "pack", done: false, text: "Not prepared for this job yet", more: "What it asks for, next to what your resume shows.", label: "Show me", go: w.onPack });
  list.push(r.guide
    ? { key: "guide", done: true, text: `Guide made on ${dayName(fromIso(r.guide.made))}`, label: "Read it", go: w.onGuide }
    : { key: "guide", done: false, text: "No guide to the company and its interview yet", more: "It takes about 5 minutes and uses your AI plan.", label: "Make the guide", go: w.onMake });
  if (questions.total) list.push(questions.left.length
    ? { key: "questions", done: false, text: `${questions.practised} of ${many(questions.total, "question")} in the guide practised`, label: "Practise the rest", go: () => prepGo({ tab: "practice", job, questions: questions.left }) }
    : { key: "questions", done: true, text: `All ${many(questions.total, "question")} in the guide practised`, label: "More questions", go: () => prepGo({ tab: "questions", job }) });
  else list.push({ key: "questions", done: null, text: "A few questions each day keep it fresh", label: "Questions", go: () => prepGo({ tab: "questions", job }) });
  const none = stories.missing[0];
  list.push({
    key: "stories", done: r.done.stories, label: stories.total ? "My stories" : "Add a story", go: () => prepGo({ tab: "stories", job }),
    text: !stories.total ? "No stories yet" : stories.asked ? `${stories.fit} of ${many(stories.asked, "question")} about your experience have a story that may fit` : `${many(stories.total, "story", "stories")} written`,
    more: !stories.total ? "Five to ten true ones cover most questions about you." : none ? `Nothing yet for "${none}"` : undefined,
  });
  list.push({
    key: "practice", done: r.done.practice, label: "Practise", go: () => prepGo({ tab: "practice", job }),
    text: practice.answers ? `${many(practice.answers, "answer")} practised for this job` : "No answers practised for this job yet",
    more: practice.last ? `Last on ${dayName(fromIso(practice.last))}` : undefined,
  });
  const said = [tests.waiting && `${tests.waiting} waiting for the result`, tests.cleared && `${tests.cleared} cleared`, tests.failed && `${tests.failed} not cleared`].filter(Boolean).join(", ");
  list.push({ key: "tests", done: null, text: tests.total ? `${many(tests.total, "online test")} at this company${said ? `: ${said}` : ""}` : "No online test noted for this company", label: "Online tests", go: () => prepGo({ tab: "tests", job }) });
  return list;
}

/** What is done for one interview and what to do next. */
export function Ready({ look, loading, apps, n, onPick, onStale, ...ways }: { look: Look | null; loading: boolean; apps: Application[]; n: string; onPick: (n: string) => void; onStale: () => void } & Ways) {
  // Something finished (a guide, a pack): count again.
  const latest = useNotes().past.find((p) => p.type === "ok")?.id;
  const seen = useRef(latest);
  useEffect(() => { if (latest !== seen.current) { seen.current = latest; onStale(); } }, [latest]); // eslint-disable-line react-hooks/exhaustive-deps

  const list = look ? linesOf(look, ways) : [];
  const first = look?.todo ? list.find((l) => l.key === look.todo) : undefined;
  return (
    <section className="card guide-ready" aria-label="What is ready">
      <div className="guide-ready-head">
        <h2>Getting ready for</h2>
        <JobSelect apps={apps} value={n} onChange={onPick} />
      </div>
      {loading ? <Skeleton rows={2} /> : !look ? <p className="small">Pick a job to see what is ready for its interview and what to do next.</p> : <>
        {!look.todo && <p className="small">The main things are done. Go over the guide once more, say an answer or two out loud, and rest.</p>}
        <ul className="guide-lines">
          {[...(first ? [first] : []), ...list.filter((l) => l !== first)].map((l) => (
            <li key={l.key} className={l === first ? "now" : ""}>
              {l.done ? <Icon name="check-c" size="sm" className="good" /> : <span className={`guide-dot${l.done === null ? " none" : ""}`} aria-hidden="true" />}
              <div>
                {l === first && <span className="guide-next">Do this next</span>}
                <span className="sr-only">{l.done ? "Done: " : l.done === false && l !== first ? "Not done: " : ""}</span>
                <span className="guide-line-t">{l.text}</span>
                {l.more && <span className="small">{l.more}</span>}
              </div>
              <button className={`btn${l === first ? " primary" : " ghost"}`} onClick={l.go}>{l.label}</button>
            </li>
          ))}
        </ul>
      </>}
    </section>
  );
}

/* ===== A guide ===== */
type Section = { id: number; title: string; kind: string | null; hint: string; body: string };
type From = { kind: "guess" } | { kind: "reported"; name: string; url?: string } | null;
type Question = { q: string; round: string | null; from: From; answer: string };
type Parts = {
  text: string; before: string; sections: Section[]; refs: string;
  top: { label: string | null; text: string; section: number | null }[]; questions: Question[]; ask: Question[];
};
const ROUND: Record<string, string> = { screen: "Recruiter or HR", "hiring-manager": "Hiring manager", technical: "Technical", "system-design": "Design or case study", behavioral: "Behavioural" };
/** The lines above the first section, when they are only facts about the guide (its link, its date). */
const ABOUT = -1;
const onlyFacts = (s: string) => s.split("\n").every((l) => !l.trim() || /^\s*(?:[-*]\s+)?\*\*[^*]+:?\*\*/.test(l) || /^\s*[-*_]{3,}\s*$/.test(l));
// Which sections are open, kept while the app is open.
const folds = new Map<string, Set<number>>();

/** The list of guides on the left, and the open one next to it. `left`: its questions that were not practised yet. */
export function Guide({ file, name, job, left, list }: { file: string; name: string; job?: Application; left?: string[]; list: ReactNode }) {
  const { person } = useApp();
  const key = `${person}\n${file}`;
  const [got, setGot] = useState<{ key: string; text: string; parts: Parts | null } | null>(null);
  const [open, setOpenState] = useState<Set<number>>(new Set());
  const box = useRef<HTMLDivElement>(null);
  const setOpen = (s: Set<number>) => { folds.set(key, s); setOpenState(s); };

  useEffect(() => {
    let on = true;
    (async () => {
      const r = await kitNow<Partial<Parts> | null>(person, { action: "kit-ready", op: "guide", file }).catch(() => null);
      if (r && typeof r.text === "string" && Array.isArray(r.sections)) return { key, text: r.text, parts: r as Parts };
      // It could not be cut up: the guide's words as they are.
      return { key, text: await call<string>(person, "output", { query: { file } }), parts: null };
    })().catch((e) => ({ key, text: `Could not open this guide. ${e instanceof Error ? e.message : String(e)}`, parts: null })).then((g) => {
      if (!on) return;
      // A guide with parts nobody knows starts open, so nothing in it is missed.
      const s = g.parts?.sections ?? [];
      setOpenState(folds.get(key) ?? new Set(s.some((x) => x.kind) ? s.filter((x) => x.body.trim()).slice(0, 1).map((x) => x.id) : s.map((x) => x.id)));
      setGot(g);
    });
    return () => { on = false; };
  }, [key]); // eslint-disable-line react-hooks/exhaustive-deps

  const g = got?.key === key ? got : null;
  const parts = g?.parts ?? null;
  const cut = !!parts && parts.sections.length > 1;
  const about = cut && parts.before.trim() && onlyFacts(parts.before) ? parts.before : "";
  const sections: Section[] = cut ? [...parts.sections, ...(about ? [{ id: ABOUT, title: "About this guide", kind: null, hint: "Its link, its date and where it comes from", body: about }] : [])] : [];
  const all = sections.filter((s) => s.body.trim());
  const allOpen = all.every((s) => open.has(s.id));

  const jump = (id: number) => {
    setOpen(new Set(open).add(id));
    requestAnimationFrame(() => {
      const el = box.current?.querySelector<HTMLElement>(`[data-part="${id}"]`);
      el?.scrollIntoView({ block: "start" });
      el?.querySelector<HTMLElement>("summary")?.focus({ preventScroll: true });
    });
  };
  const fold = (id: number, now: boolean) => {
    if (open.has(id) === now) return;
    const s = new Set(open);
    if (now) s.add(id); else s.delete(id);
    setOpen(s);
  };
  const copy = () => navigator.clipboard.writeText(g?.text ?? "").then(() => { ok("Guide copied", "Paste it into a note or a message."); }, () => { fail("Couldn't copy", `Select the text and press ${modKey}+C.`); });
  const print = async () => {
    const page = document.createElement("div");
    page.className = "guide-print";
    const h = document.createElement("h1");
    h.textContent = name;
    page.append(h);
    box.current?.querySelectorAll("[data-print]").forEach((e) => page.append(e.cloneNode(true)));
    page.querySelectorAll("details").forEach((d) => { d.open = true; });
    await printBox(page);
  };

  return (
    <div className="prep-guides guide-grid">
      <aside className="guide-side">
        {list}
        {cut && <nav className="guide-nav" aria-label="Parts of this guide">
          <b className="small">In this guide</b>
          {parts.questions.length > 0 && <button className="file" onClick={() => box.current?.querySelector(".guide-qs")?.scrollIntoView({ block: "start" })}>Questions to practise</button>}
          {sections.map((s) => <button key={s.id} className="file" onClick={() => jump(s.id)}>{s.title}</button>)}
        </nav>}
      </aside>
      <div className="guide" ref={box}>
        {!g ? <div className="card"><Skeleton rows={6} /></div> : <>
          <div className="card guide-top">
            <div className="guide-head">
              <h2>{name}</h2>
              <div className="row">
                <button className="btn ghost" onClick={copy}><Icon name="copy" size="sm" />Copy</button>
                {!isPhone && <button className="btn ghost" onClick={() => { print().catch((e) => fail("Could not print", e)); }}><Icon name="print" size="sm" />Print</button>}
              </div>
            </div>
            {!!parts?.top.length && <div data-print>
              <h3>The most important things</h3>
              <ul className="guide-points">
                {parts.top.map((t, i) => <li key={i}>{t.label && <>{t.section != null && cut ? <button className="link-btn" title="Go to this part" onClick={() => jump(t.section!)}>{t.label}</button> : <b>{t.label}</b>}: </>}{t.text}</li>)}
              </ul>
              <p className="small">In the guide's own words. The rest is below.</p>
            </div>}
            {cut && parts.before.trim() && !about && <div data-print><Markdown text={withRefs(parts.before, parts.refs)} /></div>}
          </div>

          {!!parts?.questions.length && <Questions key={key} list={parts.questions} ask={parts.ask} job={job} left={left} />}

          {cut ? <div className="guide-parts" data-print>
            <div className="guide-fold"><button className="btn ghost" onClick={() => setOpen(new Set(allOpen ? [] : all.map((s) => s.id)))}>{allOpen ? "Close all parts" : "Open all parts"}</button></div>
            {sections.map((s) => s.body.trim()
              ? <details key={s.id} data-part={s.id} className="card guide-part" open={open.has(s.id)} onToggle={(e) => fold(s.id, e.currentTarget.open)}>
                  <summary><Icon name="right" size="sm" /><h2>{s.title}</h2>{s.hint && <span className="small">{s.hint}</span>}</summary>
                  <Markdown text={withRefs(s.body, parts.refs)} />
                </details>
              : <h2 key={s.id} data-part={s.id} className="guide-group">{s.title}</h2>)}
          </div> : <div className="card" style={{ minWidth: 0 }} data-print><Markdown text={g.text || "This guide is empty."} /></div>}
        </>}
      </div>
    </div>
  );
}
/** Links written as [text][1] have their address elsewhere in the guide. */
const withRefs = (s: string, refs: string) => (refs ? `${s}\n\n${refs}` : s);

const FIRST = 6;
function Questions({ list, ask, job, left }: { list: Question[]; ask: Question[]; job?: Application; left?: string[] }) {
  const [round, setRound] = useState("");
  const [more, setMore] = useState(false);
  const rounds = [...new Set(list.map((q) => q.round).filter((r): r is string => !!r))];
  const some = round ? list.filter((q) => q.round === round) : list;
  const shown = more ? some : some.slice(0, FIRST);
  const practise = (qs: Question[]) => {
    const kinds = new Set(qs.map((q) => q.round));
    prepGo({ tab: "practice", job: job?.n, questions: qs.map((q) => q.q), round: kinds.size === 1 ? qs[0].round ?? undefined : undefined });
  };
  return (
    <section className="card guide-qs" aria-label="Likely questions">
      <div className="guide-head">
        <h2>Questions to practise</h2>
        <button className="btn primary" onClick={() => practise(some)}><Icon name="mic" size="sm" />Practise these questions</button>
      </div>
      <p className="small">{many(some.length, "question")} from the guide. Say your answer out loud first, then open what the guide says. The practice interview gives feedback on each answer and uses your AI plan.</p>
      {rounds.length > 1 && <div className="seg guide-rounds" role="group" aria-label="Kind of interview">
        {["", ...rounds].map((r) => <button key={r} className={round === r ? "on" : ""} aria-pressed={round === r} onClick={() => { setRound(r); setMore(false); }}>{r ? ROUND[r] ?? r : "All"}</button>)}
      </div>}
      <ul className="guide-q-list">
        {shown.map((q) => (
          <li key={q.q}>
            <div>
              <div className="guide-q">{q.q}</div>
              <div className="small guide-q-from">
                {left && !left.includes(q.q) && <span className="good"><Icon name="check" size="sm" />Practised</span>}
                {q.round && <span>{ROUND[q.round] ?? q.round}</span>}
                <Source from={q.from} />
              </div>
              {q.answer && <details className="guide-a"><summary>What the guide says</summary><Markdown text={q.answer} /></details>}
            </div>
            <button className="btn" aria-label={`Practise this: ${q.q}`} onClick={() => practise([q])}>Practise this</button>
          </li>
        ))}
      </ul>
      {some.length > FIRST && <button className="btn ghost" onClick={() => setMore(!more)}>{more ? "Show fewer" : `Show all ${some.length} questions`}</button>}
      {ask.length > 0 && <details className="guide-a guide-ask"><summary>{many(ask.length, "question")} you can ask them</summary><ul>{ask.map((q) => <li key={q.q}>{q.q}</li>)}</ul></details>}
    </section>
  );
}

/** Where the guide says a question comes from. Nothing when it doesn't say. */
function Source({ from }: { from: From }) {
  if (!from) return null;
  if (from.kind === "guess") return <span>Worked out from the job posting</span>;
  const url = from.url;
  return <span>Source: {url ? <button className="link-btn" onClick={() => { openUrl(url); }}>{from.name}</button> : from.name}</span>;
}
