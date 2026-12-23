// Plan and calendar: a job's interview rounds and prep sessions, saved per job,
// and sent to Outlook, the Windows calendar or Google Calendar as an .ics file.
import { useEffect, useRef, useState } from "react";
import { openPath, revealItemInDir } from "@tauri-apps/plugin-opener";
import { useApp } from "../../state";
import { cliId, task } from "../../runs";
import { Icon } from "../../icons";
import { Empty, Skeleton } from "../../ui/bits";
import { fail, notify } from "../../ui/notify";
import { JobSelect, kit, kitNow, reportPath } from "./common";
import "./kit.css";

type Item = { title: string; start: string; minutes: number; notes?: string };
type PlanData = { rounds: Item[]; sessions: Item[] };
type Made = { file: string; events: number; warnings: string[] };

// The blocks of career-ops' interview/plan template, with their share of the time.
const BLOCKS: [string, number, string][] = [
  ["Lock your story and why this company", 0.15, "Your background in one minute, and a real reason you want this job."],
  ["Main topic to brush up", 0.25, "The skill the job asks for most that you feel least sure about."],
  ["Second topic", 0.2, "The next skill from the job posting you need to refresh."],
  ["Practise your stories", 0.15, "Say your best stories out loud, about two minutes each."],
  ["Read up on the company", 0.1, "Their product, recent news, and three questions to ask them."],
  ["Practice run", 0.1, "A practice interview in Job Desk, or with a friend."],
];
const pad = (n: number) => String(n).padStart(2, "0");
const wall = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
const at = (s: string) => new Date(s); // a "YYYY-MM-DDTHH:MM" string is read as local time
const q15 = (m: number) => Math.max(15, Math.round(m / 15) * 15);

/**
 * Spread the template blocks before the first round: up to a week of evenings
 * (from 18:00, about 1.5 hours each, shared when there are fewer evenings than
 * blocks), or, when the round is today or tomorrow,
 * the hours left before it, stopping an hour early to rest.
 */
export function fillSessions(rounds: Item[], now = new Date()): Item[] {
  const first = rounds.map((r) => at(r.start)).filter((d) => !isNaN(+d) && d > now).sort((a, b) => +a - +b)[0];
  if (!first) return [];
  const days: Date[] = [];
  for (let d = new Date(first); days.length < 7;) {
    d = new Date(d.getFullYear(), d.getMonth(), d.getDate() - 1, 18, 0);
    if (d <= now) break;
    days.unshift(d);
  }
  const out: Item[] = [];
  if (days.length) {
    const total = Math.min(days.length * 90, 420);
    // Enough evenings: one block each, the last on the night before the interview.
    if (days.length >= BLOCKS.length) {
      const off = days.length - BLOCKS.length;
      return BLOCKS.map(([title, share, notes], i) => ({ title, notes, minutes: Math.min(90, q15(total * share)), start: wall(days[off + i]) }));
    }
    let day = 0, used = 0;
    for (const [title, share, notes] of BLOCKS) {
      const minutes = Math.min(90, q15(total * share));
      if (used && used + minutes > 120) { day++; used = 0; }
      if (day >= days.length) break;
      out.push({ title, minutes, notes, start: wall(new Date(+days[day] + used * 60000)) });
      used += minutes;
    }
    return out;
  }
  // Today or tomorrow: squeeze into what's left.
  const start = new Date(Math.ceil((+now + 15 * 60000) / 1800000) * 1800000);
  const span = Math.min(180, (+first - 60 * 60000 - +start) / 60000);
  if (span < 30) return [];
  let t = +start;
  for (const [title, share, notes] of BLOCKS) {
    const minutes = q15(span * share);
    if (t + minutes * 60000 > +first - 60 * 60000) break;
    out.push({ title, minutes, notes, start: wall(new Date(t)) });
    t += minutes * 60000;
  }
  return out;
}

export default function Plan() {
  const { person, data } = useApp();
  const [n, setN] = useState("");
  const [plan, setPlan] = useState<PlanData | null>(null);
  const [guide, setGuide] = useState<string | null>(null);
  const [dirty, setDirty] = useState(false);
  const [busy, setBusy] = useState(false);
  const [made, setMade] = useState<Made | null>(null);
  const job = data.applications.find((a) => a.n === n);
  const who = job ? { company: job.company, role: job.role } : null;
  const shown = useRef(n);
  shown.current = n;

  useEffect(() => {
    setPlan(null); setMade(null); setDirty(false);
    if (!job) return;
    kitNow<{ plan: PlanData | null; guide: string | null }>(person, { action: "kit-plan", company: job.company, role: job.role })
      .then((r) => { setPlan(r.plan ?? { rounds: [{ title: "Interview", start: "", minutes: 60 }], sessions: [] }); setGuide(r.guide); })
      .catch((e) => { setPlan({ rounds: [], sessions: [] }); fail("Could not open the plan", e); });
  }, [n, person]); // eslint-disable-line react-hooks/exhaustive-deps

  const change = (p: PlanData) => { setPlan(p); setDirty(true); setMade(null); };
  const save = async (p = plan, quiet = false) => {
    if (!p || !who) return null;
    try {
      const r = await kitNow<{ plan: PlanData }>(person, { action: "kit-plan-save", ...who, plan: p });
      setPlan(r.plan); setDirty(false);
      if (!quiet) notify({ type: "ok", title: "Plan saved", dur: 3000 });
      return r.plan;
    } catch (e) { fail("Could not save the plan", e); return null; }
  };
  const fill = () => {
    if (!plan) return;
    const s = fillSessions(plan.rounds);
    if (!s.length) { fail("No time to fill", "Add an interview round with a date and time in the future first. If it's less than about two hours away, rest instead."); return; }
    change({ ...plan, sessions: s });
  };
  const withAi = () => {
    if (!plan || !job) return;
    const rounds = plan.rounds.filter((r) => r.start);
    if (!rounds.length) { fail("Add the interview's date first", "The plan is worked out backwards from the first round."); return; }
    task({
      title: `Planning your prep for ${job.company}`, typical: 300, failTitle: `Could not plan your prep for ${job.company}`,
      work: async (step, onCancel) => {
        const h = await kit<{ sessions: Item[]; guide: string }>(person, { action: "kit-plan-ai", ...who, report: reportPath(job), rounds, cli: cliId() }, (e) => { if (e.type === "status") step(e.label); });
        onCancel(h.cancel);
        return h.done;
      },
      done: (r) => {
        const p = { rounds: plan.rounds, sessions: r.sessions };
        // Saved to the job it was made for, even if another job is on screen now.
        if (shown.current === job.n) { setPlan(p); setGuide(r.guide); setMade(null); save(p, true); }
        else kitNow(person, { action: "kit-plan-save", company: job.company, role: job.role, plan: p }).catch(() => {});
        return { title: `Your prep plan for ${job.company} is ready`, desc: "The sessions are filled in, and the full plan is in the job's prep guide." };
      },
    });
  };
  const toCalendar = async () => {
    if (!plan || !who) return;
    setBusy(true);
    try {
      const p = await save(plan, true);
      if (!p) return;
      const r = await kitNow<Made>(person, { action: "kit-plan-ics", ...who, plan: p, tz: Intl.DateTimeFormat().resolvedOptions().timeZone });
      setMade(r);
      openPath(r.file).catch(() => {});
    } catch (e) { fail("Could not make the calendar file", e); }
    finally { setBusy(false); }
  };

  return (
    <div className="kit">
      <p className="small" style={{ marginTop: 0, maxWidth: 680 }}>Put in your interview rounds, plan short prep sessions before them, and add it all to your calendar so you get reminders.</p>
      <JobSelect apps={data.applications} value={n} onChange={setN} placeholder="Which job is the interview for?" style={{ maxWidth: 380, marginBottom: 16 }} />
      {!job ? <Empty icon="calendar" title="Pick a job to plan for"><p className="small">Got an interview date? Pick the job above.</p></Empty>
        : !plan ? <Skeleton rows={3} />
        : <>
            <Items title="Interview rounds" hint="Each round they told you about: an online test, a technical round, an HR round." items={plan.rounds} kind="round"
              onChange={(rounds) => change({ ...plan, rounds })} />
            <Items title="Prep sessions" hint="Short, focused blocks, one topic each. Stop studying an hour before the interview." items={plan.sessions} kind="session"
              onChange={(sessions) => change({ ...plan, sessions })}
              extra={<>
                <button className="btn" onClick={fill}><Icon name="zap" size="sm" />Fill in sessions for me</button>
                <button className="btn" onClick={withAi}><Icon name="bulb" size="sm" />Plan with AI</button>
              </>} />
            <div className="row" style={{ gap: 8, marginTop: 16, flexWrap: "wrap" }}>
              <button className="btn primary" disabled={busy} onClick={toCalendar}><Icon name="calendar" size="sm" />Add to calendar</button>
              <button className="btn" disabled={!dirty} onClick={() => save()}>{dirty ? "Save plan" : "Saved"}</button>
              {guide && <span className="small">Plan with AI also writes the full plan into the job's prep guide.</span>}
            </div>
            {made && <div className="card" style={{ marginTop: 14 }}>
              <div className="row" style={{ gap: 10 }}><Icon name="check-c" style={{ color: "var(--ok)" }} /><b>{made.events} {made.events === 1 ? "event" : "events"} ready for your calendar</b></div>
              <p className="small">Your calendar app should open it now; say yes to add the events. Adding it again later updates the same events instead of making copies.</p>
              <p className="small">For Google Calendar: open calendar.google.com, then Settings → Import &amp; export → Import, and pick this file.</p>
              {made.warnings.length > 0 && <ul className="small" style={{ color: "var(--warn)" }}>{made.warnings.map((w) => <li key={w}>{w}</li>)}</ul>}
              <div className="row" style={{ gap: 8 }}>
                <button className="btn" onClick={() => openPath(made.file).catch((e) => fail("Could not open the file", e))}>Open again</button>
                <button className="btn ghost pc-only" onClick={() => revealItemInDir(made.file).catch((e) => fail("Could not show the file", e))}><Icon name="folder" size="sm" />Show the file</button>
              </div>
            </div>}
          </>}
    </div>
  );
}

function Items({ title, hint, items, kind, onChange, extra }: { title: string; hint: string; items: Item[]; kind: "round" | "session"; onChange: (x: Item[]) => void; extra?: React.ReactNode }) {
  const set = (i: number, p: Partial<Item>) => onChange(items.map((x, k) => (k === i ? { ...x, ...p } : x)));
  const add = () => {
    const lastStart = items.at(-1)?.start;
    const next = lastStart ? wall(new Date(+at(lastStart) + 24 * 3600000)) : "";
    onChange([...items, { title: kind === "round" ? "Interview" : "", start: next, minutes: kind === "round" ? 60 : 45 }]);
  };
  return (
    <div className="card" style={{ marginBottom: 12 }}>
      <div className="row between" style={{ gap: 8, flexWrap: "wrap" }}>
        <div><h3 style={{ margin: 0 }}>{title}</h3><div className="small">{hint}</div></div>
        <div className="row" style={{ gap: 8, flexWrap: "wrap" }}>{extra}</div>
      </div>
      {items.length > 0 && <div className="kit-plan-head small"><span>What</span><span>When</span><span>Minutes</span><span>Notes</span><span /></div>}
      {items.map((x, i) => (
        <div key={i} className="kit-plan-row">
          <input className="input" aria-label="What" placeholder={kind === "round" ? "Technical round" : "Arrays and strings"} value={x.title} onChange={(e) => set(i, { title: e.target.value })} />
          <input className="input" aria-label="When" type="datetime-local" value={x.start} onChange={(e) => set(i, { start: e.target.value })} />
          <input className="input" aria-label="Minutes" type="number" min={5} max={1440} step={5} value={x.minutes} onChange={(e) => set(i, { minutes: Number(e.target.value) })} />
          <input className="input" aria-label="Notes" placeholder="Optional" value={x.notes ?? ""} onChange={(e) => set(i, { notes: e.target.value })} />
          <button className="icon-btn" title="Remove" aria-label={`Remove ${x.title || "row"}`} onClick={() => onChange(items.filter((_, k) => k !== i))}><Icon name="x" size="sm" /></button>
        </div>
      ))}
      <button className="btn ghost" style={{ marginTop: 8 }} onClick={add}><Icon name="plus" size="sm" />{kind === "round" ? "Add a round" : "Add a session"}</button>
    </div>
  );
}
