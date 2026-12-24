// Start a resume of your own in the LaTeX editor, or give one another name.
import { useEffect, useRef, useState } from "react";
import { useApp } from "../state";
import { Icon } from "../icons";
import { createResume, labelResumes, renameResume, mainFromFile, type StartFrom } from "../resume-work";
import type { Resume } from "../resumes";
import { Dialog } from "./bits";
import { notify, plainError } from "./notify";
import "./new-resume.css";

const STARTS: [StartFrom, string, string, string][] = [
  ["one-page", "doc", "Simple template", "Your name and contact details, with words to replace."],
  ["classic", "doc", "Classic template", "The same, in the roomy LaTeX look."],
  ["blank", "plus", "Blank page", "Only your name and empty headings."],
  ["copy", "copy", "Copy one I have", "Change it without touching the first."],
  ["code", "code", "Paste LaTeX code", "From Overleaf, a friend or anywhere else."],
  ["file", "folder", "Open a .tex file", "One you have on this computer."],
];
const BAD = /[\\/:*?"<>|]/;
const nameProblem = (n: string) => (!n.trim() ? "Give it a name." : BAD.test(n) ? 'A name can\'t have \\ / : * ? " < > or |.' : n.trim().startsWith(".") ? "A name can't start with a dot." : n.trim().length > 100 ? "That name is too long." : "");

export function NewResume({ open, onClose, items, from, onMade }: { open: boolean; onClose: () => void; items: Resume[]; from?: string; onMade: (name: string) => void }) {
  return <Dialog open={open} onClose={onClose} label="New resume" className="nr-dialog"><Form key={from ?? ""} {...{ onClose, items, from, onMade }} /></Dialog>;
}

function Form({ onClose, items, from, onMade }: { onClose: () => void; items: Resume[]; from?: string; onMade: (name: string) => void }) {
  const { person } = useApp();
  const withCode = items.filter((i) => i.tex);
  const [start, setStart] = useState<StartFrom>(from ? "copy" : "one-page");
  const [name, setName] = useState(from ? `${from} copy` : "");
  const [src, setSrc] = useState(from ?? withCode[0]?.name ?? "");
  const [code, setCode] = useState("");
  const [file, setFile] = useState("");
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  const picker = useRef<HTMLInputElement>(null);
  const taken = items.some((i) => i.name.toLowerCase() === name.trim().toLowerCase());

  const read = async (f?: File) => {
    if (!f) return;
    setErr("");
    if (f.size > 2_000_000) { setErr("That file is too big to be a resume."); return; }
    setCode(await f.text()); setFile(f.name);
    if (!name.trim()) setName(f.name.replace(/\.tex$/i, "").replace(/[\\/:*?"<>|]/g, ""));
  };
  const submit = async () => {
    const bad = nameProblem(name) || (taken ? "A resume with that name is there already." : "")
      || ((start === "code" || start === "file") && !code.trim() ? (start === "file" ? "Choose the file first." : "Paste the code first.") : "")
      || (start === "copy" && !src ? "There is no resume with LaTeX code to copy yet." : "");
    if (bad) { setErr(bad); return; }
    setBusy(true); setErr("");
    try {
      const r = await createResume(person, { name: name.trim(), start: start === "file" ? "code" : start, from: src, content: code });
      onMade(r.name);
    } catch (e) { setErr(plainError(e) ?? "It could not be made."); setBusy(false); }
  };

  return (
    <form onSubmit={(e) => { e.preventDefault(); if (!busy) submit(); }}>
      <h3>New resume</h3>
      <p className="small" style={{ marginTop: 0 }}>Write it yourself in the LaTeX editor. It is saved on your shelf, and you can use it for any job.</p>
      <label className="nr-label" htmlFor="nr-name">Name</label>
      <input id="nr-name" className="input" autoFocus placeholder="For example: Research resume" value={name} maxLength={100} onChange={(e) => { setName(e.target.value); setErr(""); }} />
      <div className="nr-label">Start with</div>
      <div className="nr-grid" role="radiogroup" aria-label="Start with">
        {STARTS.map(([id, icon, title, text]) => (
          <label key={id} className={`nr-card${start === id ? " on" : ""}`}>
            <input type="radio" name="start" className="sr-only" checked={start === id} onChange={() => { setStart(id); setErr(""); if (id === "file") picker.current?.click(); }} />
            <Icon name={icon} size="sm" /><b>{title}</b><span className="small">{text}</span>
          </label>
        ))}
      </div>
      <input ref={picker} type="file" accept=".tex,text/x-tex,text/plain" hidden onChange={(e) => { read(e.target.files?.[0]); e.target.value = ""; }} />
      {start === "copy" && <select className="input" aria-label="Resume to copy" value={src} onChange={(e) => setSrc(e.target.value)}>{withCode.map((i) => <option key={i.name}>{i.name}</option>)}</select>}
      {start === "code" && <textarea className="input nr-code" rows={8} spellCheck={false} aria-label="LaTeX code" placeholder={"\\documentclass{article}\n\\begin{document}\n...\n\\end{document}"} value={code} onChange={(e) => { setCode(e.target.value); setErr(""); }} />}
      {start === "file" && <div className="row" style={{ gap: 10 }}><button type="button" className="btn" onClick={() => picker.current?.click()}><Icon name="folder" size="sm" />Choose a file</button><span className="small">{file || "Nothing chosen yet."}</span></div>}
      {err && <p className="small nr-err" role="alert">{err}</p>}
      <div className="actions"><button type="button" className="btn" onClick={onClose}>Cancel</button><button type="submit" className="btn primary" disabled={busy}>{busy ? "One moment…" : "Create and open"}</button></div>
    </form>
  );
}

export function RenameResume({ name, onClose, onDone }: { name: string | null; onClose: () => void; onDone: (name: string) => void }) {
  return <Dialog open={!!name} onClose={onClose} label="Rename resume">{name && <Rename name={name} onClose={onClose} onDone={onDone} />}</Dialog>;
}
/** The main resume from a LaTeX file someone has already, exactly as it looks. */
export function MainFile({ open, has, onClose, onDone }: { open: boolean; /** There is a main resume now. */ has: boolean; onClose: () => void; onDone: (name: string) => void }) {
  return <Dialog open={open} onClose={onClose} label="Use your own LaTeX file">{open && <MainForm {...{ has, onClose, onDone }} />}</Dialog>;
}
function MainForm({ has, onClose, onDone }: { has: boolean; onClose: () => void; onDone: (name: string) => void }) {
  const { person } = useApp();
  const [file, setFile] = useState<{ name: string; text: string } | null>(null);
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  const picker = useRef<HTMLInputElement>(null);
  const read = async (f?: File) => {
    if (!f) return;
    setErr(""); setFile(null);
    if (f.size > 2_000_000) { setErr("That file is too big to be a resume."); return; }
    const text = await f.text();
    if (!text.includes("\\begin{document}")) { setErr("This isn't a whole LaTeX file: it has no \\begin{document}. Choose the main .tex file."); return; }
    setFile({ name: f.name, text });
  };
  const go = async () => {
    if (!file) { picker.current?.click(); return; }
    setBusy(true); setErr("");
    try {
      const r = await mainFromFile(person, file.text);
      if (r.filled) notify({ type: "ok", title: "Your profile has this resume now too", desc: "It was empty. Fit scores compare each job with it." });
      onDone(r.name);
    } catch (e) { setErr(plainError(e) ?? "It could not be used."); setBusy(false); }
  };
  return (
    <form onSubmit={(e) => { e.preventDefault(); if (!busy) go(); }}>
      <h3>Use your own LaTeX file</h3>
      <p className="small" style={{ marginTop: 0 }}>It becomes your main resume, exactly as it looks. You can change it in the LaTeX editor.{has ? " The one you have now stays under History there." : ""}</p>
      <input ref={picker} type="file" accept=".tex,text/x-tex,text/plain" hidden onChange={(e) => { read(e.target.files?.[0]); e.target.value = ""; }} />
      <div className="row" style={{ gap: 10 }}><button type="button" className="btn" disabled={busy} onClick={() => picker.current?.click()}><Icon name="folder" size="sm" />Choose a file</button><span className="small" style={{ overflowWrap: "anywhere" }}>{file?.name ?? "Nothing chosen yet."}</span></div>
      <p className="small">Resumes made for a job are written from My profile, so add the same facts there too. <b>Import from a file</b> in My profile reads this file as well.</p>
      {err && <p className="small nr-err" role="alert">{err}</p>}
      <div className="actions"><button type="button" className="btn" onClick={onClose}>Cancel</button><button type="submit" className="btn primary" disabled={busy || !file}>{busy ? "Making the PDF…" : "Use this file"}</button></div>
    </form>
  );
}

/** The word on a card's tab. `auto` is what the shelf writes there by itself. */
export type Labelled = { names: string[]; label: string; auto: string };
export function LabelResume({ of, onClose, onDone }: { of: Labelled | null; onClose: () => void; onDone: () => void }) {
  return <Dialog open={!!of} onClose={onClose} label="Label on the card">{of && <Label of={of} onClose={onClose} onDone={onDone} />}</Dialog>;
}
function Label({ of, onClose, onDone }: { of: Labelled; onClose: () => void; onDone: () => void }) {
  const { person } = useApp();
  const [text, setText] = useState(of.label || of.auto);
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  const box = useRef<HTMLInputElement>(null);
  useEffect(() => { const t = setTimeout(() => box.current?.select(), 60); return () => clearTimeout(t); }, []);
  const save = async (word: string) => {
    const to = word.trim() === of.auto ? "" : word.trim();
    if (to === of.label) { onClose(); return; }
    setBusy(true);
    try { await labelResumes(person, of.names, to); onDone(); } catch (e) { setErr(plainError(e) ?? "The label could not be saved."); setBusy(false); }
  };
  return (
    <form onSubmit={(e) => { e.preventDefault(); if (!busy) save(text); }}>
      <h3>Label on the card</h3>
      <p className="small" style={{ marginTop: 0 }}>Only you see it, here on the shelf. The file keeps its name.</p>
      <input ref={box} className="input" aria-label="Label" placeholder="For example: Research" value={text} maxLength={24} onChange={(e) => { setText(e.target.value); setErr(""); }} />
      {err && <p className="small nr-err" role="alert">{err}</p>}
      <div className="actions">
        {of.label && <button type="button" className="btn ghost" style={{ marginRight: "auto" }} disabled={busy} onClick={() => save("")}>Back to "{of.auto}"</button>}
        <button type="button" className="btn" onClick={onClose}>Cancel</button><button type="submit" className="btn primary" disabled={busy}>Save</button>
      </div>
    </form>
  );
}

function Rename({ name, onClose, onDone }: { name: string; onClose: () => void; onDone: (name: string) => void }) {
  const { person } = useApp();
  const [to, setTo] = useState(name);
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  const box = useRef<HTMLInputElement>(null);
  useEffect(() => { const t = setTimeout(() => box.current?.select(), 60); return () => clearTimeout(t); }, []);
  const submit = async () => {
    const bad = nameProblem(to);
    if (bad) { setErr(bad); return; }
    if (to.trim() === name) { onClose(); return; }
    setBusy(true);
    try { onDone((await renameResume(person, name, to.trim())).name); } catch (e) { setErr(plainError(e) ?? "It could not be renamed."); setBusy(false); }
  };
  return (
    <form onSubmit={(e) => { e.preventDefault(); if (!busy) submit(); }}>
      <h3>Rename resume</h3>
      <p className="small" style={{ marginTop: 0 }}>The PDF and the code get the new name. Jobs that use it keep using it.</p>
      <input ref={box} className="input" aria-label="New name" value={to} maxLength={100} onChange={(e) => { setTo(e.target.value); setErr(""); }} />
      {err && <p className="small nr-err" role="alert">{err}</p>}
      <div className="actions"><button type="button" className="btn" onClick={onClose}>Cancel</button><button type="submit" className="btn primary" disabled={busy}>Rename</button></div>
    </form>
  );
}
