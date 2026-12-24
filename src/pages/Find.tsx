// Find jobs: the inbox of new openings, two free scans (the companies you follow,
// and the big job sites), and ways in from outside (a LinkedIn job-alert email, or one job).
import { useMemo, useRef, useState } from "react";
import { Icon } from "../icons";
import { useApp, reportNum, type InboxJob } from "../state";
import { call } from "../engine";
import { startRun } from "../runs";
import { notify, fail } from "../ui/notify";
import { Dialog, Empty } from "../ui/bits";
import { InboxList } from "./tracker/InboxList";
import { CheckJob } from "../ui/CheckJob";
import { FindScan } from "../ui/FindScan";
import { CompaniesDialog } from "../ui/CompaniesDialog";
import { Field, rules, useForm } from "../ui/form";
import { HavelocCard, fitInput, fitExtra, doneInInbox } from "../haveloc";
import { isPhone, modKey } from "../os";
import { suits, useFits } from "../my-field";
import { needResume } from "../ui/ResumeFirst";

export default function Find() {
  const { person, data, refresh, go } = useApp();
  const [q, setQ] = useState("");
  const [paste, setPaste] = useState(false);
  const [manage, setManage] = useState(false);
  const [listStamp, setListStamp] = useState(0);
  const inbox = useMemo(() => {
    const s = q.trim().toLowerCase();
    return data.inbox.filter((j) => !j.done && (!s || `${j.company} ${j.role} ${j.location ?? ""}`.toLowerCase().includes(s)));
  }, [data.inbox, q]);

  const fits = useFits(person);
  const mine = useMemo(() => inbox.filter((j) => suits(j, fits) === "yes").length, [inbox, fits]);

  // A Haveloc job is checked against its saved posting: its page needs a sign-in.
  const check = async (url: string, label: string) => (await needResume(person)) ? undefined : startRun({
    person, kind: "evaluate", input: await fitInput(person, url), extra: fitExtra(url), label,
    onDone: async (r) => { await doneInInbox(person, url, r.reportN); refresh(); },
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

  return (
    <div className="page on">
      <div className="row between">
        <div><h1>Find jobs</h1><p className="lead">New openings that match you. Check one to see how well you fit.</p></div>
        <div className="row" style={{ gap: 8 }}>
          <button className="btn" onClick={() => setPaste(true)}><Icon name="mail" size="sm" />Paste a LinkedIn alert</button>
        </div>
      </div>

      {!isPhone && <HavelocCard />}

      <FindScan onCheck={check} onManage={() => setManage(true)} listStamp={listStamp} />

      <div className="row between" style={{ margin: "6px 0 12px" }}>
        <h2 style={{ margin: 0 }}>Inbox <span className="small">{mine}</span></h2>
        <input className="input search-in" placeholder="Search company, role or place" value={q} onChange={(e) => setQ(e.target.value)} />
      </div>
      {inbox.length === 0
        ? <Empty icon="inbox" title={data.inbox.some((j) => !j.done) ? "No jobs match" : "Your inbox is empty"}>
            <p className="small">Scan the companies you follow, search the big job sites, paste a LinkedIn job alert, or check one job below.</p>
          </Empty>
        : <InboxList jobs={inbox} onCheck={check} onSkip={skip} />}

      <div className="card" style={{ marginTop: 22 }}>
        <h2>Check one job</h2>
        <p className="small" style={{ marginTop: -4, marginBottom: 12 }}>Found a job somewhere else? Paste its link or its text, or open its file. Check your fit now, or save it to your inbox for later.</p>
        <CheckJob onCheck={check} />
      </div>

      <div className="card" style={{ marginTop: 16 }}>
        <h2>Where jobs come from</h2>
        <div className="grid wide">
          <Source icon="building" title="Company career pages" text="Job Desk reads the career pages of the companies you follow, and searches the big job sites for the job titles you want. It is free and uses no AI." />
          <Source icon="mail" title="LinkedIn job alerts" text="Turn on job alerts in LinkedIn. Open an alert email, select all, copy, and paste it here. Job Desk can't read Naukri or Indeed alerts yet; check those jobs one at a time." />
          <Source icon="link" title="Any job, even behind a login" text="Paste a job's link. For your college placement portal or a site you sign in to, copy the posting's text and paste that instead." />
        </div>
      </div>

      <AlertDialog open={paste} onClose={() => setPaste(false)} />
      <CompaniesDialog open={manage} onClose={() => setManage(false)} person={person} onChanged={() => setListStamp((n) => n + 1)} />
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
      // career-ops reads LinkedIn alerts only (lib/linkedin-import.mjs).
      (v) => !/linkedin\.com|lnkd\.in/i.test(v) && (/naukri\.com|indeed\.|foundit\.|internshala\.com|glassdoor\./i.test(v)
        ? "Job Desk can only read LinkedIn job alerts. For a job from this email, open it and paste its link or its text under Check one job."
        : `I can't find any LinkedIn job links in this. Open the alert email, press ${modKey} A to select all of it, then copy and paste again.`),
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
    <Dialog open={open} onClose={onClose} label="Paste a LinkedIn job alert" wide>
      <h2>Paste a LinkedIn job alert</h2>
      <p className="small">Open the alert email from LinkedIn, press {modKey} A then {modKey} C, and paste it here. Job Desk picks out the jobs and adds the new ones to your inbox. Alerts from Naukri, Indeed and other sites can't be read yet: check those jobs one at a time below.</p>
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
