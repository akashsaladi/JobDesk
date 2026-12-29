// My profile: the resume every evaluation and tailored resume is built from (cv.md).
// Job Desk only ever uses facts written here, so this is the place to add them.
import { useEffect, useState } from "react";
import { useApp } from "../state";
import { readCv, saveCv, type CvBase } from "../ui/profile/api";
import { Icon } from "../icons";
import { ResumeText } from "../ui/profile/ResumeText";
import { Skeleton } from "../ui/bits";
import { notify, fail } from "../ui/notify";
import { Field, rules, useForm } from "../ui/form";
import { AddEntryDialog } from "../ui/profile/AddEntry";
import { ImportResumeDialog } from "../ui/profile/ImportResume";
import { Preferences } from "../ui/profile/Preferences";
import { needResume } from "../ui/ResumeFirst";
import "../ui/profile/profile.css";

export default function Me() {
  const { person, personName, go, page } = useApp();
  const [saved, setSaved] = useState<string | null>(null);
  const [text, setText] = useState("");
  const [mode, setMode] = useState<"read" | "edit">("read");
  const [busy, setBusy] = useState(false);
  // The version on the screen. A save says which one it changes.
  const [base, setBase] = useState<CvBase>({ exists: true, hash: "" });
  const [tab, setTab] = useState<"resume" | "prefs">(page.name === "me" && page.tab ? page.tab : "resume");
  const [dialog, setDialog] = useState<"add" | "import" | null>(null);
  // A dialog saved cv.md: show the new text.
  const savedBy = (t: string, b: CvBase) => { setBase(b); setSaved(t); setText(t); };

  const [given, setGiven] = useState(0);
  useEffect(() => { const f = () => setGiven((n) => n + 1); window.addEventListener("jd-resume", f); return () => window.removeEventListener("jd-resume", f); }, []);
  useEffect(() => {
    setSaved(null);
    readCv(person).then((r) => { setBase(r.base); setSaved(r.content); setText(r.content); }).catch((e) => { setSaved(""); fail("Could not open your resume", e); });
  }, [person, given]);

  const form = useForm({ text }, {
    text: [rules.required("your resume"),
      rules.min(150, "This looks too short to be a resume. Fit checks and tailored resumes only use what's written here."),
      rules.max(60000)],
  });
  const save = async () => {
    setBusy(true);
    try {
      const had = base.exists;
      setBase(await saveCv(person, text, base));
      setSaved(text); setMode("read");
      notify({ type: "ok", title: "Saved your resume", desc: had ? "A backup of the old one was kept." : undefined, dur: 5000 });
    } catch (e) { fail("Could not save", e); }
    finally { setBusy(false); }
  };
  const changed = saved != null && text !== saved;

  return (
    <div className="page on">
      <div className="row between">
        <div><h1>{personName}</h1><p className="lead">{tab === "resume" ? "Your resume. Every fit check and tailored resume uses only what is written here." : "What you're looking for. Fit checks and job searches use these."}</p></div>
        {tab === "resume" && <div className="row" style={{ gap: 8, flexWrap: "wrap", justifyContent: "flex-end" }}>
          {mode === "read" && saved != null && <>
            <button className="btn" onClick={() => setDialog("add")}><Icon name="plus" size="sm" />Add a project or internship</button>
            <button className="btn pc-only" onClick={() => setDialog("import")}><Icon name="upload" size="sm" />Import from a file</button>
          </>}
          <button className="btn pc-only" onClick={() => go({ name: "editor", file: personName })}><Icon name="code" size="sm" />Main resume in LaTeX</button>
          {mode === "read"
            ? <button className="btn primary" onClick={() => setMode("edit")}><Icon name="pen" size="sm" />Edit</button>
            : <>
                <button className="btn ghost" onClick={() => { setText(saved ?? ""); setMode("read"); }}>Cancel</button>
                <button className="btn primary" disabled={!changed || busy} title={changed ? undefined : "Nothing has changed yet"} onClick={form.submit(save)}>{busy ? "Saving…" : "Save"}</button>
              </>}
        </div>}
      </div>
      <div className="tabs" role="tablist" style={{ marginTop: 6 }}>
        <button role="tab" aria-selected={tab === "resume"} className={`tab${tab === "resume" ? " on" : ""}`} onClick={() => setTab("resume")}>Resume</button>
        <button role="tab" aria-selected={tab === "prefs"} className={`tab${tab === "prefs" ? " on" : ""}`} onClick={() => setTab("prefs")}>Job preferences</button>
      </div>
      {tab === "prefs" ? <Preferences person={person} /> : saved == null ? <Skeleton rows={8} /> : mode === "read"
        ? (saved.trim() ? <ResumeText text={saved} onEdit={() => setMode("edit")} /> : <div className="card md"><div><p><b>Your resume is empty.</b> Scores and tailored resumes need it.</p><p className="small">Choose a PDF, Word or LaTeX file, or choose Edit and paste it in.</p><button className="btn primary pc-only" onClick={() => needResume(person)}><Icon name="upload" size="sm" />Add my resume</button></div></div>)
        : <>
            <Field error={form.error("text")}>
              <textarea className="input" style={{ width: "100%", minHeight: 520, fontFamily: "var(--mono)", fontSize: 13, lineHeight: 1.6 }} value={text} onChange={(e) => setText(e.target.value)} spellCheck {...form.bind("text")} />
            </Field>
            <p className="small" style={{ marginTop: 8 }}>Written in Markdown: # for your name, ## for sections, - for bullet points. Keep it true; the AI may reword it but never adds to it.</p>
          </>}
      <AddEntryDialog open={dialog === "add"} onClose={() => setDialog(null)} person={person} cv={saved ?? ""} onSaved={savedBy} />
      <ImportResumeDialog open={dialog === "import"} onClose={() => setDialog(null)} person={person} cv={saved ?? ""} base={base} onSaved={savedBy} />
    </div>
  );
}
