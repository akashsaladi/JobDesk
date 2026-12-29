// Find jobs: the inbox of new openings, two free scans (the companies you follow,
// and the big job sites), and ways in from outside (a LinkedIn job-alert email, or one job).
import { useMemo, useRef, useState } from "react";
import { Icon } from "../icons";
import { useApp, reportNum, store, type InboxJob } from "../state";
import { call } from "../engine";
import { startRun } from "../runs";
import { notify, fail } from "../ui/notify";
import { Dialog, Empty, Skeleton } from "../ui/bits";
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
  const { person, data, fresh, refresh, go } = useApp();
  const [adding, setAdding] = useState(false);
  const [student, setStudentState] = useState(() => store.get<string>("inboxView", "all") === "student");
  const setStudent = (on: boolean) => { setStudentState(on); store.set("inboxView", on ? "student" : "all"); };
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
  const check = async (url: string, label: string) => {
    if (await needResume(person)) return;
    const input = await fitInput(person, url, label);
    if (input == null) return;
    return startRun({
      person, kind: "evaluate", input, extra: fitExtra(url), label,
      onDone: async (r) => { await doneInInbox(person, url, r.reportN); refresh(); },
      actions: (r) => [{
        label: "Open the job", primary: true, run: () => {
          const a = r.reportN ? data.applications.find((x) => Number(reportNum(x)) === r.reportN) : undefined;
          go(a ? { name: "job", n: a.n } : { name: "jobs" });
        },
      }],
    });
  };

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
        <div><h1>Find jobs</h1><p className="lead">New openings in your field. See what each one asks for, then check your fit.</p></div>
        <div className="row" style={{ gap: 10, flexWrap: "wrap", justifyContent: "flex-end" }}>
          <div className="seg find-view" role="radiogroup" aria-label="Which jobs to show">
            <button role="radio" aria-checked={!student} className={!student ? "on" : ""} onClick={() => setStudent(false)}>All jobs</button>
            <button role="radio" aria-checked={student} className={student ? "on" : ""} onClick={() => setStudent(true)}><Icon name="book" size="sm" />Student jobs</button>
          </div>
          <button className="btn" onClick={() => setAdding(true)}><Icon name="plus" size="sm" />Add a job</button>
        </div>
      </div>

      <FindScan onCheck={check} onManage={() => setManage(true)} listStamp={listStamp} />
      {!isPhone && <HavelocCard />}

      <div className="row between find-head">
        <h2 style={{ margin: 0 }}>{student ? "Student jobs in your inbox" : "Inbox"} <span className="small">{mine}</span></h2>
        <input className="input search-in" placeholder="Search company, role or place" aria-label="Search your inbox" value={q} onChange={(e) => setQ(e.target.value)} />
      </div>
      {!fresh && !data.inbox.length ? <Skeleton rows={4} /> : inbox.length === 0
        ? <Empty icon="inbox" title={data.inbox.some((j) => !j.done) ? "No jobs match" : "Your inbox is empty"}>
            <p className="small">Scan the companies you follow, search the big job sites, or add a job you found somewhere else.</p>
          </Empty>
        : <InboxList jobs={inbox} student={student} onCheck={check} onSkip={skip} />}

      <Dialog open={adding} onClose={() => setAdding(false)} label="Add a job" wide>
        <div className="row between"><h2 style={{ margin: 0 }}>Add a job</h2><button className="btn ghost" onClick={() => setAdding(false)} aria-label="Close"><Icon name="x" size="sm" /></button></div>
        <p className="small">Paste its link or its text, or open its file. For your college placement portal or a site you sign in to, copy the posting's text. Pasted text also shows what the job asks for right away.</p>
        <CheckJob onCheck={(url, label) => { setAdding(false); check(url, label); }} />
        <div className="find-line">
          <div className="find-what"><b>From a LinkedIn alert email</b><div className="small">Copy the whole email and paste it. Alerts from Naukri and Indeed can't be read yet.</div></div>
          <button className="btn" onClick={() => { setAdding(false); setPaste(true); }}><Icon name="mail" size="sm" />Paste a LinkedIn alert</button>
        </div>
      </Dialog>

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
        ? "Job Desk can only read LinkedIn job alerts. For a job from this email, open it and paste its link or its text under Add a job."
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
      <p className="small">Open the alert email from LinkedIn, press {modKey} A then {modKey} C, and paste it here. Job Desk picks out the jobs and adds the new ones to your inbox. Alerts from Naukri, Indeed and other sites can't be read yet: use Add a job for each of those.</p>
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
