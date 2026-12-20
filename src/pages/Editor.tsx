// Resume editor: LaTeX on the left, the compiled PDF on the right, like Overleaf,
// but compiled on this computer with pdfLaTeX and no time limit.
// Opened with a file (a .tex on the shelf) or a job (its tailored resume, turned into LaTeX).
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { convertFileSrc } from "@tauri-apps/api/core";
import { openPath, revealItemInDir } from "@tauri-apps/plugin-opener";
import { EditorView, basicSetup } from "codemirror";
import { keymap } from "@codemirror/view";
import { StreamLanguage } from "@codemirror/language";
import { stex } from "@codemirror/legacy-modes/mode/stex";
import { useApp, resumeName, reportNum } from "../state";
import { call, latex, latexNow, type TexResult } from "../engine";
import { cliId, task } from "../runs";
import { Icon } from "../icons";
import { notify, fail } from "../ui/notify";
import { PdfFrame } from "../ui/bits";
import { ProgressRing, useEstimatedProgress } from "../ui/ProgressRing";

// How long the last compile took, so the progress ring's estimate fits this computer.
const COMPILE_MS_KEY = "jobdesk.compileMs";
const lastCompileMs = () => Number(localStorage.getItem(COMPILE_MS_KEY)) || 8000;

type Doc = { filename: string; kind: string; reportId?: string };
const theme = EditorView.theme({
  "&": { height: "100%", fontSize: "13px", background: "var(--surface)", color: "var(--text)" },
  ".cm-scroller": { fontFamily: "var(--mono)", lineHeight: "1.7" },
  ".cm-gutters": { background: "var(--surface)", color: "var(--faint)", border: "0" },
  ".cm-activeLine, .cm-activeLineGutter": { background: "var(--subtle)" },
  "&.cm-focused": { outline: "none" },
  ".cm-cursor": { borderLeftColor: "var(--text)" },
  ".cm-selectionBackground, &.cm-focused .cm-selectionBackground": { background: "var(--brand-soft) !important" },
});

export default function Editor({ file, n }: { file?: string; n?: string }) {
  const { person, personName, data, go } = useApp();
  const app = n ? data.applications.find((a) => a.n === n) : undefined;
  const name = file ?? (app ? resumeName(personName, app.company, app.role) : personName);
  const label = app ? `${app.role} · ${app.company}` : name === personName ? "Main resume" : name;

  const host = useRef<HTMLDivElement>(null);
  const view = useRef<EditorView | null>(null);
  const [content, setContent] = useState<string | null | undefined>(undefined); // undefined = loading, null = no file yet
  const [pdf, setPdf] = useState<string | null>(null);
  const [stamp, setStamp] = useState(0);
  const [res, setRes] = useState<TexResult | null>(null);
  const [busy, setBusy] = useState(false);
  const [dirty, setDirty] = useState(false);
  const [source, setSource] = useState<{ kind: "cv" } | { kind: "html"; file: string }>({ kind: "cv" });

  // The tailored resume career-ops already made (and fact-checked) for this job, if any.
  useEffect(() => {
    if (!app) return;
    const rn = /\[(\d+)\]/.exec(app.report)?.[1];
    call<Doc[]>(person, "documents").then((docs) => {
      const d = docs.find((x) => x.kind === "cv" && x.reportId === rn);
      if (d) setSource({ kind: "html", file: `output/${d.filename.replace(/\.pdf$/i, ".html")}` });
    }).catch(() => {});
  }, [app?.n, person]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    setContent(undefined);
    latexNow<{ content: string | null; pdf: string | null }>(person, { action: "read", name })
      .then((r) => { setContent(r.content); setPdf(r.pdf); setStamp(Date.now()); })
      .catch((e) => { setContent(null); fail("Could not open the resume", e); });
  }, [person, name]);

  const compile = useCallback(async () => {
    const text = view.current?.state.doc.toString();
    if (text == null || busy) return;
    setBusy(true);
    try {
      const r = await latexNow<TexResult>(person, { action: "compile", name, content: text });
      if (r.ok && r.ms > 0) localStorage.setItem(COMPILE_MS_KEY, String(r.ms));
      setRes(r); setDirty(false);
      if (r.ok) { setPdf(r.pdf); setStamp(Date.now()); }
      else notify({ type: "error", title: r.factBlocked ? "The fact check stopped this resume" : "pdfLaTeX found a problem", desc: r.errors[0] ? `${r.errors[0].line ? `Line ${r.errors[0].line}: ` : ""}${r.errors[0].msg}` : "See the log below.", actions: [fixAction(r)] });
    } catch (e) { fail("Could not compile", e); }
    finally { setBusy(false); }
  }, [person, name, busy]); // eslint-disable-line react-hooks/exhaustive-deps
  const compileRef = useRef(compile);
  compileRef.current = compile;

  // Build the editor once the text is known.
  useEffect(() => {
    if (content == null || !host.current) return;
    const v = new EditorView({
      doc: content,
      parent: host.current,
      extensions: [
        basicSetup, StreamLanguage.define(stex), theme, EditorView.lineWrapping,
        keymap.of([{ key: "Mod-s", preventDefault: true, run: () => { compileRef.current(); return true; } }]),
        EditorView.updateListener.of((u) => { if (u.docChanged) setDirty(true); }),
      ],
    });
    view.current = v;
    return () => { v.destroy(); view.current = null; };
  }, [content]);

  // What fixes a failed compile: the main resume and a job's resume are rebuilt from their
  // content by code (always valid LaTeX, facts from your resume); anything else goes to the AI.
  const rebuildJob = () => n && task<TexResult>({
    title: `Rebuilding ${name}.pdf`, typical: 20, failTitle: "Could not rebuild the resume",
    work: async () => { const h = await latex<TexResult>(person, { action: "tailored", report: reportNum(app!), name }); return h.done; },
    done: (r) => { setRes(r); if (r.tex) setContent(r.tex); if (r.ok) { setPdf(r.pdf); setStamp(Date.now()); return { title: `${name}.pdf is ready`, desc: `Compiled with pdfLaTeX in ${(r.ms / 1000).toFixed(1)} s.` }; } return null; },
  });
  const fixAction = (r: TexResult) =>
    source.kind === "cv" ? { label: "Rebuild from my resume", primary: true, run: () => aiWrite() }
    : app && r.factBlocked ? { label: "Rebuild from the job's content", primary: true, run: () => rebuildJob() }
    : { label: "Let the AI fix it", primary: true, run: () => aiWrite(r) };

  const aiWrite = (fix?: TexResult) => task({
    title: fix ? "Fixing the LaTeX" : source.kind === "html" ? `Converting ${name} to LaTeX` : `Writing ${name}.tex`, typical: fix || source.kind !== "html" ? 120 : 20,
    failTitle: fix ? "Could not fix the LaTeX" : "Could not write the LaTeX",
    work: async (step, onCancel) => {
      const prev = view.current?.state.doc.toString();
      const h = await latex<TexResult>(person, {
        action: "write", name, source: { ...source, cli: cliId() },
        fix: fix && prev ? { tex: prev, errors: fix.errors.map((e) => `${e.line ? `line ${e.line}: ` : ""}${e.msg}`).join("\n") || fix.log.slice(-2000) } : undefined,
      }, (e) => { if (e.type === "status") step(e.label); });
      onCancel(h.cancel);
      return h.done;
    },
    done: (r) => {
      setRes(r);
      if (r.tex) setContent(r.tex);
      if (r.ok) { setPdf(r.pdf); setStamp(Date.now()); return { title: `${name}.pdf is ready`, desc: `Compiled with pdfLaTeX in ${(r.ms / 1000).toFixed(1)} s.`, actions: [{ label: "Open PDF", primary: true, run: () => r.pdf && openPath(r.pdf) }] }; }
      notify({ type: "error", title: "The LaTeX still has a problem", desc: r.errors[0]?.msg, actions: [fixAction(r)] });
      return null;
    },
  });

  const pct = useEstimatedProgress(busy, lastCompileMs());

  const status = useMemo(() => {
    if (busy) return <span className="row" style={{ gap: 6 }}><ProgressRing value={pct} size={14} /> Compiling with pdfLaTeX… {pct}%</span>;
    if (!res) return <span>{pdf ? <><span className="okdot" />Ready</> : "Not compiled yet"}{dirty ? " · unsaved changes" : ""}</span>;
    if (res.ok) return <span><span className="okdot" />Compiled with pdfLaTeX in {(res.ms / 1000).toFixed(1)} s · no errors{dirty ? " · unsaved changes" : ""}</span>;
    return <span style={{ color: "var(--bad)" }}>{res.errors.length} {res.errors.length === 1 ? "problem" : "problems"}: {res.errors[0]?.line ? `line ${res.errors[0].line}, ` : ""}{res.errors[0]?.msg ?? "see the log"}</span>;
  }, [busy, res, pdf, dirty, pct]);

  return (
    <div className="page full on">
      <div className="ed-bar">
        <button className="btn ghost" onClick={() => go({ name: "shelf" })}><Icon name="left" size="sm" />Shelf</button>
        <b style={{ whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{label}</b>
        <div style={{ flex: 1 }} />
        {content != null && <button className="btn ghost" onClick={() => aiWrite()} title="Have the AI rewrite this file from your resume"><Icon name="zap" size="sm" />Rewrite with AI</button>}
        {pdf && <button className="btn" onClick={() => openPath(pdf)}><Icon name="download" size="sm" />PDF</button>}
        {pdf && <button className="btn ghost" title="Show in folder" onClick={() => revealItemInDir(pdf)}><Icon name="folder" size="sm" /></button>}
        <button className="btn primary" disabled={content == null || busy} onClick={compile} style={{ minWidth: 150 }}>
          {busy || pct === 100
            ? <><ProgressRing value={pct} size={16} />{pct === 100 ? "Done" : `Compiling ${pct}%`}</>
            : <><Icon name="play" size="sm" />Compile<span className="kbd" style={{ background: "transparent", color: "inherit", borderColor: "rgba(255,255,255,.35)" }}>Ctrl S</span></>}
        </button>
      </div>
      <div className="ed" style={{ gridTemplateColumns: "1fr 1fr" }}>
        <div style={{ minHeight: 0, overflow: "hidden", borderRight: "1px solid var(--hair)", background: "var(--surface)" }}>
          {content === undefined ? <div style={{ padding: 20 }}><div className="sk" /></div> :
            content === null ? (
              <div className="empty-state" style={{ padding: 40 }}>
                <div className="badge b-brand"><Icon name="code" size="lg" /></div>
                <h2>No LaTeX file yet</h2>
                <p className="small" style={{ maxWidth: 360 }}>
                  {source.kind === "html" ? "Job Desk turns the tailored resume it made for this job into LaTeX on this computer, with no AI, and pdfLaTeX compiles it." : "The AI turns your resume into LaTeX, adding nothing, and pdfLaTeX compiles it."}
                  {" "}It saves as {name}.pdf.
                </p>
                <button className="btn primary" onClick={() => aiWrite()}>{source.kind === "html" ? <><Icon name="code" size="sm" />Convert to LaTeX</> : <><Icon name="zap" size="sm" />Write the LaTeX</>}</button>
              </div>
            ) : <div ref={host} style={{ height: "100%" }} />}
        </div>
        <div className="preview" style={{ padding: 0, position: "relative" }}>
          {busy && (
            <div className="ed-compiling" aria-live="polite">
              <ProgressRing value={pct} size={84} stroke={6} showLabel className="big" />
              <div className="small">Compiling with pdfLaTeX…</div>
            </div>
          )}
          {pdf ? <PdfFrame src={convertFileSrc(pdf)} stamp={stamp} title="PDF preview" />
            : <div className="small" style={{ alignSelf: "center" }}>The PDF shows here after you compile.</div>}
        </div>
      </div>
      {res && !res.ok && res.log && (
        <details style={{ borderTop: "1px solid var(--hair)", background: "var(--surface)", maxHeight: 180, overflow: "auto" }}>
          <summary className="small" style={{ padding: "6px 14px", cursor: "pointer" }}>Compiler log</summary>
          <pre className="log" style={{ margin: 0, padding: "0 14px 10px" }}>{res.log.slice(-6000)}</pre>
        </details>
      )}
      <div className="ed-status">{status}<span>pdfLaTeX · same engine as Overleaf · no time limit</span><span className="row" style={{ gap: 6 }}><Icon name="doc" size="sm" />{name}.pdf</span></div>
    </div>
  );
}
