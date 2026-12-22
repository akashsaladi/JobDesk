// One text draft for a job: an email, a LinkedIn message, project ideas or similar titles.
// The draft is editable; Copy, Redo and Save work on what is in the box.
import { useEffect, useState } from "react";
import { Icon } from "../../icons";
import { Markdown } from "../../ui/Markdown";
import { fail } from "../../ui/notify";
import { ago, clearResult, copy, draftText, EMAIL_VARIANTS, joinDraft, keyOf, kindInfo, readText, saveText, splitDraft, useLive, type DraftJob, type TextKind } from "./drafts";

const NOTE_HINT: Record<TextKind, string> = {
  email: "For example: the recruiter's name is Priya, or mention I can join in June",
  contacto: "For example: write to the hiring manager, or I met them at a college event",
  ideas: "For example: I have about two weeks, or I prefer free courses",
  titles: "For example: I only want backend roles",
};

export function TextDraft({ job, kind, onSaved }: { job: DraftJob; kind: TextKind; onSaved: () => void }) {
  const key = keyOf(job.person, job.report, kind);
  const st = useLive(key);
  const info = kindInfo(kind);
  const sends = kind === "email" || kind === "contacto";
  const [note, setNote] = useState("");
  const [variant, setVariant] = useState(EMAIL_VARIANTS[0][0]);
  const [body, setBody] = useState("");
  const [notes, setNotes] = useState<string | null>(null);
  // What is saved on disk, to tell whether the box has unsaved changes.
  const [saved, setSaved] = useState<{ text: string; mtime: number } | null | undefined>(undefined);
  const [view, setView] = useState<"edit" | "preview">("edit");
  const [sure, setSure] = useState(false);
  const [busy, setBusy] = useState(false);

  // On open: the saved draft, unless a fresh one is waiting.
  useEffect(() => {
    let live = true;
    readText(job.person, job.report, kind).then((r) => {
      if (!live) return;
      setSaved(r ? { text: r.text, mtime: r.mtime } : null);
      if (r && !st.text) { const d = splitDraft(r.text); setBody(d.body); setNotes(d.notes); }
    }).catch(() => live && setSaved(null));
    return () => { live = false; };
  }, [job.person, job.report, kind]); // eslint-disable-line react-hooks/exhaustive-deps

  // A run finished: show its draft.
  useEffect(() => {
    if (!st.text) return;
    setBody(st.text.body); setNotes(st.text.notes); setView("edit"); setSure(false);
  }, [st.text]);

  const full = joinDraft(body, notes);
  const dirty = !!body.trim() && full !== (saved?.text ?? "");
  const start = () => { setSure(false); draftText(job, kind, { note, variant: kind === "email" ? variant : undefined }); };
  const redo = () => { if (dirty && !sure) { setSure(true); return; } start(); };
  const save = async () => {
    setBusy(true);
    try {
      const r = await saveText(job.person, job.report, kind, full);
      setSaved({ text: full.trim(), mtime: r.mtime });
      clearResult(key);
      onSaved();
    } catch (e) { fail("Could not save the draft", e); }
    finally { setBusy(false); }
  };

  const has = !!body.trim();
  return (
    <div className="jd-draft">
      <div className="jd-head">
        <div className="badge b-brand"><Icon name={info.icon} /></div>
        <div><h3>{info.title}</h3><p className="small">{info.desc} {sends ? "Job Desk never sends anything: you copy it and send it yourself." : ""}</p></div>
      </div>

      <div className="jd-opts">
        {kind === "email" && (
          <label className="jd-opt"><span>Kind of email</span>
            <select className="input" value={variant} disabled={st.running} onChange={(e) => setVariant(e.target.value)}>
              {EMAIL_VARIANTS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
            </select></label>
        )}
        <label className="jd-opt"><span>Anything to mention? (optional)</span>
          <input className="input" value={note} maxLength={1000} disabled={st.running} placeholder={NOTE_HINT[kind]} onChange={(e) => setNote(e.target.value)} /></label>
      </div>

      {st.running ? (
        <div className="jd-run"><Icon name="loader" className="spin" /><div style={{ flex: 1, minWidth: 0 }}><b>Drafting</b><div className="small">{st.step ?? "Working…"} This usually takes a minute or two; you can close this and keep working.</div></div>
          <button className="btn ghost" onClick={() => st.cancel?.()} disabled={!st.cancel}>Stop</button></div>
      ) : !has && saved !== undefined ? (
        <div className="jd-empty">
          {st.error && <p className="jd-err"><Icon name="alert" size="sm" />{st.error}</p>}
          <button className="btn primary" onClick={start}><Icon name="zap" size="sm" />Draft with AI</button>
          <span className="small">Uses your resume, this job's fit report and your connected AI.</span>
        </div>
      ) : null}

      {has && (
        <>
          <div className="row between jd-bar">
            {sends ? <b className="small">{kind === "email" ? "Email to send" : "Message to send"}</b>
              : <div className="seg"><button className={view === "edit" ? "on" : ""} onClick={() => setView("edit")}>Edit</button><button className={view === "preview" ? "on" : ""} onClick={() => setView("preview")}>Preview</button></div>}
            <span className="small">{st.error ? <span className="jd-err-inline">{st.error}</span> : dirty ? (saved ? "Changed since you saved it" : "Not saved yet") : saved ? `Saved ${ago(saved.mtime)}` : ""}</span>
          </div>
          {view === "edit" || sends
            ? <textarea className="input jd-text" rows={sends ? 10 : 14} value={body} readOnly={st.running} onChange={(e) => setBody(e.target.value)} spellCheck />
            : <div className="jd-preview md"><Markdown text={body} /></div>}
          {notes && (
            <details className="jd-notes"><summary>Notes from the draft{kind === "contacto" ? ": who to send it to" : kind === "email" ? ": attachments and assumptions" : ""}</summary><div className="md"><Markdown text={notes} /></div></details>
          )}
          <div className="actions jd-actions">
            <button className="btn" onClick={() => copy(body)}><Icon name="copy" size="sm" />Copy</button>
            <button className="btn" disabled={st.running} onClick={redo}><Icon name="refresh" size="sm" />{sure ? "Replace your changes?" : "Redo"}</button>
            <button className="btn primary" disabled={busy || st.running || !dirty} onClick={save}><Icon name="download" size="sm" />{busy ? "Saving…" : "Save"}</button>
          </div>
        </>
      )}
    </div>
  );
}
