// Find jobs: the inbox of new openings, a free scan of company career pages,
// and two ways in from outside (a LinkedIn job-alert email, or any job link).
import { useMemo, useRef, useState } from "react";
import { Icon } from "../icons";
import { useApp, reportNum, type InboxJob } from "../state";
import { call, run } from "../engine";
import { startRun } from "../runs";
import { notify, fail } from "../ui/notify";
import { Dialog, Empty, companyMark } from "../ui/bits";
import { colorsFor } from "../state";
import { JobLink } from "../ui/JobLink";
import { InboxList } from "./tracker/InboxList";
import { Field, rules, useForm } from "../ui/form";
import { HavelocCard, fitInput, isHaveloc, openHaveloc } from "../haveloc";

type Offer = { url: string; company: string; title: string; location: string; postedAt: string; ats: string; source: string };
type Scan = { state: "idle" | "running" | "done"; board: string; scanned: number; total: number; found: Offer[]; error?: string; cancel?: () => void };

export default function Find() {
  const { person, data, refresh, go } = useApp();
  const [q, setQ] = useState("");
  const [scan, setScan] = useState<Scan>({ state: "idle", board: "", scanned: 0, total: 0, found: [] });
  const [paste, setPaste] = useState(false);
  const inbox = useMemo(() => {
    const s = q.trim().toLowerCase();
    return data.inbox.filter((j) => !j.done && (!s || `${j.company} ${j.role} ${j.location ?? ""}`.toLowerCase().includes(s)));
  }, [data.inbox, q]);
  const known = useMemo(() => new Set([...data.inbox.map((j) => j.url), ...data.applications.map((a) => a.url)]), [data]);

  // A Haveloc job is checked against its saved posting: its page needs a sign-in.
  const check = async (url: string, label: string) => startRun({
    person, kind: "evaluate", input: await fitInput(person, url), label,
    onDone: () => refresh(),
    actions: (r) => [{
      label: "Open the job", primary: true, run: () => {
        const a = r.reportN ? data.applications.find((x) => Number(reportNum(x)) === r.reportN) : undefined;
        go(a ? { name: "job", n: a.n } : { name: "jobs" });
      },
    }],
  });

  const skip = async (j: InboxJob) => {
    try {
      await call(person, "inbox/skip", { method: "POST", body: { url: j.url } });
      await refresh();
      notify({ type: "info", title: "Skipped", desc: `${j.company}, ${j.role}`, dur: 6000, actions: [{ label: "Undo", run: async () => { await call(person, "inbox/skip", { method: "POST", body: { url: j.url, done: false } }); refresh(); } }] });
    } catch (e) { fail("Could not skip that job", e); }
  };

  const startScan = async () => {
    setScan({ state: "running", board: "Starting…", scanned: 0, total: 0, found: [] });
    try {
      const h = await run(person, "explore", {}, (ev: any) => {
        if (ev.kind === "progress") setScan((s) => ({ ...s, board: ev.ats, scanned: ev.scanned, total: ev.total }));
        else if (ev.kind === "atsStart") setScan((s) => ({ ...s, board: ev.ats }));
        else if (ev.kind === "offer") setScan((s) => ({ ...s, found: [...s.found, ev.offer] }));
        else if (ev.kind === "error") setScan((s) => ({ ...s, error: ev.message }));
        else if (ev.kind === "done") setScan((s) => ({ ...s, found: ev.offers ?? s.found }));
      });
      setScan((s) => ({ ...s, cancel: h.cancel }));
      const r = await h.done;
      setScan((s) => ({ ...s, state: "done", cancel: undefined, error: r.status >= 400 ? (s.error ?? "The scan could not start.") : s.error }));
    } catch (e) {
      setScan((s) => ({ ...s, state: "done", error: e instanceof Error ? e.message : String(e) }));
    }
  };
  const fresh = scan.found.filter((o) => !known.has(o.url));
  const addAll = async () => {
    try {
      const r = await call<{ added: number }>(person, "explore/add", { method: "POST", body: { offers: fresh } });
      await refresh();
      notify({ type: "ok", title: `Added ${r.added} jobs to your inbox`, dur: 6000 });
      setScan({ state: "idle", board: "", scanned: 0, total: 0, found: [] });
    } catch (e) { fail("Could not add the jobs", e); }
  };

  return (
    <div className="page on">
      <div className="row between">
        <div><h1>Find jobs</h1><p className="lead">New openings that match you. Check one to see how well you fit.</p></div>
        <div className="row" style={{ gap: 8 }}>
          <button className="btn" onClick={() => setPaste(true)}><Icon name="mail" size="sm" />Paste a job alert</button>
          {scan.state === "running"
            ? <button className="btn" onClick={() => scan.cancel?.()}><Icon name="x" size="sm" />Stop scan</button>
            : <button className="btn primary pill" onClick={startScan}>Scan company pages<span className="arr"><Icon name="scan" size="sm" /></span></button>}
        </div>
      </div>

      <HavelocCard />

      {scan.state !== "idle" && (
        <div className="card fade-in" style={{ marginBottom: 16 }}>
          <div className="row between">
            <div>
              <h2 style={{ margin: 0 }}>{scan.state === "running" ? "Scanning company career pages…" : `Scan finished: ${fresh.length} new ${fresh.length === 1 ? "job" : "jobs"}`}</h2>
              <div className="small">{scan.state === "running" ? `${scan.board}${scan.total ? ` · ${scan.scanned} of ${scan.total} companies` : ""} · ${scan.found.length} found so far · free, uses no AI` : scan.error ? scan.error : "Only jobs you have not seen before are shown."}</div>
            </div>
            {scan.state === "done" && <div className="row" style={{ gap: 8 }}>
              <button className="btn ghost" onClick={() => setScan({ state: "idle", board: "", scanned: 0, total: 0, found: [] })}>Close</button>
              {fresh.length > 0 && <button className="btn primary" onClick={addAll}>Add all to inbox</button>}
            </div>}
          </div>
          {scan.state === "running" && <div className="bar" style={{ margin: "12px 0 0" }}><b style={{ width: `${scan.total ? Math.round((100 * scan.scanned) / scan.total) : 6}%`, transition: "width .4s" }} /></div>}
          {scan.state === "done" && fresh.length > 0 && (
            <div className="list" style={{ marginTop: 12, maxHeight: 300, overflowY: "auto" }}>
              {fresh.slice(0, 200).map((o) => (
                <div key={o.url} className="item act">
                  <Mark name={o.company} />
                  <div style={{ minWidth: 0 }}><div className="t">{o.title}</div><div className="s">{o.company}{o.location ? ` · ${o.location}` : ""}{o.postedAt ? ` · ${o.postedAt}` : ""}</div></div>
                  <button className="btn ghost" onClick={() => check(o.url, o.company)}>Check fit</button>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      <div className="row between" style={{ margin: "6px 0 12px" }}>
        <h2 style={{ margin: 0 }}>Inbox <span className="small">{inbox.length}</span></h2>
        <input className="input search-in" placeholder="Search company, role or place" value={q} onChange={(e) => setQ(e.target.value)} />
      </div>
      {inbox.length === 0
        ? <Empty icon="inbox" title={data.inbox.some((j) => !j.done) ? "No jobs match" : "Your inbox is empty"}>
            <p className="small">Scan company pages, paste a LinkedIn job alert, or paste one link below.</p>
          </Empty>
        : <InboxList jobs={inbox} onCheck={check} onSkip={skip} />}
        : <div className="list">
            {inbox.slice(0, 300).map((j) => (
              <div key={j.url} className="item act">
                <Mark name={j.company} />
                <div style={{ minWidth: 0 }}>
                  <div className="t">{j.role}</div>
                  <div className="s">{j.company}{j.location ? ` · ${j.location}` : ""}{j.compensation ? ` · ${j.compensation}` : ""}{j.postedAt ? ` · ${j.postedAt}` : ""}</div>
                </div>
                <div className="row" style={{ gap: 4 }}>
                  <button className="btn ghost" title="Open the posting" onClick={() => (isHaveloc(j.url) ? openHaveloc(person, j.url) : openUrl(j.url))}><Icon name="ext" size="sm" /></button>
                  <button className="btn ghost" title="Not interested" onClick={() => skip(j)}><Icon name="x" size="sm" /></button>
                  <button className="btn" onClick={() => check(j.url, j.company)}>Check fit</button>
                </div>
              </div>
            ))}
          </div>}

      <div className="card" style={{ marginTop: 22 }}>
        <h2>Where jobs come from</h2>
        <div className="grid wide">
          <Source icon="building" title="Company career pages" text="Job Desk reads the career pages of the companies in your list. It is free and uses no AI." />
          <Source icon="mail" title="Job alert emails" text="Turn on job alerts in LinkedIn, Naukri or Indeed. Open an alert email, select all, copy, and paste it here." />
          <Source icon="link" title="Any job link" text="Found a job somewhere else? Paste its link to check your fit." />
        </div>
        <div style={{ marginTop: 14 }}><JobLink placeholder="Paste a job link" onCheck={(u) => check(u, host(u))} /></div>
      </div>

      <AlertDialog open={paste} onClose={() => setPaste(false)} />
    </div>
  );
}

function AlertDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { person, refresh } = useApp();
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const box = useRef<HTMLTextAreaElement>(null);
  const form = useForm({ text }, {
    text: [rules.required("the alert email"),
      (v) => !/https?:\/\/|linkedin\.com|naukri\.com|indeed\./i.test(v) && "I can't find any job links in this. Open the alert email, press Ctrl A to select all of it, then copy and paste again.",
      rules.max(400000)],
  });
  const save = async () => {
    setBusy(true);
    try {
      const r = await call<{ added?: number; message?: string }>(person, "linkedin-import", { method: "POST", body: { text } });
      await refresh();
      notify({ type: "ok", title: r.added != null ? `Added ${r.added} jobs to your inbox` : "Imported", desc: r.message, dur: 7000 });
      setText(""); onClose();
    } catch (e) { fail("Could not read that alert", e); }
    finally { setBusy(false); }
  };
  return (
    <Dialog open={open} onClose={onClose} label="Paste a job alert" wide>
      <h2>Paste a LinkedIn job alert</h2>
      <p className="small">Open the alert email, press Ctrl A then Ctrl C, and paste it here. Job Desk picks out the jobs and adds the new ones to your inbox.</p>
      <Field error={form.error("text")}>
        <textarea className="input" rows={10} value={text} onChange={(e) => setText(e.target.value)} placeholder="Paste the whole email here" {...form.bind("text")}
          ref={(el) => { box.current = el; form.bind("text").ref(el); }} />
      </Field>
      <div className="row" style={{ justifyContent: "flex-end", gap: 8, marginTop: 14 }}>
        <button className="btn ghost" onClick={onClose}>Cancel</button>
        <button className="btn primary" disabled={busy} onClick={form.submit(save)}>{busy ? "Reading…" : "Add jobs"}</button>
      </div>
    </Dialog>
  );
}

function Source({ icon, title, text }: { icon: string; title: string; text: string }) {
  return <div className="row" style={{ alignItems: "flex-start", gap: 12 }}><div className="badge b-brand"><Icon name={icon} /></div><div><b>{title}</b><div className="small">{text}</div></div></div>;
}
function Mark({ name }: { name: string }) {
  const [a, b] = colorsFor(name);
  return <div className="co" style={{ background: `linear-gradient(135deg, ${a}, ${b})` }}>{companyMark(name)}</div>;
}
const host = (u: string) => { try { return new URL(u.trim()).hostname.replace(/^www\./, ""); } catch { return u; } };
