// Start or refresh the resume from a file. PDF, LaTeX and text are read by the engine;
// Word files by mammoth here. career-ops' cv/ingest turns the text into cv.md with the AI
// (a Markdown file is used as it is). The person sees every change before it's saved.
import { useEffect, useRef, useState } from "react";
import { open as pickFile } from "@tauri-apps/plugin-dialog";
import { Dialog } from "../bits";
import { Icon } from "../../icons";
import { notify, plainError } from "../notify";
import { cliId } from "../../runs";
import { Diff } from "./Diff";
import { convertResume, readResumeFile, saveCv, type Converted } from "./api";

type Stage = "pick" | "read" | "ready" | "convert" | "review";

// Word -> plain text: mammoth's HTML, one line per paragraph or list item.
async function wordText(base64: string) {
  const bytes = Uint8Array.from(atob(base64), (c) => c.charCodeAt(0));
  const { default: mammoth } = await import("mammoth/mammoth.browser.js");
  const { value } = await mammoth.convertToHtml({ arrayBuffer: bytes.buffer });
  const doc = new DOMParser().parseFromString(value, "text/html");
  return [...doc.body.querySelectorAll("p, li, h1, h2, h3, h4, h5, h6, td")]
    .map((el) => (el.tagName === "LI" ? "- " : "") + (el.textContent ?? "").trim()).filter((l) => l && l !== "- ").join("\n");
}

export function ImportResumeDialog({ open, onClose, person, cv, exists, onSaved }: {
  open: boolean; onClose: () => void; person: string; cv: string; exists: boolean; onSaved: (text: string) => void;
}) {
  const [stage, setStage] = useState<Stage>("pick");
  const [file, setFile] = useState<{ name: string; text: string } | null>(null);
  const [result, setResult] = useState<Converted | null>(null);
  const [text, setText] = useState("");
  const [view, setView] = useState<"diff" | "edit">("diff");
  const [step, setStep] = useState("");
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  const cancel = useRef<(() => void) | null>(null);

  useEffect(() => {
    if (open) return;
    cancel.current?.(); cancel.current = null;
    setStage("pick"); setFile(null); setResult(null); setText(""); setErr(""); setView("diff");
  }, [open]);

  const choose = async () => {
    setErr("");
    const path = await pickFile({ title: "Choose your resume", filters: [{ name: "Resume", extensions: ["pdf", "docx", "tex", "md", "markdown", "txt"] }] });
    if (typeof path !== "string") return;
    setStage("read");
    try {
      const f = await readResumeFile(person, path);
      const body = f.kind === "docx" ? await wordText(f.base64 ?? "") : (f.text ?? "");
      if (body.trim().length < 40) throw new Error("That file has too little text to be a resume. If it's a scan, use the Word or LaTeX version, or paste the text with Edit.");
      setFile({ name: f.name, text: body });
      // A Markdown file is already in the resume format.
      if (f.kind === "markdown") { setResult({ markdown: body, seed: null, notices: [] }); setText(body); setStage("review"); }
      else setStage("ready");
    } catch (e) { setErr(plainError(e) ?? "Could not read that file."); setStage("pick"); }
  };

  const convert = async () => {
    if (!file) return;
    setStage("convert"); setErr(""); setStep("Starting…");
    try {
      const h = await convertResume(person, file.text, cliId(), (e) => { if (e.type === "status") setStep(e.label); });
      cancel.current = h.cancel;
      const r = await h.done;
      cancel.current = null;
      setResult(r); setText(r.markdown); setStage("review");
    } catch (e) {
      cancel.current = null;
      setErr(plainError(e) ?? "The AI could not convert it."); setStage("ready");
    }
  };

  const save = async () => {
    setBusy(true); setErr("");
    try {
      const content = text.trimEnd() + "\n";
      await saveCv(person, content, cv, exists);
      onSaved(content);
      notify({ type: "ok", title: "Your resume was updated from " + (file?.name ?? "the file"), desc: exists ? "A backup of the old one was kept." : undefined, dur: 6000 });
      onClose();
    } catch (e) { setErr(plainError(e) ?? "Could not save."); }
    finally { setBusy(false); }
  };

  return (
    <Dialog open={open} onClose={onClose} wide label="Import your resume from a file">
      <h3>Import your resume from a file</h3>
      {(stage === "pick" || stage === "read") && <>
        <p>Choose your resume as a PDF, Word (.docx), LaTeX or text file. Job Desk reads it on this computer, and you see what changes before anything is saved.</p>
        <button className="btn primary" disabled={stage === "read"} onClick={choose}><Icon name="upload" size="sm" />{stage === "read" ? "Reading the file…" : "Choose a file"}</button>
      </>}
      {stage === "ready" && file && <>
        <p>Found {file.text.length.toLocaleString()} characters of text in <b>{file.name}</b>. The AI turns it into the resume format Job Desk uses, keeping every fact as written and adding nothing. It takes about a minute and uses your connected AI.</p>
        <details className="small" style={{ marginBottom: 10 }}><summary>See the text that was found</summary><pre className="pf-pre">{file.text.slice(0, 4000)}{file.text.length > 4000 ? "\n…" : ""}</pre></details>
        <div className="row" style={{ gap: 8 }}>
          <button className="btn primary" onClick={convert}><Icon name="zap" size="sm" />Convert with AI</button>
          <button className="btn ghost" onClick={choose}>Choose another file</button>
        </div>
      </>}
      {stage === "convert" && <>
        <p className="row" style={{ gap: 8 }}><Icon name="loader" size="sm" className="spin" />{step}</p>
        <p className="small">You can keep this open or wait here; it usually takes about a minute.</p>
        <button className="btn" onClick={() => cancel.current?.()}>Stop</button>
      </>}
      {stage === "review" && result && <>
        <p>{exists && cv.trim() ? "This would replace your current resume. Check what changes; you can edit it before saving." : "This becomes your resume. Check it; you can edit it before saving."}</p>
        {result.notices.map((n) => <p key={n} className="small" style={{ color: "var(--warn)" }}>{n}</p>)}
        <div className="tabs" style={{ margin: "8px 0 10px" }}>
          <button className={`tab${view === "diff" ? " on" : ""}`} onClick={() => setView("diff")}>What changes</button>
          <button className={`tab${view === "edit" ? " on" : ""}`} onClick={() => setView("edit")}>Edit</button>
        </div>
        {view === "diff"
          ? <Diff before={cv} after={text} max={340} />
          : <textarea className="input" spellCheck style={{ width: "100%", minHeight: 340, fontFamily: "var(--mono)", fontSize: 12.5, lineHeight: 1.55 }} value={text} onChange={(e) => setText(e.target.value)} />}
      </>}
      {err && <div className="small" role="alert" style={{ color: "var(--bad)", marginTop: 10 }}>{err}</div>}
      <div className="actions">
        <button className="btn" onClick={onClose}>Cancel</button>
        {stage === "review" && <button className="btn primary" disabled={busy || text.trim().length < 150} title={text.trim().length < 150 ? "This looks too short to be a resume" : undefined} onClick={save}>{busy ? "Saving…" : "Use this as my resume"}</button>}
      </div>
    </Dialog>
  );
}
