// Reads a pdfTeX log: the errors and warnings the editor marks on its lines, and the
// page count. Expects the log written with a long max_print_line, so paths and
// messages are not wrapped at 79 columns.

/** "! message" followed (a few lines later) by "l.<line> <context>". */
export function texErrors(log) {
  const out = [];
  const lines = log.split(/\r?\n/);
  for (let i = 0; i < lines.length; i++) {
    if (!lines[i].startsWith("!")) continue;
    let line = null;
    let context = "";
    // The first context line ends with the command TeX was running when it stopped,
    // e.g. "<argument> ...APBIE Board}{96.1\% \textbyar". Inside a macro's argument the
    // "l.<n>" line shows the whole source line, so this is the only exact pointer.
    const token = /(\\[A-Za-z@]+)\s*$/.exec(lines[i + 1] ?? "")?.[1];
    for (let j = i + 1; j < Math.min(i + 14, lines.length); j++) {
      if (lines[j].startsWith("!")) break;
      const m = /^l\.(\d+)\s?(.*)$/.exec(lines[j]);
      if (m) { line = Number(m[1]); context = m[2].trim(); break; }
    }
    const msg = lines[i].replace(/^!\s*/, "").trim();
    // TeX's own closing lines repeat the first error; they carry no new information.
    if (/^ ==> Fatal error occurred|^Emergency stop\.?$/.test(msg) && out.length) continue;
    out.push({ line, msg: msg.slice(0, 200), ...(context ? { context: context.slice(0, 120) } : {}), ...(token ? { token } : {}) });
  }
  return out.slice(0, 12);
}

/**
 * Warnings worth seeing next to the source: text running into the margin (overfull
 * boxes), and LaTeX or package warnings that name an input line.
 */
export function texWarnings(log) {
  const out = [];
  const seen = new Set();
  const add = (line, msg) => {
    const key = `${line}:${msg}`;
    if (seen.has(key)) return;
    seen.add(key);
    out.push({ line, msg: msg.slice(0, 200) });
  };
  for (const raw of log.split(/\r?\n/)) {
    const over = /^Overfull \\hbox \(([\d.]+)pt too wide\) (?:in paragraph|detected) at lines? (\d+)/.exec(raw);
    // Under 1pt nobody can see it.
    if (over && Number(over[1]) >= 1) { add(Number(over[2]), `Text runs ${Math.round(Number(over[1]))}pt into the right margin`); continue; }
    const warn = /^(?:LaTeX|Package \S+|Class \S+) Warning: (.*?) on input line (\d+)\.?$/.exec(raw);
    if (warn) add(Number(warn[2]), warn[1]);
  }
  return out.slice(0, 20);
}

/** Pages in the PDF, from "Output written on ... (2 pages, 51234 bytes)." */
export function texPages(log) {
  const m = /Output written on [\s\S]*?\((\d+) pages?,/.exec(log);
  return m ? Number(m[1]) : null;
}

/** pdfTeX asks for another pass when labels, outlines or references moved. */
export const needsRerun = (log) => /Rerun to get|Label\(s\) may have changed|Rerun LaTeX/i.test(log);
