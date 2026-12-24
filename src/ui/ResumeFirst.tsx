// Asks for a resume when a profile has none. Scores and tailored resumes compare every job
// with it, so this comes before anything else: once when Job Desk opens, and again when a
// job is checked without one. What is given is saved as cv.md, the text the scores read.
import { useEffect, useState, useSyncExternalStore } from "react";
import { useApp } from "../state";
import { isPhone } from "../os";
import { Icon } from "../icons";
import { mainFromFile, readResumes } from "../resume-work";
import { mainResume } from "../resumes";
import { Dialog } from "./bits";
import { Field, rules, useForm } from "./form";
import { notify, plainError } from "./notify";
import { readCv, saveCv } from "./profile/api";
import { pickResume, readResume, type ResumeText } from "./profile/resume-file";

let asking: { person: string; check: boolean } | null = null;
const subs = new Set<() => void>();
const ask = (a: typeof asking) => { asking = a; subs.forEach((f) => f()); };
const seen = new Set<string>();

const missing = async (person: string) => { const r = await readCv(person); return !r.content.trim(); };
/** Before a check: true when there is no resume yet, and the question for one is open. */
export async function needResume(person: string) {
  if (isPhone || !(await missing(person).catch(() => false))) return false;
  ask({ person, check: true });
  return true;
}

export function ResumeFirst() {
  const { person, fresh } = useApp();
  const now = useSyncExternalStore((f) => { subs.add(f); return () => subs.delete(f); }, () => asking);
  useEffect(() => {
    if (!person || !fresh || seen.has(person)) return;
    seen.add(person);
    missing(person).then((no) => { if (no) ask({ person, check: false }); }, () => seen.delete(person));
  }, [person, fresh]);
  return <Dialog open={!!now && now.person === person} onClose={() => ask(null)} label="Add your resume first" wide>{now && <Ask key={now.person} {...now} />}</Dialog>;
}

function Ask({ person, check }: { person: string; check: boolean }) {
  const { go, personName } = useApp();
  const [file, setFile] = useState<ResumeText | null>(null);
  const [text, setText] = useState("");
  const [busy, setBusy] = useState<"" | "read" | "save">("");
  const [err, setErr] = useState("");
  const form = useForm({ text }, { text: [(v) => !file && !v.trim() && "Choose a file, or paste your resume.", (v) => !file && v.trim().length < 150 && "This looks too short to be a resume. Paste the whole thing.", rules.max(60000)] });
  const choose = async () => {
    setErr("");
    const path = await pickResume();
    if (!path) return;
    setBusy("read");
    try { setFile(await readResume(person, path)); } catch (e) { setErr(plainError(e) ?? "Could not read that file."); }
    finally { setBusy(""); }
  };
  const save = async () => {
    setBusy("save"); setErr("");
    try {
      // A LaTeX file is also the look of their main resume, unless they have one already.
      const main = file?.kind === "latex" && !mainResume(await readResumes(person), personName);
      const { base } = await readCv(person);
      await saveCv(person, `${(file?.words ?? text).trim()}\n`, base);
      if (main) await mainFromFile(person, file!.text).catch(() => null);
      ask(null);
      window.dispatchEvent(new Event("jd-resume")); // My profile may be open behind this
      notify({ type: "ok", title: "Your resume is saved", desc: `Scores and tailored resumes use it from now on.${check ? " Now choose Check fit again." : ""}`, actions: [{ label: "See it", run: () => go({ name: "me" }) }] });
    } catch (e) { setErr(plainError(e) ?? "Could not save it."); setBusy(""); }
  };
  return (
    <form noValidate onSubmit={(e) => { e.preventDefault(); if (!busy) form.submit(save)(); }}>
      <h2>Add your resume first</h2>
      <p className="small">Every score compares a job with your resume, and tailored resumes are made from it. Without one, scores can't be right.</p>
      <div className="row" style={{ gap: 10, margin: "14px 0 10px", flexWrap: "wrap" }}>
        <button type="button" className={`btn${file ? "" : " primary"}`} disabled={!!busy} onClick={choose}><Icon name="upload" size="sm" />{busy === "read" ? "Reading the file…" : file ? "Choose another file" : "Choose a file"}</button>
        <span className="small" style={{ overflowWrap: "anywhere" }}>{file ? file.name : "PDF, Word or LaTeX (.tex)"}</span>
      </div>
      {file ? <details className="small"><summary>See the text that was found</summary><pre className="pf-pre">{file.words.slice(0, 4000)}</pre></details>
        : <Field label="Or paste it" error={form.error("text")}><textarea className="input" rows={7} value={text} onChange={(e) => setText(e.target.value)} {...form.bind("text")} /></Field>}
      {err && <p className="small" role="alert" style={{ color: "var(--bad)" }}>{err}</p>}
      <div className="actions">
        <button type="button" className="btn" onClick={() => ask(null)}>Later</button>
        <button type="submit" className={`btn${file || text.trim() ? " primary" : ""}`} disabled={!!busy}>{busy === "save" ? "Saving…" : "Save my resume"}</button>
      </div>
    </form>
  );
}
