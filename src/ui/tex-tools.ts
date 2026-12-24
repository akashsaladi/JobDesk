// What helps while writing LaTeX: suggestions, the outline, and the buttons above the text.
import { EditorView, Decoration, type DecorationSet } from "@codemirror/view";
import { EditorSelection, StateEffect, StateField, type Text } from "@codemirror/state";
import { snippetCompletion, type Completion, type CompletionContext, type CompletionResult } from "@codemirror/autocomplete";
import { wordsOf } from "./tex-words";

/* ===== Suggestions ===== */
const c = (label: string, detail: string, snippet?: string): Completion => (snippet ? snippetCompletion(snippet, { label, detail, type: "function" }) : { label, detail, type: "keyword" });
const COMMANDS: Completion[] = [
  c("\\textbf", "bold", "\\textbf{${text}}"), c("\\textit", "italic", "\\textit{${text}}"), c("\\underline", "underline", "\\underline{${text}}"), c("\\emph", "emphasis", "\\emph{${text}}"),
  c("\\textsc", "small capitals", "\\textsc{${text}}"), c("\\texttt", "code letters", "\\texttt{${text}}"),
  c("\\section", "heading", "\\section{${title}}"), c("\\subsection", "smaller heading", "\\subsection{${title}}"), c("\\subsubsection", "smallest heading", "\\subsubsection{${title}}"),
  c("\\item", "point in a list", "\\item ${text}"), c("\\href", "link with text", "\\href{${https://}}{${text}}"), c("\\url", "link", "\\url{${https://}}"),
  c("\\begin", "start a block", "\\begin{${itemize}}\n\t${}\n\\end{${itemize}}"), c("\\vspace", "space down", "\\vspace{${4pt}}"), c("\\hspace", "space across", "\\hspace{${4pt}}"),
  c("\\hfill", "push to the right"), c("\\newpage", "start a new page"), c("\\noindent", "no indent"), c("\\centering", "centre what follows"), c("\\quad", "wide space"), c("\\enspace", "small space"),
  c("\\small", "smaller letters"), c("\\footnotesize", "small letters"), c("\\large", "larger letters"), c("\\Large", "large letters"), c("\\LARGE", "very large letters"), c("\\normalsize", "usual size"),
  c("\\bfseries", "bold from here"), c("\\itshape", "italic from here"), c("\\par", "end the paragraph"), c("\\\\", "new line"),
  c("\\textcolor", "coloured text", "\\textcolor{${blue}}{${text}}"), c("\\footnote", "footnote", "\\footnote{${text}}"), c("\\includegraphics", "picture", "\\includegraphics[width=${0.5}\\linewidth]{${file}}"),
  c("\\newcommand", "your own command", "\\newcommand{\\${name}}{${text}}"), c("\\usepackage", "add a package", "\\usepackage{${name}}"),
  c("\\textbar", "|"), c("\\textbullet", "bullet"), c("\\ldots", "..."), c("\\textasciitilde", "~"), c("\\textbackslash", "backslash"),
];
const BLOCKS = ["itemize", "enumerate", "description", "tabular", "tabularx", "center", "flushleft", "flushright", "minipage", "table", "figure", "quote", "verbatim", "equation", "align"];

/** Commands after a backslash, block names after \begin{, and the file's own commands. */
export function texCompletions(ctx: CompletionContext): CompletionResult | null {
  const block = ctx.matchBefore(/\\(?:begin|end)\{[A-Za-z*]*/);
  if (block) return { from: block.from + block.text.indexOf("{") + 1, options: BLOCKS.map((label) => ({ label, type: "type" })), validFor: /^[A-Za-z*]*$/ };
  const cmd = ctx.matchBefore(/\\[A-Za-z]*/);
  if (!cmd) return null;
  const own = [...ctx.state.doc.toString().matchAll(/\\(?:re)?newcommand\*?\{?(\\[A-Za-z]+)\}?(?:\[(\d)\])?/g)]
    .map((m) => { const n = Number(m[2] ?? 0); return c(m[1], "from this file", n ? m[1] + Array.from({ length: n }, (_, i) => `{\${${i + 1}}}`).join("") : undefined); });
  return { from: cmd.from, options: [...own, ...COMMANDS], validFor: /^\\[A-Za-z]*$/ };
}

/* ===== Which LaTeX compiles it ===== */
export const COMPILERS = { pdflatex: "pdfLaTeX", xelatex: "XeLaTeX", lualatex: "LuaLaTeX" } as const;
export type Compiler = keyof typeof COMPILERS;
const PROGRAM = /^%\s*!TE?X\s+(?:TS-)?program\s*=\s*(\w+)[^\n]*\n?/im;
export const compilerOf = (tex: string): Compiler => { const c = PROGRAM.exec(tex.slice(0, 600))?.[1].toLowerCase(); return c && c in COMPILERS ? (c as Compiler) : "pdflatex"; };
/** Written at the top of the file, the way other LaTeX editors read it too. */
export const setCompiler = (c: Compiler) => (v: EditorView) => {
  const old = PROGRAM.exec(v.state.doc.sliceString(0, 600));
  v.dispatch({ changes: { from: old?.index ?? 0, to: old ? old.index + old[0].length : 0, insert: c === "pdflatex" ? "" : `% !TEX program = ${c}\n` }, userEvent: "input" });
};

/* ===== Outline and count ===== */
export type Heading = { title: string; level: number; line: number };
const LEVEL: Record<string, number> = { part: 0, chapter: 0, section: 1, subsection: 2, subsubsection: 3 };
const clean = (s: string) => s.replace(/\\[A-Za-z]+\*?/g, " ").replace(/\\(.)/g, "$1").replace(/[{}~$]/g, " ").replace(/\s+/g, " ").trim();
export function outlineOf(doc: Text): Heading[] {
  const list: Heading[] = [];
  for (let n = 1; n <= doc.lines; n++) {
    const m = /^\s*\\(part|chapter|section|subsection|subsubsection)\*?(?:\[[^\]]*\])?\{(.*)\}/.exec(doc.line(n).text);
    if (m) { const title = clean(m[2]); if (title && !title.includes("#")) list.push({ title, level: LEVEL[m[1]], line: n }); }
  }
  return list;
}
/** Words that print, about: commands and the set-up part of the file are left out. */
export function countWords(tex: string) {
  const body = (tex.split("\\begin{document}")[1] ?? tex).replace(/(?<!\\)%.*$/gm, "").replace(/\\(?:begin|end)\{[^}]*\}/g, " ").replace(/\\(?:href|url)\{[^}]*\}/g, " ").replace(/\\[A-Za-z]+\*?/g, " ");
  return wordsOf(body).length;
}

/* ===== Buttons ===== */
/** Put a command around what is selected, or take it away when it is there already. */
export const wrap = (cmd: string) => (v: EditorView) => {
  const open = `\\${cmd}{`;
  v.dispatch(v.state.update(v.state.changeByRange((r) => {
    const doc = v.state.doc, before = doc.sliceString(Math.max(0, r.from - open.length), r.from);
    if (before === open && doc.sliceString(r.to, r.to + 1) === "}") {
      const from = r.from - open.length;
      return { changes: [{ from, to: r.from }, { from: r.to, to: r.to + 1 }], range: EditorSelection.range(from, from + r.to - r.from) };
    }
    return { changes: [{ from: r.from, insert: open }, { from: r.to, insert: "}" }], range: EditorSelection.range(r.from + open.length, r.to + open.length) };
  }), { scrollIntoView: true, userEvent: "input" }));
  v.focus();
  return true;
};
/** Make a list of the selected lines, or start an empty one. */
export const list = (kind: "itemize" | "enumerate") => (v: EditorView) => {
  const { from, to } = v.state.selection.main, a = v.state.doc.lineAt(from), b = v.state.doc.lineAt(to);
  const rows = v.state.doc.sliceString(a.from, b.to).split("\n").map((l) => l.trim()).filter(Boolean);
  const text = `\\begin{${kind}}\n${(rows.length ? rows : [""]).map((l) => `  \\item ${l}`).join("\n")}\n\\end{${kind}}`;
  v.dispatch({ changes: { from: a.from, to: b.to, insert: text }, selection: { anchor: a.from + text.length - `\n\\end{${kind}}`.length }, scrollIntoView: true, userEvent: "input" });
  v.focus();
  return true;
};
export const link = (v: EditorView) => {
  const { from, to } = v.state.selection.main, text = v.state.doc.sliceString(from, to) || "text", url = "https://";
  v.dispatch({ changes: { from, to, insert: `\\href{${url}}{${text}}` }, selection: { anchor: from + 6, head: from + 6 + url.length }, scrollIntoView: true, userEvent: "input" });
  v.focus();
  return true;
};
export const heading = (v: EditorView) => {
  const ln = v.state.doc.lineAt(v.state.selection.main.head), { from, to } = v.state.selection.main;
  if (from !== to) return wrap("section")(v);
  const text = "\\section{}\n";
  v.dispatch({ changes: { from: ln.from, insert: text }, selection: { anchor: ln.from + 9 }, scrollIntoView: true, userEvent: "input" });
  v.focus();
  return true;
};
export const insert = (text: string) => (v: EditorView) => { v.dispatch(v.state.replaceSelection(text), { scrollIntoView: true }); v.focus(); return true; };
/** Signs that are awkward to type, and what LaTeX calls them. */
export const SIGNS: [string, string][] = [
  ["%", "\\%"], ["&", "\\&"], ["#", "\\#"], ["_", "\\_"], ["$", "\\$"], ["|", "\\textbar{}"], ["~", "\\textasciitilde{}"], ["•", "\\textbullet{}"], ["…", "\\ldots{}"], ["–", "--"],
  ["×", "$\\times$"], ["±", "$\\pm$"], ["≈", "$\\approx$"], ["≤", "$\\leq$"], ["≥", "$\\geq$"], ["→", "$\\rightarrow$"], ["°", "$^\\circ$"], ["µ", "$\\mu$"], ["α", "$\\alpha$"], ["β", "$\\beta$"], ["λ", "$\\lambda$"], ["π", "$\\pi$"], ["Σ", "$\\Sigma$"], ["∞", "$\\infty$"],
];

/** Ready entries for a resume. They use the file's own commands when it has the template's. */
export const ENTRIES: [string, string, string][] = [
  ["Education", "\\textbf{Degree}, College\\hfill CGPA 8.5/10\\sep 2023 -- 2027\\par\n", "\\textbf{Degree}, College \\hfill 2023 -- 2027\n\n"],
  ["Experience", "\\resumeProject{Your role}{Company\\sep City}{May 2026 -- Jul 2026}{}\n\\begin{details}\n  \\item What you did, and what came of it.\n\\end{details}\n", "\\textbf{Your role}, Company \\hfill May 2026 -- Jul 2026\n\\begin{itemize}\n  \\item What you did, and what came of it.\n\\end{itemize}\n\n"],
  ["Project", "\\resumeProject{Project name}{Python, SQL}{2026}{}\n\\begin{details}\n  \\item What it does and who uses it.\n\\end{details}\n", "\\textbf{Project name} \\emph{(Python, SQL)} \\hfill 2026\n\\begin{itemize}\n  \\item What it does and who uses it.\n\\end{itemize}\n\n"],
  ["Certificate", "\\credential{https://}{Certificate}{Who gave it}{2026}\n", "\\href{https://}{Certificate}, Who gave it \\hfill 2026\n\n"],
  ["Achievement", "\\resumePOR{Award}{What it was for}{2026}\n", "\\textbf{Award}: What it was for \\hfill 2026\n\n"],
];
/** Put an entry on a line of its own, below the cursor's line. */
export const addEntry = (i: number) => (v: EditorView) => {
  const [, ours, any] = ENTRIES[i], ln = v.state.doc.lineAt(v.state.selection.main.head), doc = v.state.doc.toString();
  const text = `${ln.text.trim() ? "\n" : ""}${/\\newcommand\{\\resumeProject\}\[4\]/.test(doc) && /\\newcommand\{\\sep\}/.test(doc) ? ours : any}`;
  v.dispatch({ changes: { from: ln.to, insert: text }, selection: { anchor: ln.to + text.length }, scrollIntoView: true, userEvent: "input" });
  v.focus();
  return true;
};

/* ===== The word a double-click in the PDF led to, lit up for a moment ===== */
export const lightUp = StateEffect.define<{ from: number; to: number } | null>();
export const lit = StateField.define<DecorationSet>({
  create: () => Decoration.none,
  update(set, tr) {
    set = set.map(tr.changes);
    for (const e of tr.effects) if (e.is(lightUp)) set = e.value ? Decoration.set([Decoration.mark({ class: "cm-found" }).range(e.value.from, e.value.to)]) : Decoration.none;
    return set;
  },
  provide: (f) => EditorView.decorations.from(f),
});
