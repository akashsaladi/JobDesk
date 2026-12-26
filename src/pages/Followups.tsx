// Follow-ups: who to nudge and when, from career-ops' follow-up cadence.
import { useCallback, useEffect, useRef, useState } from "react";
import { useApp } from "../state";
import { call } from "../engine";
import { onConnected } from "../phone";
import { Icon } from "../icons";
import { asButton, Dialog, Empty, Skeleton, StatusChip } from "../ui/bits";
import { notify, fail } from "../ui/notify";
import { Field, rules, useForm } from "../ui/form";

type Up = {
  num: number; date: string; appliedDate?: string; company: string; role: string; status: string; notes?: string;
  contacts?: string; daysSinceApplication?: number; followupCount: number; urgency: string; nextFollowupDate?: string; daysUntilNext?: number;
};
type Data = { available: boolean; upcoming: Up[]; entries: { num?: number; appNum?: number; date: string; company: string; channel: string; contact?: string }[] };
const CHANNELS = ["Email", "LinkedIn", "Phone", "Other"] as const;

function when(u: Up) {
  if (u.daysUntilNext == null) return u.urgency;
  if (u.daysUntilNext < 0) return `${-u.daysUntilNext} ${-u.daysUntilNext === 1 ? "day" : "days"} late`;
  if (u.daysUntilNext === 0) return "Today";
  if (u.daysUntilNext === 1) return "Tomorrow";
  return `In ${u.daysUntilNext} days`;
}
const tone = (u: Up) => (u.daysUntilNext ?? 99) <= 0 || /overdue|urgent/i.test(u.urgency) ? "var(--bad)" : (u.daysUntilNext ?? 99) <= 2 ? "var(--warn)" : "var(--muted)";

const applied = (days?: number) => (days == null ? "" : days <= 0 ? " · applied today" : ` · applied ${days} ${days === 1 ? "day" : "days"} ago`);
/** Why the dates could not be worked out, without the names of the engine's scripts. */
function plainly(e: unknown) {
  const said = e instanceof Error ? e.message : String(e);
  if (/timed out/i.test(said)) return "Your computer took too long to work out the dates.";
  return /\.mjs\b/.test(said) ? "Job Desk could not work out the dates." : said;
}

export default function Followups() {
  const { person, data: app, go } = useApp();
  const [data, setData] = useState<Data | null>(null);
  const [err, setErr] = useState("");
  const [log, setLog] = useState<Up | null>(null);

  const [slow, setSlow] = useState(false);
  // Only the newest request counts; none does once the screen is gone or shows someone else.
  const asked = useRef(0);
  const load = useCallback(async () => {
    const mine = ++asked.current;
    setErr(""); setSlow(false);
    const t = setTimeout(() => { if (asked.current === mine) setSlow(true); }, 4000);
    try { const d = await call<Data>(person, "followups"); if (asked.current === mine) setData(d); }
    catch (e) { if (asked.current === mine) { setData(null); setErr(plainly(e)); } }
    finally { clearTimeout(t); if (asked.current === mine) setSlow(false); }
  }, [person]);
  useEffect(() => { setData(null); load(); const off = onConnected(load); return () => { asked.current++; off(); }; }, [load]);

  const open = (num: number) => {
    const a = app.applications.find((x) => Number(x.n) === num);
    if (a) go({ name: "job", n: a.n });
  };
  const due = data?.upcoming.filter((u) => (u.daysUntilNext ?? 99) <= 0) ?? [];
  const later = data?.upcoming.filter((u) => (u.daysUntilNext ?? 99) > 0) ?? [];

  return (
    <div className="page on">
      <h1>Follow-ups</h1>
      <p className="lead">A short, polite follow-up can remind a recruiter about your application. Job Desk suggests a day; you decide whether to write.</p>
      <div role="status" className="small">{slow && <p style={{ margin: "0 0 12px" }}>Still working it out...</p>}</div>
      {err ? <div className="card" role="alert"><p style={{ margin: "0 0 12px", overflowWrap: "anywhere" }}>{err}</p><button className="btn" onClick={load}>Try again</button></div> :
        !data ? <Skeleton rows={4} /> :
          !data.available || data.upcoming.length === 0
            ? <Empty icon="send" title="Nothing to follow up yet"><p className="small">When you apply to a job, it shows up here with the right day to follow up.</p></Empty>
            : <>
                {due.length > 0 && <Section title="Due now" rows={due} onLog={setLog} onOpen={open} />}
                {later.length > 0 && <Section title="Coming up" rows={later} onLog={setLog} onOpen={open} />}
              </>}
      {data && data.entries.length > 0 && (
        <>
          <h2 style={{ marginTop: 26 }}>Sent</h2>
          <div className="list">
            {[...data.entries].reverse().slice(0, 30).map((e, i) => (
              <div key={i} className="item act">
                <div className="badge b-brand" style={{ width: 36, height: 36, margin: 0, borderRadius: 10 }}><Icon name={e.channel === "LinkedIn" ? "link" : e.channel === "Phone" ? "chat" : "mail"} size="sm" /></div>
                <div><div className="t">{e.company}</div><div className="s">{e.channel}{e.contact ? ` to ${e.contact}` : ""}</div></div>
                <span className="small">{e.date}</span>
              </div>
            ))}
          </div>
        </>
      )}
      <LogDialog row={log} onClose={() => setLog(null)} onSaved={load} />
    </div>
  );
}

function Section({ title, rows, onLog, onOpen }: { title: string; rows: Up[]; onLog: (u: Up) => void; onOpen: (n: number) => void }) {
  return (
    <>
      <h2>{title} <span className="small">{rows.length}</span></h2>
      <div className="list" style={{ marginBottom: 20 }}>
        {rows.map((u) => (
          <div key={u.num} className="item act">
            <div className="co" style={{ background: "var(--brand)" }}>{u.company.slice(0, 2).toUpperCase()}</div>
            <div style={{ minWidth: 0, cursor: "pointer" }} {...asButton(() => onOpen(u.num))}>
              <div className="t">{u.company}, {u.role}</div>
              <div className="s">
                <StatusChip status={u.status} />{applied(u.daysSinceApplication)} · {u.followupCount ? `${u.followupCount} sent` : "none sent yet"}
                {u.contacts ? ` · ${u.contacts}` : ""}
              </div>
            </div>
            <div className="row" style={{ gap: 10 }}>
              <span className="small" style={{ color: tone(u), fontWeight: 600 }}>{when(u)}</span>
              <button className="btn" onClick={() => onLog(u)}><Icon name="check" size="sm" />I followed up</button>
            </div>
          </div>
        ))}
      </div>
    </>
  );
}

function LogDialog({ row, onClose, onSaved }: { row: Up | null; onClose: () => void; onSaved: () => void }) {
  const { person } = useApp();
  const [channel, setChannel] = useState<(typeof CHANNELS)[number]>("Email");
  const [contact, setContact] = useState("");
  const [notes, setNotes] = useState("");
  const [busy, setBusy] = useState(false);
  useEffect(() => { if (row) { setContact(row.contacts ?? ""); setNotes(""); } }, [row]);
  const form = useForm({ contact, notes }, {
    contact: [rules.max(120), (v) => /^https?:\/\//i.test(v) && "Write the person's name or email here. Put links in the notes."],
    notes: [rules.max(2000)],
  });
  const save = async () => {
    if (!row) return;
    setBusy(true);
    try {
      await call(person, "followups/log", { method: "POST", body: { appNum: row.num, company: row.company, role: row.role, channel, contact, notes } });
      notify({ type: "ok", title: `Noted your follow-up to ${row.company}`, desc: "Job Desk will tell you when the next one is due.", dur: 6000 });
      onClose(); onSaved();
    } catch (e) { fail("Could not save the follow-up", e); }
    finally { setBusy(false); }
  };
  return (
    <Dialog open={!!row} onClose={onClose} label="Record a follow-up">
      {row && <>
        <h2>You followed up with {row.company}</h2>
        <p className="small">Only for your records. Job Desk never sends anything for you.</p>
        <div className="seg" style={{ marginBottom: 12 }}>{CHANNELS.map((c) => <button key={c} className={channel === c ? "on" : ""} onClick={() => setChannel(c)}>{c}</button>)}</div>
        <div className="stack" style={{ gap: 10 }}>
          <Field label="Who did you write to?" error={form.error("contact")} hint="Optional"><input className="input" value={contact} onChange={(e) => setContact(e.target.value)} {...form.bind("contact")} /></Field>
          <Field label="Notes" error={form.error("notes")} hint="Optional"><textarea className="input" rows={3} value={notes} onChange={(e) => setNotes(e.target.value)} {...form.bind("notes")} /></Field>
        </div>
        <div className="row" style={{ justifyContent: "flex-end", gap: 8, marginTop: 14 }}>
          <button className="btn ghost" onClick={onClose}>Cancel</button>
          <button className="btn primary" disabled={busy} onClick={form.submit(save)}>Save</button>
        </div>
      </>}
    </Dialog>
  );
}
