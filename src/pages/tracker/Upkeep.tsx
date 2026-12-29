// Keeping My jobs true: deadlines, adding a job by hand, finding postings that
// closed, and closing applications that never got a reply.
import { useEffect, useState } from "react";
import { Icon } from "../../icons";
import { useApp } from "../../state";
import { call } from "../../engine";
import { Dialog, statusLabel } from "../../ui/bits";
import { notify, fail } from "../../ui/notify";
import { Field, FormNote, rules, useForm } from "../../ui/form";
import { tracker, trackerNow, useUpkeep, forgetUpkeep, whenCloses, STALE_DAYS, type Deadline, type Stale, type SweepRow, type SweepEvent } from "../../tracker";
import "./tracker.css";

/** My jobs: the upkeep buttons and the deadlines card. */
export function JobsUpkeep() {
  const { person, data, fresh, go } = useApp();
  const u = useUpkeep(person, data.applications, fresh);
  const [dlg, setDlg] = useState<"" | "add" | "sweep" | "stale">("");
  const stale = u.stale?.candidates.length ?? 0;
  return (
    <>
      <div className="row tk-actions">
        <button className="btn" onClick={() => setDlg("add")}><Icon name="plus" size="sm" />Add a job</button>
        <button className="btn" onClick={() => setDlg("sweep")}><Icon name="scan" size="sm" />Check for closed postings</button>
        <button className="btn" onClick={() => setDlg("stale")}><Icon name="history" size="sm" />Close old applications{stale ? ` (${stale})` : ""}</button>
      </div>
      <Deadlines closing={u.closing} onOpen={(n) => go({ name: "job", n })} />
      <AddJobDialog open={dlg === "add"} onClose={() => setDlg("")} />
      <SweepDialog open={dlg === "sweep"} onClose={() => setDlg("")} />
      <StaleDialog open={dlg === "stale"} onClose={() => setDlg("")} />
    </>
  );
}

/** Jobs you haven't applied to whose deadline is near or just passed. */
export function Deadlines({ closing, onOpen, max = 8, more }: { closing: { closingSoon: Deadline[]; overdue: Deadline[] } | null; onOpen: (n: string) => void; max?: number; more?: () => void }) {
  const { person, refresh } = useApp();
  const rows = [...(closing?.closingSoon ?? []), ...(closing?.overdue ?? []).filter((d) => (d.daysOverdue ?? 0) <= 14)];
  if (!rows.length) return null;
  const markClosed = async (d: Deadline) => {
    try {
      await call(person, "status", { method: "POST", body: { n: String(d.num), status: "Discarded", expectStatus: "Evaluated" } });
      forgetUpkeep(person); await refresh();
      notify({ type: "ok", title: `${d.company}: Closed`, desc: "Saved to your tracker.", actions: [{ label: "Undo", run: async () => {
        await call(person, "status", { method: "POST", body: { n: String(d.num), status: "Evaluated", expectStatus: "Discarded", undo: true } }).catch((e) => fail("Could not undo", e));
        forgetUpkeep(person); refresh();
      } }] });
    } catch (e) { fail("Could not save the change", e); }
  };
  return (
    <div className="card tk-deadlines fade-in">
      <div className="row between"><div><div className="eyebrow">Deadlines</div><h2 style={{ margin: 0 }}>Closing soon</h2></div>
        {more && rows.length > max && <button className="link-btn" onClick={more}>See all {rows.length}</button>}</div>
      <div className="small" style={{ margin: "2px 0 8px" }}>Jobs you haven't applied to yet, with a closing date in their notes or posting.</div>
      <div className="list">
        {rows.slice(0, max).map((d) => {
          const past = d.daysOverdue != null;
          const tone = past ? "c-neutral" : (d.daysLeft ?? 9) <= 2 ? "c-bad" : "c-interview";
          return (
            <div key={d.num} className="item act" onClick={() => onOpen(String(d.num))} role="button" tabIndex={0} onKeyDown={(e) => e.key === "Enter" && onOpen(String(d.num))}>
              <div className="co tk-cal"><Icon name="clock" size="sm" /></div>
              <div style={{ minWidth: 0 }}><div className="t">{d.role}</div><div className="s">{d.company} · {past ? "deadline was" : "closes"} {d.closes}</div></div>
              <div className="row" style={{ gap: 6 }}>
                <span className={`chip ${tone}`}>{whenCloses(d)}</span>
                {past && <button className="btn ghost" title="The posting has closed: move it to Closed" onClick={(e) => { e.stopPropagation(); markClosed(d); }}>Mark closed</button>}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

const ADD_STATES = ["Applied", "Evaluated", "Responded", "Assessment", "Interview", "Offer", "Rejected", "Discarded"];
const todayIso = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`; };

/** Add a job you found or applied to somewhere else, without checking it. */
export function AddJobDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { person, refresh, go } = useApp();
  const blank = { company: "", role: "", url: "", status: "Applied", date: todayIso(), location: "", notes: "" };
  const [v, setV] = useState(blank);
  const [busy, setBusy] = useState(false);
  useEffect(() => { if (open) { setV({ ...blank, date: todayIso() }); form.reset(); } }, [open]); // eslint-disable-line react-hooks/exhaustive-deps
  const no = (v: string) => /[|\t]/.test(v) && "Leave out the | sign.";
  const form = useForm(v, {
    company: [rules.required("the company name"), no, rules.max(100)],
    role: [rules.required("the job title"), no, rules.max(140)],
    url: [rules.url("job link")],
    location: [no, rules.max(80)],
    notes: [no, rules.max(300)],
  });
  const set = (k: keyof typeof blank) => (e: { target: { value: string } }) => setV((x) => ({ ...x, [k]: e.target.value }));
  const save = async () => {
    setBusy(true);
    try {
      const r = await trackerNow<{ n: string }>(person, "add", v);
      await refresh();
      onClose();
      notify({ type: "ok", title: `Added ${v.company} to My jobs`, desc: `${v.role}, ${statusLabel(v.status).toLowerCase()}.`, dur: 8000, actions: [{ label: "Open", primary: true, run: () => go({ name: "job", n: r.n }) }] });
    } catch (e) { fail("Could not add the job", e); }
    finally { setBusy(false); }
  };
  return (
    <Dialog open={open} onClose={onClose} label="Add a job" wide>
      <h2>Add a job by hand</h2>
      <p className="small">For a job you applied to somewhere else, like a campus portal or a referral. It goes into My jobs without a fit check, so it uses no AI.</p>
      <div className="tk-form">
        <div className="row" style={{ gap: 12, alignItems: "flex-start" }}>
          <Field label="Company" required error={form.error("company")}><input className="input" value={v.company} onChange={set("company")} placeholder="For example Infosys" {...form.bind("company")} /></Field>
          <Field label="Job title" required error={form.error("role")}><input className="input" value={v.role} onChange={set("role")} placeholder="For example Software Engineer Intern" {...form.bind("role")} /></Field>
        </div>
        <Field label="Link to the posting" error={form.error("url")} hint="Optional"><input className="input" value={v.url} onChange={set("url")} placeholder="https://" {...form.bind("url")} /></Field>
        <div className="row" style={{ gap: 12, alignItems: "flex-start" }}>
          <Field label="Where it stands">
            <select className="input" value={v.status} onChange={set("status")}>{ADD_STATES.map((s) => <option key={s} value={s}>{statusLabel(s)}</option>)}</select>
          </Field>
          <Field label="Date"><input className="input" type="date" value={v.date} max={todayIso()} onChange={set("date")} /></Field>
          <Field label="Place" error={form.error("location")} hint="Optional"><input className="input" value={v.location} onChange={set("location")} placeholder="City, or Remote" {...form.bind("location")} /></Field>
        </div>
        <Field label="Notes" error={form.error("notes")} hint="Optional. For a job you haven't applied to yet, a closing date written as “closes 2027-01-15” shows up under Closing soon.">
          <input className="input" value={v.notes} onChange={set("notes")} placeholder="For example referred by a senior; closes 2027-01-15" {...form.bind("notes")} />
        </Field>
      </div>
      <div className="actions"><FormNote form={form} /><button className="btn ghost" onClick={onClose}>Cancel</button><button className="btn primary" disabled={busy} onClick={form.submit(save)}>{busy ? "Adding…" : "Add to My jobs"}</button></div>
    </Dialog>
  );
}

type Sweep = { state: "idle" | "running" | "done"; done: number; total: number; rows: SweepRow[]; error?: string; cancel?: () => void };

/** Visit each saved posting and list the ones that closed. */
export function SweepDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { person, data, refresh } = useApp();
  const [s, setS] = useState<Sweep>({ state: "idle", done: 0, total: 0, rows: [] });
  const [pick, setPick] = useState<Set<string>>(new Set());
  const [busy, setBusy] = useState(false);
  const byN = new Map(data.applications.map((a) => [a.n, a]));
  const count = data.applications.filter((a) => a.status === "Evaluated" || a.status === "Applied").length;
  useEffect(() => { if (open && s.state === "done") setS({ state: "idle", done: 0, total: 0, rows: [] }); }, [open]); // eslint-disable-line react-hooks/exhaustive-deps

  const start = async () => {
    setS({ state: "running", done: 0, total: count, rows: [] });
    try {
      const h = await tracker<{ rows: SweepRow[] }>(person, "sweep", {}, (e) => {
        const ev = e as unknown as SweepEvent;
        if (ev.type === "sweep") setS((x) => ({ ...x, done: ev.done, total: ev.total || x.total }));
      });
      setS((x) => ({ ...x, cancel: h.cancel }));
      const r = await h.done;
      const closedReady = r.rows.filter((x) => x.result === "expired" && x.n && byN.get(x.n)?.status === "Evaluated").map((x) => x.n!);
      setPick(new Set(closedReady));
      setS((x) => ({ ...x, state: "done", rows: r.rows, cancel: undefined }));
    } catch (e) {
      setS((x) => ({ ...x, state: "done", cancel: undefined, error: e instanceof Error ? e.message : String(e) }));
    }
  };
  const close = () => { s.cancel?.(); onClose(); };
  const closed = s.rows.filter((x) => x.result === "expired");
  const unsure = s.rows.filter((x) => x.result === "uncertain");
  const ready = closed.filter((x) => x.n && byN.get(x.n)?.status === "Evaluated");
  const applied = closed.filter((x) => !ready.includes(x) && !["Discarded", "Rejected", "SKIP"].includes(byN.get(x.n ?? "")?.status ?? ""));

  const move = async () => {
    setBusy(true);
    try {
      const r = await trackerNow<{ done: string[]; failed: { n: string; error: string }[] }>(person, "discard", { rows: [...pick] });
      forgetUpkeep(person); await refresh();
      onClose();
      if (r.done.length) notify({ type: "ok", title: `Moved ${r.done.length} ${r.done.length === 1 ? "job" : "jobs"} to Closed`, desc: "Each one got the note “posting closed”.", dur: 7000 });
      if (r.failed.length) fail(`Could not move ${r.failed.length} ${r.failed.length === 1 ? "job" : "jobs"}`, r.failed[0].error);
    } catch (e) { fail("Could not move the jobs", e); }
    finally { setBusy(false); }
  };
  const Row = ({ x, check }: { x: SweepRow; check?: boolean }) => {
    const a = x.n ? byN.get(x.n) : undefined;
    return (
      <label className="tk-row">
        {check && <input type="checkbox" checked={pick.has(x.n!)} onChange={(e) => setPick((p) => { const n = new Set(p); if (e.target.checked) n.add(x.n!); else n.delete(x.n!); return n; })} />}
        <div style={{ minWidth: 0 }}><b>{a ? `${a.company}, ${a.role}` : x.url}</b>{x.reason && <div className="small">{plainReason(x.reason)}</div>}</div>
      </label>
    );
  };

  return (
    <Dialog open={open} onClose={close} label="Check for closed postings" wide>
      <h2>Check for closed postings</h2>
      {s.state === "idle" && <>
        <p className="small">Job Desk opens the posting of each job you haven't applied to yet or have applied to, and tells you which ones have closed. It is free and uses no AI. It takes a few seconds per job, longer for some sites.</p>
        <div className="actions"><button className="btn ghost" onClick={onClose}>Cancel</button><button className="btn primary" disabled={!count} onClick={start}>{count ? `Check ${count} ${count === 1 ? "posting" : "postings"}` : "No postings to check"}</button></div>
      </>}
      {s.state === "running" && <>
        <p className="small">Checked {s.done} of {s.total || "?"}. You can close this window; the check keeps going until you press Stop.</p>
        <div className="bar"><b style={{ width: `${s.total ? Math.max(4, Math.round((100 * s.done) / s.total)) : 6}%`, transition: "width .4s" }} /></div>
        <div className="actions"><button className="btn" onClick={() => s.cancel?.()}><Icon name="x" size="sm" />Stop</button><button className="btn ghost" onClick={onClose}>Hide</button></div>
      </>}
      {s.state === "done" && <>
        {s.error ? <p className="small" style={{ color: "var(--bad)" }}>{s.error === "Stopped." ? "The check was stopped." : `The check failed: ${s.error.split("\n")[0]}`}</p>
          : <p className="small">{s.rows.length - closed.length - unsure.length} still open · {closed.length} closed · {unsure.length} could not be checked</p>}
        {ready.length > 0 && <div className="tk-group"><b>Closed, and you haven't applied</b><div className="small">Tick the ones to move to Closed.</div>{ready.map((x) => <Row key={x.url} x={x} check />)}</div>}
        {applied.length > 0 && <div className="tk-group"><b>Closed, but you applied</b><div className="small">A closed posting doesn't mean a no, so these stay as they are.</div>{applied.map((x) => <Row key={x.url} x={x} />)}</div>}
        {unsure.length > 0 && <details className="tk-group"><summary>Could not check {unsure.length}</summary>{unsure.map((x) => <Row key={x.url} x={x} />)}</details>}
        <div className="actions">
          <button className="btn ghost" onClick={onClose}>Close</button>
          {ready.length > 0 && <button className="btn primary" disabled={!pick.size || busy} onClick={move}>{busy ? "Moving…" : `Move ${pick.size} to Closed`}</button>}
        </div>
      </>}
    </Dialog>
  );
}

function plainReason(r: string) {
  if (/blocked host/i.test(r)) return "This link points to this computer, so it can't be checked.";
  if (/browser unavailable/i.test(r)) return "No browser was available to open it.";
  if (/challenge|captcha|bot/i.test(r)) return "The site asked to prove it's a person, so it couldn't be read.";
  return r.replace(/^[a-z_]+:\s*/i, "").slice(0, 140);
}

const SKIP_WHY: Record<string, string> = {
  "active-interview": "an interview is going on with this company",
  "open-follow-up": "a follow-up is planned",
  "status-log": "it changed since you applied",
  "previously-auto-closed": "it was closed this way before and reopened",
  "duplicate-num": "its row number is used twice",
};

/** Applications with no reply for a long time: look at them, then close them in one go. */
export function StaleDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { person, refresh } = useApp();
  const [days, setDays] = useState(STALE_DAYS);
  const [r, setR] = useState<Stale | null>(null);
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (!open) return;
    let live = true;
    setR(null); setErr("");
    trackerNow<Stale>(person, "stale", { days }).then((x) => live && setR(x)).catch((e) => live && setErr(e instanceof Error ? e.message : String(e)));
    return () => { live = false; };
  }, [open, days, person]);
  const n = r?.candidates.length ?? 0;
  const confirm = async () => {
    setBusy(true);
    try {
      const done = await trackerNow<Stale>(person, "stale", { days, confirm: true });
      const nums = done.candidates.map((c) => String(c.num));
      forgetUpkeep(person); await refresh();
      onClose();
      notify({ type: "ok", title: `Closed ${done.metadata.closed} old ${done.metadata.closed === 1 ? "application" : "applications"}`, desc: "Each one got the note “no response”.", dur: 9000,
        actions: [{ label: "Undo", run: async () => {
          let left = 0, why: unknown;
          for (const num of nums) await call(person, "status", { method: "POST", body: { n: num, undo: true } }).catch((e) => { left++; why = e; });
          forgetUpkeep(person); refresh();
          if (left) fail(left === nums.length ? "Could not undo" : `${left} of ${nums.length} could not be undone`, why);
        } }] });
    } catch (e) { fail("Could not close them", e); }
    finally { setBusy(false); }
  };
  return (
    <Dialog open={open} onClose={onClose} label="Close old applications" wide>
      <h2>Close old applications</h2>
      <p className="small">Applications with no reply for a long time are usually a no. Closing them keeps your list honest and your follow-ups focused. They move to Closed with the note “no response”. Ones with an interview or a planned follow-up are left alone.</p>
      <div className="row" style={{ gap: 8, margin: "4px 0 12px" }}>
        <span className="small">No reply for more than</span>
        <div className="seg">{[30, 45, 60, 90].map((d) => <button key={d} className={days === d ? "on" : ""} onClick={() => setDays(d)}>{d} days</button>)}</div>
      </div>
      {err ? <p className="small" style={{ color: "var(--bad)" }}>{err.split("\n")[0]}</p>
        : !r ? <div className="stack"><div className="shimmer" /><div className="shimmer" style={{ width: "70%" }} /></div>
        : n === 0 ? <p className="small">Nothing to close: every application has had news, or is newer than {days} days.</p>
        : <div className="tk-group">{r.candidates.map((c) => (
            <div key={c.num} className="tk-row"><div style={{ minWidth: 0 }}><b>{c.company}, {c.role}</b><div className="small">Applied {c.referenceDate} · {c.ageDays} days ago</div></div></div>
          ))}</div>}
      {r && r.skipped.length > 0 && <p className="small" style={{ marginTop: 8 }}>Left alone: {r.skipped.map((c) => `${c.company} (${SKIP_WHY[c.reason ?? ""] ?? "kept"})`).join(", ")}.</p>}
      <div className="actions"><button className="btn ghost" onClick={onClose}>Cancel</button>
        <button className="btn primary" disabled={!n || busy} onClick={confirm}>{busy ? "Closing…" : n ? `Close ${n} ${n === 1 ? "application" : "applications"}` : "Close"}</button></div>
    </Dialog>
  );
}
