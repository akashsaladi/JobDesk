// LaTeX editor: LaTeX on the left, the compiled PDF on the right, like Overleaf,
// but compiled on this computer with pdfLaTeX and no time limit.
// Opened with a file (a .tex on the shelf) or a job (the resume that job uses).
//
// pdfLaTeX's errors and warnings are marked on their lines. It compiles by itself a
// moment after you stop typing (this can be switched off), keeps the last good PDF when
// a compile fails, and saves a version after each successful compile. Double-click a
// word in the PDF to put the cursor on it; Ctrl+J jumps from the line to the PDF.
import { useEffect, useMemo, useRef, useState } from "react";
import { convertFileSrc } from "@tauri-apps/api/core";
import { revealItemInDir } from "@tauri-apps/plugin-opener";
import { openPdf } from "../ui/PdfReader";
import { EditorView, basicSetup } from "codemirror";
import { keymap } from "@codemirror/view";
import { undo, redo } from "@codemirror/commands";
import { MergeView } from "@codemirror/merge";
import { EditorState } from "@codemirror/state";
import { openSearchPanel } from "@codemirror/search";
import { ChangeSet, Prec, type Text } from "@codemirror/state";
import { HighlightStyle, StreamLanguage, syntaxHighlighting } from "@codemirror/language";
import { tags } from "@lezer/highlight";
import { stex } from "@codemirror/legacy-modes/mode/stex";
import { setDiagnostics, lintGutter, type Diagnostic } from "@codemirror/lint";
import { useApp, resumeName, reportNum } from "../state";
import { latex, latexNow, type TexResult, type TexProblem, type TexVersion, type SyncSpot } from "../engine";
import { cliId, task } from "../runs";
import { madeForJob, ownResume, reportKey, resumeFor, type Resumes } from "../resumes";
import { addPicture, once, readResumes, readTemplates } from "../resume-work";
import { Icon } from "../icons";
import { notify, fail, info } from "../ui/notify";
import { ProgressRing, useEstimatedProgress } from "../ui/ProgressRing";
import { PdfView, type PdfMark } from "../ui/PdfView";
import { findWord, type PageWord } from "../ui/tex-words";
import { RenameResume } from "../ui/NewResume";
import { addEntry, COMPILERS, compilerOf, countWords, ENTRIES, heading, insert, lightUp, link, list, lit, outlineOf, setCompiler, SIGNS, texCompletions, type Compiler, wrap, type Heading } from "../ui/tex-tools";
import { modKey } from "../os";
import { beforeUpdate } from "../update";
import "../ui/tex-editor.css";

// How long the last compile took, so the progress ring's estimate fits this computer.
const COMPILE_MS_KEY = "jobdesk.compileMs";
const lastCompileMs = () => Number(localStorage.getItem(COMPILE_MS_KEY)) || 8000;
// Compile by itself this long after the last keystroke.
const AUTO_KEY = "jobdesk.autoCompile";
const AUTO_DELAY_MS = 1500;
// How the window is shared, how large the text is, and whether the outline is open.
const LOOK_KEY = "jobdesk.latexLook";
type Look = { view: "both" | "code" | "pdf"; split: number; size: number; outline: boolean; spell: boolean };
const readLook = (): Look => { try { return { view: "both", split: 50, size: 13, outline: false, spell: false, ...JSON.parse(localStorage.getItem(LOOK_KEY) ?? "{}") }; } catch { return { view: "both", split: 50, size: 13, outline: false, spell: false }; } };

const tex = StreamLanguage.define(stex);
// Colours that can be read on a light and on a dark page (tex-editor.css).
const colours = syntaxHighlighting(HighlightStyle.define([
  { tag: [tags.tagName, tags.keyword, tags.macroName], color: "var(--tx-cmd)" },
  { tag: [tags.atom, tags.string, tags.labelName, tags.bool, tags.standard(tags.name), tags.special(tags.name)], color: "var(--tx-word)" },
  { tag: [tags.number, tags.literal], color: "var(--tx-num)" },
  { tag: tags.comment, color: "var(--tx-note)", fontStyle: "italic" },
  { tag: tags.invalid, color: "var(--bad)" },
]));
const theme = EditorView.theme({
  "&": { height: "100%", fontSize: "var(--ed-size, 13px)", background: "var(--surface)", color: "var(--text)" },
  ".cm-scroller": { fontFamily: "var(--mono)", lineHeight: "1.7" },
  ".cm-gutters": { background: "var(--surface)", color: "var(--faint)", border: "0" },
  ".cm-activeLine, .cm-activeLineGutter": { background: "var(--subtle)" },
  "&.cm-focused": { outline: "none" },
  ".cm-cursor": { borderLeftColor: "var(--text)" },
  ".cm-selectionBackground, &.cm-focused .cm-selectionBackground": { background: "var(--brand-soft) !important" },
  ".cm-lintRange-error": { backgroundImage: "none", textDecoration: "underline wavy var(--bad)", textUnderlineOffset: "3px" },
  ".cm-lintRange-warning": { backgroundImage: "none", textDecoration: "underline wavy var(--warn)", textUnderlineOffset: "3px" },
  ".cm-tooltip-lint": { background: "var(--surface)", border: "1px solid var(--hair)", borderRadius: "8px" },
});

/** "Today 14:32", "Yesterday 09:10", "18 Dec 14:32" */
function when(t: number) {
  const d = new Date(t), now = new Date();
  const hm = d.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
  if (d.toDateString() === now.toDateString()) return `Today ${hm}`;
  if (d.toDateString() === new Date(now.getTime() - 864e5).toDateString()) return `Yesterday ${hm}`;
  return `${d.toLocaleDateString([], { day: "numeric", month: "short" })} ${hm}`;
}

/** Lines in `b` that aren't in `a` and the other way round (counted, order ignored). */
function lineDiff(a: string, b: string) {
  const count = new Map<string, number>();
  for (const l of a.split("\n")) count.set(l, (count.get(l) ?? 0) + 1);
  let added = 0;
  for (const l of b.split("\n")) { const c = count.get(l) ?? 0; if (c > 0) count.set(l, c - 1); else added++; }
  let removed = 0;
  for (const c of count.values()) removed += c;
  return { added, removed };
}

/**
 * Where a problem sits in `doc`: the command TeX named, the token it stopped at, or
 * the whole line when neither can be placed.
 */
function problemRange(doc: Text, p: TexProblem) {
  const ln = doc.line(p.line!);
  const lead = ln.text.length - ln.text.trimStart().length;
  const whole = { from: ln.from + lead, to: ln.to };
  // The command TeX was running ("\textbyar"), when it appears on the line.
  if (p.token) {
    const re = new RegExp(`${p.token.replace(/\\/g, "\\\\")}(?![A-Za-z@])`, "g");
    const hits = [...ln.text.matchAll(re)];
    if (hits.length === 1) return { from: ln.from + hits[0].index!, to: ln.from + hits[0].index! + p.token.length };
  }
  // Otherwise TeX's "l.<n>" text stops at the token it was reading. It starts with
  // "..." when long. If it runs to the end of the line, TeX read the whole line first
  // (a macro's argument), so the line is all we know.
  const ctx = p.context?.replace(/^\.\.\./, "").trimEnd();
  const at = ctx ? ln.text.lastIndexOf(ctx) : -1;
  if (ctx && at >= 0 && at + ctx.length < ln.text.trimEnd().length) {
    const tok = /(\\[A-Za-z@]+|\S+)$/.exec(ctx)?.[0] ?? ctx;
    const end = ln.from + at + ctx.length;
    return { from: end - tok.length, to: end };
  }
  return whole;
}

export default function Editor({ file, n }: { file?: string; n?: string }) {
  const { person, personName, data, go } = useApp();
  const app = n ? data.applications.find((a) => a.n === n) : undefined;
  // Undefined until the list of resumes is in: a job's resume can have any name.
  const [resumes, setResumes] = useState<Resumes | null | undefined>(undefined);
  const name = file ?? (!app ? personName : resumes === undefined ? "" : (resumes && resumeFor(resumes, app, personName, data.applications)?.name) ?? resumeName(personName, app.company, app.role));
  const isMain = name === personName;
  const item = resumes?.items.find((i) => i.name === name);
  // The job this resume was made for, and the jobs that use it.
  const uses = resumes ? data.applications.filter((a) => ownResume(resumes, a, personName, data.applications)?.name === name) : [];
  const job = item && !isMain ? uses.find((a) => madeForJob(item, a, personName, data.applications)) : undefined;
  const label = isMain ? "Main resume" : app ? `${app.role} · ${app.company}` : job ? `${job.role} · ${job.company}` : name;
  // What it can be made again from: the profile, or the words kept for the job.
  const canRebuild = isMain || (!!job && !!resumes?.jobs[reportKey(job) ?? ""]?.content);
  // An older resume still has the web page it was printed from: the AI checks a fix against it.
  const html = item?.html ?? (job && resumes?.items.find((i) => i.html && i.reports.some((r) => String(Number(r)) === reportKey(job)))?.html);

  const host = useRef<HTMLDivElement>(null);
  const view = useRef<EditorView | null>(null);
  const [content, setContent] = useState<string | null | undefined>(undefined); // undefined = loading, null = no file yet
  const [pdf, setPdf] = useState<string | null>(null);
  const [stamp, setStamp] = useState(0);
  const [res, setRes] = useState<TexResult | null>(null);
  const [busy, setBusy] = useState(false);
  const [busyAuto, setBusyAuto] = useState(false);
  const [dirty, setDirty] = useState(false);
  const [auto, setAuto] = useState(() => localStorage.getItem(AUTO_KEY) !== "0");
  const [mark, setMark] = useState<PdfMark | null>(null);
  const [look, setLookState] = useState(readLook);
  const setLook = (p: Partial<Look>) => setLookState((l) => { const n = { ...l, ...p }; localStorage.setItem(LOOK_KEY, JSON.stringify(n)); return n; });
  const [heads, setHeads] = useState<Heading[]>([]);
  const [words, setWords] = useState(0);
  const [compiler, setProgram] = useState<Compiler>("pdflatex");
  const [comparing, setComparing] = useState(false);
  const mergeBox = useRef<HTMLDivElement>(null);
  const [menu, setMenu] = useState<"" | "signs" | "keys" | "add">("");
  const [naming, setNaming] = useState(false);
  const pictures = useRef<HTMLInputElement>(null);
  const split = useRef<HTMLDivElement>(null);
  const scanTimer = useRef(0);
  const litTimer = useRef(0);
  const scan = (doc: Text) => { setHeads(outlineOf(doc)); const t = doc.toString(); setWords(countWords(t)); setProgram(compilerOf(t)); };
  // Whether the PDF on screen came with SyncTeX data. A failed compile leaves both as they were.
  const [linked, setLinked] = useState<boolean | null>(null);
  const [problemsOpen, setProblemsOpen] = useState(false);
  const [logOpen, setLogOpen] = useState(false);
  const [histOpen, setHistOpen] = useState(false);
  const [versions, setVersions] = useState<TexVersion[] | null>(null);
  const [picked, setPicked] = useState<{ id: string; time: number; content: string } | null>(null);

  // Compile bookkeeping lives in refs so the editor's key bindings and timers always see the latest.
  const busyRef = useRef(false);
  const queued = useRef<null | "auto" | "manual">(null);
  const timer = useRef(0);
  const autoRef = useRef(auto);
  autoRef.current = auto;
  // The text a running compile started from, and every edit made since, so its
  // problems land on the right lines even if you kept typing.
  const since = useRef<{ start: Text; changes: ChangeSet } | null>(null);
  // Problems from a rebuild that replaced the whole text, shown once the editor is rebuilt.
  const pendingProblems = useRef<TexResult | null>(null);

  const reread = () => readResumes(person).then(setResumes, () => setResumes((r) => r ?? null));
  useEffect(() => { reread(); }, [person]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (!name) return;
    setContent(undefined); setRes(null); setMark(null); setLinked(null); setVersions(null); setHistOpen(false); setProblemsOpen(false);
    latexNow<{ content: string | null; pdf: string | null }>(person, { action: "read", name })
      .then((r) => { setContent(r.content); setPdf(r.pdf); setStamp(Date.now()); })
      .catch((e) => { setContent(null); fail("Could not open the resume", e); });
  }, [person, name]);

  useEffect(() => () => { clearTimeout(timer.current); clearTimeout(scanTimer.current); }, []);

  // An update closes the app. Text typed since the last compile is saved with one more.
  const dirtyRef = useRef(dirty);
  dirtyRef.current = dirty;
  useEffect(() => beforeUpdate(async () => {
    if (dirtyRef.current && view.current) await latexNow(person, { action: "compile", name, content: view.current.state.doc.toString(), auto: true });
  }), [person, name]);

  /** Mark a result's errors and warnings on their lines. */
  function showProblems(r: TexResult) {
    const v = view.current;
    if (!v) return;
    const base = since.current?.start ?? v.state.doc;
    const moved = since.current?.changes;
    const list: Diagnostic[] = [];
    const add = (items: TexProblem[] | undefined, severity: "error" | "warning") => {
      for (const p of items ?? []) {
        if (!p.line || p.line > base.lines) continue;
        let { from, to } = problemRange(base, p);
        if (moved) { from = moved.mapPos(from, 1); to = Math.max(from, moved.mapPos(to, -1)); }
        list.push({ from, to, severity, source: "pdfLaTeX", message: p.context ? `${p.msg}\n${p.context}` : p.msg });
      }
    };
    add(r.errors, "error");
    add(r.warnings, "warning");
    v.dispatch(setDiagnostics(v.state, list));
  }

  async function compile({ auto: isAuto = false } = {}) {
    const v = view.current;
    if (!v) return;
    clearTimeout(timer.current);
    if (busyRef.current) { queued.current = !isAuto || queued.current === "manual" ? "manual" : "auto"; return; }
    busyRef.current = true;
    setBusy(true); setBusyAuto(isAuto);
    since.current = { start: v.state.doc, changes: ChangeSet.empty(v.state.doc.length) };
    try {
      const r = await latexNow<TexResult>(person, { action: "compile", name, content: v.state.doc.toString(), auto: isAuto });
      if (r.ok && r.ms > 0) localStorage.setItem(COMPILE_MS_KEY, String(r.ms));
      setRes(r);
      if (since.current?.changes.empty) setDirty(false);
      if (r.ok) { setPdf(r.pdf); setStamp(Date.now()); setLinked(r.synctex ?? null); }
      if (r.ok && !r.warnings?.length) setProblemsOpen(false);
      showProblems(r);
      if (!r.ok && !isAuto) {
        setProblemsOpen(true);
        notify({ type: "error", title: r.factBlocked ? "The fact check stopped this resume" : "pdfLaTeX found a problem", desc: r.errors[0] ? `${r.errors[0].line ? `Line ${r.errors[0].line}: ` : ""}${r.errors[0].msg}` : "See the log below.", actions: fixAction(r) });
      }
    } catch (e) { if (!isAuto) fail("Could not compile", e); }
    finally {
      busyRef.current = false;
      since.current = null;
      setBusy(false);
      const next = queued.current;
      queued.current = null;
      if (next) compileRef.current({ auto: next === "auto" });
    }
  }
  const compileRef = useRef(compile);
  compileRef.current = compile;

  const scheduleAuto = () => {
    clearTimeout(timer.current);
    timer.current = window.setTimeout(() => compileRef.current({ auto: true }), AUTO_DELAY_MS);
  };
  const toggleAuto = () => {
    const on = !auto;
    setAuto(on);
    localStorage.setItem(AUTO_KEY, on ? "1" : "0");
    if (!on) clearTimeout(timer.current);
    else if (dirty) scheduleAuto();
  };

  /** Put the cursor on a line, select it and bring it to the middle of the editor. */
  const goLine = (line: number) => {
    const v = view.current;
    if (!v) return;
    const ln = v.state.doc.line(Math.min(Math.max(1, line), v.state.doc.lines));
    v.dispatch({ selection: { anchor: ln.from, head: ln.to }, effects: EditorView.scrollIntoView(ln.from, { y: "center" }) });
    v.focus();
  };

  /** Source -> PDF: the cursor's line, marked in the preview. */
  const showInPdf = async () => {
    const v = view.current;
    if (!v || !pdf) return;
    const line = v.state.doc.lineAt(v.state.selection.main.head).number;
    try {
      const spot = await latexNow<SyncSpot | null>(person, { action: "sync-view", name, line });
      if (spot) setMark({ ...spot, key: Date.now() });
      else info("That line doesn't show in the PDF", "It may be a setting or a comment. Try a line with text.");
    } catch (e) { info("Can't find it in the PDF yet", e instanceof Error ? e.message : String(e)); }
  };
  const showInPdfRef = useRef(showInPdf);
  showInPdfRef.current = showInPdf;

  /** PDF -> source: the very letter that was double-clicked, or its line when the word isn't in the source. */
  const pickInPdf = async ({ word, ...p }: { page: number; x: number; y: number; word: PageWord | null }) => {
    try {
      const hit = await latexNow<{ line: number } | null>(person, { action: "sync-edit", name, ...p });
      const v = view.current;
      if (!v) return;
      if (look.view === "pdf") setLook({ view: "both" });
      const spot = word && findWord(v.state.doc.toString(), word, hit?.line);
      if (!spot) { if (hit) goLine(hit.line); return; }
      // The cursor goes between the same two letters, and the word lights up for a moment.
      v.dispatch({ selection: { anchor: spot.cursor }, effects: [EditorView.scrollIntoView(spot.cursor, { y: "center" }), lightUp.of(spot)] });
      v.focus();
      clearTimeout(litTimer.current);
      litTimer.current = window.setTimeout(() => { if (view.current === v) v.dispatch({ effects: lightUp.of(null) }); }, 1800);
    } catch (e) { info("Can't find that spot in the source yet", e instanceof Error ? e.message : String(e)); }
  };

  // Build the editor once the text is known.
  useEffect(() => {
    if (content == null || !host.current) return;
    const v = new EditorView({
      doc: content,
      parent: host.current,
      extensions: [
        basicSetup, tex, tex.data.of({ autocomplete: texCompletions }), colours, theme, lit, EditorView.lineWrapping, lintGutter(),
        Prec.high(keymap.of([
          { key: "Mod-s", preventDefault: true, run: () => { compileRef.current({ auto: false }); return true; } },
          { key: "Mod-j", preventDefault: true, run: () => { showInPdfRef.current(); return true; } },
          { key: "Mod-b", preventDefault: true, run: wrap("textbf") }, { key: "Mod-i", preventDefault: true, run: wrap("textit") }, { key: "Mod-u", preventDefault: true, run: wrap("underline") },
          { key: "Mod-Shift-k", preventDefault: true, run: link },
        ])),
        EditorView.updateListener.of((u) => {
          if (!u.docChanged) return;
          if (since.current) since.current.changes = since.current.changes.compose(u.changes);
          setDirty(true);
          clearTimeout(scanTimer.current);
          scanTimer.current = window.setTimeout(() => scan(u.view.state.doc), 400);
          if (autoRef.current) scheduleAuto();
        }),
      ],
    });
    view.current = v;
    scan(v.state.doc);
    if (pendingProblems.current) { showProblems(pendingProblems.current); pendingProblems.current = null; }
    return () => { v.destroy(); view.current = null; };
  }, [content]); // eslint-disable-line react-hooks/exhaustive-deps

  // A rebuild or AI run replaced the whole file: show its result.
  const took = (r: TexResult) => {
    setRes(r);
    // Same text as before: the editor isn't rebuilt, so mark the problems now.
    if (r.tex && r.tex !== content) { pendingProblems.current = r; setContent(r.tex); setDirty(false); } else showProblems(r);
    if (r.ok) { setPdf(r.pdf); setStamp(Date.now()); setLinked(r.synctex ?? null); }
  };

  // What fixes a failed compile: the main resume and a job's resume are made again from
  // their content by code (always valid LaTeX, facts from your resume). An older one with no
  // content kept goes to the AI.
  const rebuild = (): Promise<TexResult | null> => once(person, isMain ? name : reportNum(job!)!, () => task<TexResult>({
    again: rebuild,
    title: `Making ${name}.pdf again`, typical: isMain ? 120 : 20, failTitle: "Could not make the resume again",
    work: async (step, onCancel) => {
      // It keeps its template. One from before templates could be chosen has the Classic one.
      const now = (resumes ?? await readResumes(person)).items.find((i) => i.name === name);
      let template = now?.type === "LaTeX" ? now.template ?? "classic" : undefined;
      if (!template) {
        const t = await readTemplates(person);
        template = (t.templates.find((x) => x.id === t.default && x.type === "LaTeX") ?? t.templates.find((x) => x.type === "LaTeX"))?.id;
      }
      const h = await latex<TexResult>(person, isMain ? { action: "write", source: { kind: "cv", cli: cliId() }, name, template }
        : { action: "tailored", report: reportNum(job!), name, template }, (e) => { if (e.type === "status") step(e.label); });
      onCancel(h.cancel);
      return h.done;
    },
    done: finished,
  }));
  const aiFix = (fix: TexResult) => task<TexResult>({
    title: "Fixing the LaTeX", typical: 120, failTitle: "Could not fix the LaTeX",
    work: async (step, onCancel) => {
      const errors = fix.errors.map((e) => `${e.line ? `line ${e.line}: ` : ""}${e.msg}`).join("\n") || fix.log.slice(-2000);
      const h = await latex<TexResult>(person, {
        action: "write", name, source: { kind: "html", file: html, cli: cliId() }, fix: { tex: view.current?.state.doc.toString() ?? "", errors },
      }, (e) => { if (e.type === "status") step(e.label); });
      onCancel(h.cancel);
      return h.done;
    },
    done: finished,
  });
  function finished(r: TexResult) {
    // One in the archive is never replaced: the new one has a name of its own, so open that.
    // When it failed there is no new one, and its text must not end up in the archived one.
    if (!r.name || r.name === name) took(r);
    else if (r.ok && file) go({ name: "editor", file: r.name });
    reread();
    if (r.ok) return { title: `${r.name || name}.pdf is ready`, desc: `Compiled with pdfLaTeX in ${(r.ms / 1000).toFixed(1)} s.`, actions: [{ label: "Open PDF", primary: true, run: () => r.pdf && openPdf(r.pdf, `${r.name || name}.pdf`) }] };
    notify({ type: "error", title: "The LaTeX still has a problem", desc: r.errors[0]?.msg, actions: fixAction(r) });
    return null;
  }
  const fixAction = (r: TexResult) =>
    canRebuild && (isMain || r.factBlocked || !html) ? [{ label: isMain ? "Rebuild from my resume" : "Rebuild from the job's content", primary: true, run: () => rebuild() }]
    : html ? [{ label: "Let the AI fix it", primary: true, run: () => aiFix(r) }]
    : [];

  /* ----- History ----- */
  // Escape or a click elsewhere closes the History panel.
  useEffect(() => {
    if (!histOpen) return;
    const key = (e: KeyboardEvent) => { if (e.key === "Escape") setHistOpen(false); };
    const down = (e: MouseEvent) => { if (!(e.target as HTMLElement).closest(".ed-hist-wrap")) setHistOpen(false); };
    window.addEventListener("keydown", key);
    window.addEventListener("mousedown", down);
    return () => { window.removeEventListener("keydown", key); window.removeEventListener("mousedown", down); };
  }, [histOpen]);
  const toggleHistory = async () => {
    if (histOpen) { setHistOpen(false); return; }
    setHistOpen(true); setPicked(null); setVersions(null);
    try { setVersions(await latexNow<TexVersion[]>(person, { action: "versions", name })); }
    catch (e) { setVersions([]); fail("Could not list the saved versions", e); }
  };
  const pick = async (ver: TexVersion) => {
    try {
      const r = await latexNow<{ id: string; content: string }>(person, { action: "version", name, id: ver.id });
      setPicked({ id: ver.id, time: ver.time, content: r.content });
    } catch (e) { fail("Could not open that version", e); }
  };
  const nameIt = async (id: string, label: string) => {
    try { setVersions(await latexNow<TexVersion[]>(person, { action: "version-name", name, id, label })); } catch (e) { fail("Could not name that version", e); }
  };
  // The old version on the left, the text now on the right, with what changed marked.
  useEffect(() => {
    if (!comparing || !picked || !mergeBox.current) return;
    const look = [EditorState.readOnly.of(true), EditorView.editable.of(false), tex, colours, theme, EditorView.lineWrapping];
    const m = new MergeView({ parent: mergeBox.current, a: { doc: picked.content, extensions: look }, b: { doc: view.current?.state.doc ?? "", extensions: look }, highlightChanges: true, gutter: true, collapseUnchanged: { margin: 2, minSize: 6 } });
    const key = (e: KeyboardEvent) => { if (e.key === "Escape") setComparing(false); };
    window.addEventListener("keydown", key);
    return () => { m.destroy(); window.removeEventListener("keydown", key); };
  }, [comparing, picked]);
  const restore = () => {
    setComparing(false);
    const v = view.current;
    if (!v || !picked) return;
    // One edit, so Ctrl+Z brings back what was there.
    v.dispatch({ changes: { from: 0, to: v.state.doc.length, insert: picked.content } });
    setHistOpen(false);
    notify({ type: "ok", title: `Restored the version saved ${when(picked.time).replace(/^(Today|Yesterday) /, (_, d: string) => `${d.toLowerCase()} at `)}`, desc: `${modKey}+Z undoes it.${autoRef.current ? "" : " Compile to update the PDF."}` });
  };
  const pickedDiff = useMemo(() => (picked && view.current ? lineDiff(view.current.state.doc.toString(), picked.content) : null), [picked]);

  // Escape or a click elsewhere closes the signs and shortcuts.
  useEffect(() => {
    if (!menu) return;
    const key = (e: KeyboardEvent) => { if (e.key === "Escape") setMenu(""); };
    const down = (e: MouseEvent) => { if (!(e.target as HTMLElement).closest(".tx-pop-wrap")) setMenu(""); };
    window.addEventListener("keydown", key); window.addEventListener("mousedown", down);
    return () => { window.removeEventListener("keydown", key); window.removeEventListener("mousedown", down); };
  }, [menu]);
  // The web view's own spell checker, in the computer's languages.
  useEffect(() => { const el = view.current?.contentDOM; if (el) { el.spellcheck = look.spell; el.setAttribute("autocorrect", "off"); } }, [look.spell, content]);
  const placePicture = async (f?: File) => {
    const v = view.current;
    if (!f || !v) return;
    try {
      const got = await addPicture(person, name, f), doc = v.state.doc.toString();
      const has = /\\usepackage(\[[^\]]*\])?\{[^}]*graphicx/.test(doc), begin = doc.indexOf("\\begin{document}"), at = v.state.selection.main;
      v.dispatch({ changes: [...(has || begin < 0 ? [] : [{ from: begin, insert: "\\usepackage{graphicx}\n" }]), { from: Math.max(at.from, begin < 0 ? 0 : begin + 16), to: Math.max(at.to, begin < 0 ? 0 : begin + 16), insert: `\n\\includegraphics[width=2.5cm]{${got}}\n` }], userEvent: "input" });
      v.focus();
    } catch (e) { fail("Could not add the picture", e); }
  };
  const act = (f: (v: EditorView) => unknown) => () => { if (view.current) f(view.current); };
  const drag = (e: React.PointerEvent<HTMLDivElement>) => {
    const bar = e.currentTarget, box = split.current!.getBoundingClientRect(), left = split.current!.querySelector(".tx-outline")?.getBoundingClientRect().width ?? 0;
    bar.setPointerCapture(e.pointerId);
    const move = (m: PointerEvent) => setLook({ split: Math.round(Math.min(75, Math.max(25, ((m.clientX - box.left - left) / (box.width - left)) * 100))) });
    const up = () => { bar.removeEventListener("pointermove", move); bar.removeEventListener("pointerup", up); };
    bar.addEventListener("pointermove", move); bar.addEventListener("pointerup", up);
  };

  const pct = useEstimatedProgress(busy, lastCompileMs());
  const warnCount = res?.warnings?.length ?? 0;
  const canSync = !!pdf && content != null && linked !== false;

  const status = useMemo(() => {
    const later = dirty ? (auto ? " · compiling after you pause" : " · changes not compiled yet") : "";
    if (busy) return <span className="row" style={{ gap: 6 }}><ProgressRing value={pct} size={14} /> Compiling with pdfLaTeX… {pct}%</span>;
    if (!res) return <span>{pdf ? <><span className="okdot" />Ready</> : "Not compiled yet"}{later}</span>;
    if (res.ok) return (
      <span>
        <span className="okdot" />Compiled in {(res.ms / 1000).toFixed(1)} s{res.pages ? ` · ${res.pages} ${res.pages === 1 ? "page" : "pages"}` : ""} · no errors
        {warnCount > 0 && <> · <button className="linkish warn" onClick={() => setProblemsOpen(true)}>{warnCount} {warnCount === 1 ? "warning" : "warnings"}</button></>}
        {res.factWarning && <> · <span title={res.factWarning} style={{ color: "var(--warn)" }}>fact check warning</span></>}
        {later}
      </span>
    );
    const first = res.errors[0];
    return (
      <button className="linkish bad" onClick={() => { setProblemsOpen(true); if (first?.line) goLine(first.line); }}>
        {res.errors.length} {res.errors.length === 1 ? "problem" : "problems"}: {first?.line ? `line ${first.line}, ` : ""}{first?.msg ?? "see the log"}
      </button>
    );
  }, [busy, res, pdf, dirty, pct, auto, warnCount]); // eslint-disable-line react-hooks/exhaustive-deps

  const problems = res ? [...res.errors.map((p) => ({ ...p, sev: "error" as const })), ...(res.warnings ?? []).map((p) => ({ ...p, sev: "warning" as const }))] : [];

  return (
    <div className="page full on" style={{ position: "relative" }}>
      <div className="ed-bar">
        <button className="btn ghost" onClick={() => go({ name: "shelf" })}><Icon name="left" size="sm" />Shelf</button>
        {/* What was typed is saved first: the new name is given to what is on disk. */}
        {isMain || !item ? <b style={{ whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{label}</b>
          : <button className="ed-name" title="Rename" onClick={() => { if (dirty) compileRef.current({ auto: true }); setNaming(true); }}><span>{label}</span><Icon name="pen" size="sm" /></button>}
        <RenameResume name={naming ? name : null} onClose={() => setNaming(false)} onDone={(to) => { setNaming(false); reread(); go({ name: "editor", file: to }); }} />
        <div style={{ flex: 1 }} />
        {content != null && canRebuild && <button className="btn ghost" onClick={() => rebuild()} aria-label="Rebuild"
          title={isMain ? "Make it again from your profile, in the same template. Edits made here are not kept." : "Lay the job's words out again in the same template, with no AI. Edits made here are not kept."}><Icon name="refresh" size="sm" /><span className="lbl">Rebuild</span></button>}
        {content != null && (
          <div className="ed-hist-wrap">
            <button className="btn ghost" onClick={toggleHistory} aria-expanded={histOpen} title="Versions saved by earlier compiles" aria-label="History"><Icon name="history" size="sm" /><span className="lbl">History</span></button>
            {histOpen && (
              <div className="ed-hist" role="dialog" aria-label="Saved versions">
                <div className="ed-hist-head"><b>Saved versions</b><span className="small">One is saved each time it compiles without errors.</span></div>
                {versions === null ? <div style={{ padding: 14 }}><div className="sk" /></div>
                  : versions.length === 0 ? <div className="small" style={{ padding: 14 }}>No versions yet. The first is saved after the next successful compile.</div>
                  : (
                    <ul className="ed-hist-list">
                      {versions.map((ver) => (
                        <li key={ver.id}>
                          <button className={picked?.id === ver.id ? "on" : ""} onClick={() => pick(ver)}>
                            <span>{ver.name ? <><b>{ver.name}</b><br /><span className="small">{when(ver.time)}</span></> : when(ver.time)}</span><span className="small">{ver.lines} lines</span>
                          </button>
                        </li>
                      ))}
                    </ul>
                  )}
                {picked && pickedDiff && (
                  <div className="ed-hist-foot">
                    <span className="small">
                      {pickedDiff.added === 0 && pickedDiff.removed === 0 ? "Same as the text now." : <>Compared with now: <span style={{ color: "var(--ok)" }}>+{pickedDiff.added}</span> <span style={{ color: "var(--bad)" }}>−{pickedDiff.removed}</span> lines</>}
                    </span>
                    <input className="input ed-vname" key={picked.id} aria-label="Name this version" placeholder="Name it" maxLength={60} defaultValue={versions?.find((x) => x.id === picked.id)?.name ?? ""} onKeyDown={(e) => { if (e.key === "Enter") e.currentTarget.blur(); }} onBlur={(e) => { if (e.target.value.trim() !== (versions?.find((x) => x.id === picked.id)?.name ?? "")) nameIt(picked.id, e.target.value); }} />
                    <button className="btn" onClick={() => { setHistOpen(false); setComparing(true); }}>Compare</button>
                    <button className="btn primary" disabled={pickedDiff.added === 0 && pickedDiff.removed === 0} onClick={restore}>Restore</button>
                  </div>
                )}
              </div>
            )}
          </div>
        )}
        {canSync && <button className="btn ghost" onClick={showInPdf} title={`Show the cursor's line in the PDF (${modKey}+J). Double-click a word in the PDF to go the other way.`} aria-label="Find in PDF"><Icon name="target" size="sm" /><span className="lbl">Find in PDF</span></button>}
        {pdf && <button className="btn" onClick={() => openPdf(pdf, `${name}.pdf`)} title="Open the PDF in the reader"><Icon name="eye" size="sm" />PDF</button>}
        {pdf && <button className="btn ghost" title="Show in folder" onClick={() => revealItemInDir(pdf)}><Icon name="folder" size="sm" /></button>}
        <button className={`btn ghost ed-auto${auto ? " on" : ""}`} onClick={toggleAuto} aria-pressed={auto} disabled={content == null}
          title={auto ? "Compiling by itself 1.5 s after you stop typing. Click to switch off." : "Click to compile by itself 1.5 s after you stop typing."}>
          <span className="ed-switch" aria-hidden="true" />Auto
        </button>
        <button className="btn primary" disabled={content == null || busy} onClick={() => compile()} style={{ minWidth: 150 }}>
          {busy || pct === 100
            ? <><ProgressRing value={pct} size={16} />{pct === 100 ? "Done" : `Compiling ${pct}%`}</>
            : <><Icon name="play" size="sm" />Compile<span className="kbd" style={{ background: "transparent", color: "inherit", borderColor: "rgba(255,255,255,.35)" }}>{modKey} S</span></>}
        </button>
      </div>
      {content != null && (
        <div className="tx-bar" role="toolbar" aria-label="Writing tools">
          <button className={look.outline ? "on" : ""} aria-pressed={look.outline} title="Sections of this file" onClick={() => setLook({ outline: !look.outline })}><Icon name="list" size="sm" />Outline</button>
          <i />
          <button title={`Undo (${modKey} Z)`} aria-label="Undo" onClick={act(undo)}>↶</button>
          <button title={`Redo (${modKey} Y)`} aria-label="Redo" onClick={act(redo)}>↷</button>
          <i />
          <div className="tx-pop-wrap">
            <button title="Add an entry" aria-expanded={menu === "add"} onClick={() => setMenu(menu === "add" ? "" : "add")}><Icon name="plus" size="sm" />Add</button>
            {menu === "add" && <div className="tx-pop tx-menu">{ENTRIES.map(([l], i) => <button key={l} onClick={() => { setMenu(""); act(addEntry(i))(); }}>{l}</button>)}<button onClick={() => { setMenu(""); pictures.current?.click(); }}>Picture…</button></div>}
            <input ref={pictures} type="file" accept=".png,.jpg,.jpeg,.pdf" hidden onChange={(e) => { placePicture(e.target.files?.[0]); e.target.value = ""; }} />
          </div>
          <button title="Heading" onClick={act(heading)}>Heading</button>
          <button title={`Bold (${modKey} B)`} aria-label="Bold" onClick={act(wrap("textbf"))}><b>B</b></button>
          <button title={`Italic (${modKey} I)`} aria-label="Italic" onClick={act(wrap("textit"))}><em>I</em></button>
          <button title={`Underline (${modKey} U)`} aria-label="Underline" onClick={act(wrap("underline"))}><u>U</u></button>
          <button title={`Link (${modKey} Shift K)`} aria-label="Link" onClick={act(link)}><Icon name="link" size="sm" /></button>
          <button title="Bullet list" onClick={act(list("itemize"))}>• List</button>
          <button title="Numbered list" onClick={act(list("enumerate"))}>1. List</button>
          <div className="tx-pop-wrap">
            <button title="Signs and symbols" aria-label="Symbols" aria-expanded={menu === "signs"} onClick={() => setMenu(menu === "signs" ? "" : "signs")}>Ω</button>
            {menu === "signs" && <div className="tx-pop tx-signs">{SIGNS.map(([s, code]) => <button key={s} title={code} onClick={() => { act(insert(code))(); setMenu(""); }}>{s}</button>)}</div>}
          </div>
          <button title={`Find and replace (${modKey} F)`} aria-label="Find and replace" onClick={act(openSearchPanel)}><Icon name="find" size="sm" /></button>
          <span style={{ flex: 1 }} />
          <button className={look.spell ? "on" : ""} aria-pressed={look.spell} title="Check spelling" onClick={() => setLook({ spell: !look.spell })}>Spelling</button>
          <button title="Smaller text" aria-label="Smaller text" onClick={() => setLook({ size: Math.max(10, look.size - 1) })}>A−</button>
          <button title="Larger text" aria-label="Larger text" onClick={() => setLook({ size: Math.min(24, look.size + 1) })}>A+</button>
          <i />
          {([["code", "Code"], ["both", "Both"], ["pdf", "PDF"]] as const).map(([id, l]) => <button key={id} className={look.view === id ? "on" : ""} aria-pressed={look.view === id} title={id === "both" ? "Code and PDF side by side" : `Only the ${l === "PDF" ? "PDF" : "code"}`} onClick={() => setLook({ view: id })}>{l}</button>)}
          <div className="tx-pop-wrap">
            <button title="Keyboard shortcuts" aria-expanded={menu === "keys"} onClick={() => setMenu(menu === "keys" ? "" : "keys")}>Keys</button>
            {menu === "keys" && (
              <div className="tx-pop tx-keys" role="dialog" aria-label="Keyboard shortcuts">
                {[["S", "Compile"], ["J", "Show this line in the PDF"], ["B", "Bold"], ["I", "Italic"], ["U", "Underline"], ["Shift K", "Link"], ["F", "Find and replace"], ["/", "Turn lines into comments"], ["Z", "Undo"], ["Space", "Suggestions"]].map(([k, l]) => <div key={k}><span>{l}</span><span className="kbd">{modKey} {k}</span></div>)}
                <p className="small">Double-click a word in the PDF to go to it here. Type \\ to get suggestions.</p>
              </div>
            )}
          </div>
        </div>
      )}
      {comparing && picked && (
        <div className="ed-compare" role="dialog" aria-label="Compare versions">
          <div className="ed-compare-head"><b>{versions?.find((x) => x.id === picked.id)?.name ?? when(picked.time)}</b><b>Now</b>
            <span className="row" style={{ gap: 8 }}><button className="btn primary" onClick={restore}>Restore the old one</button><button className="btn" onClick={() => setComparing(false)}>Close</button></span></div>
          <div ref={mergeBox} className="ed-compare-body" />
        </div>
      )}
      <div ref={split} className="ed" style={{ gridTemplateColumns: `${look.outline && content != null && look.view !== "pdf" ? "190px " : ""}${look.view === "both" ? `minmax(0, ${look.split}fr) 6px minmax(0, ${100 - look.split}fr)` : "minmax(0, 1fr)"}`, ["--ed-size" as string]: `${look.size}px` }}>
        {look.outline && content != null && look.view !== "pdf" && (
          <nav className="tx-outline" aria-label="Outline">
            {heads.length ? heads.map((h) => <button key={h.line} style={{ paddingLeft: 10 + (h.level > 1 ? h.level - 1 : 0) * 14 }} onClick={() => goLine(h.line)}>{h.title}</button>) : <p className="small">Headings you add with \\section show here.</p>}
          </nav>
        )}
        <div style={{ minHeight: 0, overflow: "hidden", background: "var(--surface)", display: look.view === "pdf" ? "none" : undefined }}>
          {content === undefined ? <div style={{ padding: 20 }}><div className="sk" /></div> :
            content === null ? (
              <div className="empty-state" style={{ padding: 40 }}>
                <div className="badge b-brand"><Icon name="code" size="lg" /></div>
                {isMain ? <>
                  <h2>{item ? "Your main resume is a web page now" : "No main resume yet"}</h2>
                  <p className="small" style={{ maxWidth: 360 }}>{item ? "Make it with a LaTeX template to edit it here." : "The AI lays out what is in your profile, adding nothing, and pdfLaTeX compiles it."} It saves as {name}.pdf.</p>
                  <button className="btn primary" onClick={() => rebuild()}><Icon name="zap" size="sm" />{item ? "Make it in LaTeX" : "Write the LaTeX"}</button>
                </> : <>
                  <h2>This resume has no LaTeX code</h2>
                  <p className="small" style={{ maxWidth: 360 }}>It was made with a web page template, or not made yet. Choose a LaTeX template on the job's page to edit it here.</p>
                  {(app ?? job) && <button className="btn primary" onClick={() => go({ name: "job", n: (app ?? job)!.n })}>Open the job</button>}
                </>}
              </div>
            ) : <div ref={host} style={{ height: "100%" }} />}
        </div>
        {look.view === "both" && <div className="tx-split" role="separator" aria-orientation="vertical" title="Drag to share the space. Double-click for half and half." onPointerDown={drag} onDoubleClick={() => setLook({ split: 50 })} />}
        <div className="preview" style={{ padding: 0, position: "relative", display: look.view === "code" ? "none" : undefined }}>
          {/* Compiles that run while you type keep the PDF in view; the small ring in the status bar shows them. */}
          {busy && (!busyAuto || !pdf) && (
            <div className="ed-compiling" aria-live="polite">
              <ProgressRing value={pct} size={84} stroke={6} showLabel className="big" />
              <div className="small">Compiling with pdfLaTeX…</div>
            </div>
          )}
          {pdf ? <PdfView src={convertFileSrc(pdf)} stamp={stamp} mark={mark} onPick={canSync ? pickInPdf : undefined} />
            : <div className="small" style={{ alignSelf: "center" }}>The PDF shows here after you compile.</div>}
        </div>
      </div>
      {problemsOpen && res && (problems.length > 0 || res.log) && (
        <div className="ed-problems">
          <div className="ed-problems-head">
            <b>{res.errors.length ? `${res.errors.length} ${res.errors.length === 1 ? "error" : "errors"}` : "No errors"}{warnCount ? `, ${warnCount} ${warnCount === 1 ? "warning" : "warnings"}` : ""}</b>
            {!res.ok && pdf && <span className="small">The PDF shows the last version that compiled.</span>}
            <div style={{ flex: 1 }} />
            {res.log && <button className="btn ghost" onClick={() => setLogOpen((o) => !o)}>{logOpen ? "Hide the log" : "Full log"}</button>}
            <button className="btn ghost" aria-label="Close" onClick={() => setProblemsOpen(false)}><Icon name="x" size="sm" /></button>
          </div>
          <ul className="ed-problems-list">
            {problems.map((p, i) => (
              <li key={i}>
                <button className={p.sev} disabled={!p.line} onClick={() => p.line && goLine(p.line)}>
                  <span className="sev" aria-label={p.sev} />
                  <span className="where">{p.line ? `Line ${p.line}` : "File"}</span>
                  <span className="msg">{p.msg}{p.context && <code>{p.context}</code>}</span>
                </button>
              </li>
            ))}
          </ul>
          {logOpen && <pre className="log" style={{ margin: 0, padding: "0 14px 10px" }}>{res.log.slice(-6000)}</pre>}
        </div>
      )}
      <div className="ed-status">{status}{content != null && <select className="tx-compiler" aria-label="LaTeX compiler" title="Which LaTeX makes the PDF. The built-in templates are made for pdfLaTeX. The first LuaLaTeX run can take a few minutes, while it looks through your fonts." value={compiler} onChange={(e) => act(setCompiler(e.target.value as Compiler))()}>{Object.entries(COMPILERS).map(([id, l]) => <option key={id} value={id}>{l}</option>)}</select>}{content != null && <span>{words} words</span>}<span className="row" style={{ gap: 6 }}><Icon name="doc" size="sm" />{name}.pdf</span></div>
    </div>
  );
}
