// Viewers for things that are read rather than looked at: Word documents, Markdown,
// plain text and code, CSV / TSV tables, and web pages. All but web pages zoom.
import { useMemo } from "react";
import { openUrl } from "@tauri-apps/plugin-opener";
import { Markdown } from "../Markdown";
import { fail } from "../notify";
import { canOpenElsewhere, FailBox, Loading, useLoad, Zoomable } from "./common";
import { extOf, readBytes, readText } from "./kinds";

type Props = { path: string; stamp: number };

// Where to go for the part of a long file that isn't shown: the bar's button, if it has one.
const restOf = (path: string) =>
  canOpenElsewhere(path) ? 'Use "Open in another app" at the top to see the whole file.' : 'Use "Show in folder" at the top to find the whole file.';

// ---- Word (.docx) ----

// Links in a document can point anywhere; keep web, mail and in-document links only.
function cleanHtml(html: string) {
  const doc = new DOMParser().parseFromString(`<body>${html}</body>`, "text/html");
  doc.querySelectorAll("script, style, iframe, object, embed, link, meta, form").forEach((n) => n.remove());
  doc.querySelectorAll("*").forEach((el) => {
    for (const a of [...el.attributes]) if (/^on/i.test(a.name)) el.removeAttribute(a.name);
  });
  doc.querySelectorAll("a[href]").forEach((a) => {
    const href = a.getAttribute("href") || "";
    if (!/^(https?:|mailto:|#)/i.test(href)) a.removeAttribute("href");
  });
  doc.querySelectorAll("img").forEach((img) => {
    if (!/^data:image\//i.test(img.getAttribute("src") || "")) img.remove();
  });
  return doc.body.innerHTML;
}

function linkClick(e: React.MouseEvent<HTMLElement>) {
  const a = (e.target as HTMLElement).closest("a");
  if (!a) return;
  e.preventDefault();
  const href = a.getAttribute("href") || "";
  if (href.startsWith("#")) {
    let id = href.slice(1);
    try { id = decodeURIComponent(id); } catch { /* a stray % sign: use the name as written */ }
    e.currentTarget.querySelector(`[id="${CSS.escape(id)}"], a[name="${CSS.escape(id)}"]`)?.scrollIntoView({ block: "start" });
  } else if (/^(https?:|mailto:)/i.test(href)) {
    openUrl(href).catch((err) => fail("Could not open the link", err));
  }
}

export function DocxView({ path, stamp }: Props) {
  const { data, error } = useLoad(async () => {
    const [buf, mod] = await Promise.all([readBytes(path, stamp), import("mammoth/mammoth.browser.js")]);
    const mammoth = (mod.default ?? mod) as typeof mod.default;
    try {
      const out = await mammoth.convertToHtml({ arrayBuffer: buf }, { ignoreEmptyParagraphs: false });
      return cleanHtml(out.value);
    } catch {
      throw new Error("It doesn't look like a Word document, or it's damaged or password-protected.");
    }
  }, [path, stamp]);
  if (error) return <FailBox path={path} title="Job Desk couldn't open this document." detail={error} />;
  if (data === undefined) return <Loading what="document" />;
  return (
    <Zoomable>
      <div className="fv-page fv-docx" onClick={linkClick}>
        {data.trim() ? <div dangerouslySetInnerHTML={{ __html: data }} /> : <p className="fv-empty">This document is empty.</p>}
      </div>
    </Zoomable>
  );
}

// ---- Markdown ----

export function MarkdownView({ path, stamp }: Props) {
  const { data, error } = useLoad(() => readText(path, stamp), [path, stamp]);
  if (error) return <FailBox path={path} title="Job Desk couldn't open this file." detail={error} />;
  if (data === undefined) return <Loading />;
  return (
    <Zoomable>
      <div className="fv-sheet">{data.trim() ? <Markdown text={data} /> : <p className="fv-empty">This file is empty.</p>}</div>
    </Zoomable>
  );
}

// ---- Plain text and code ----

const TEXT_CAP = 2_000_000; // characters; beyond this the page gets sluggish

export function TextView({ path, stamp }: Props) {
  const { data, error } = useLoad(() => readText(path, stamp), [path, stamp]);
  if (error) return <FailBox path={path} title="Job Desk couldn't open this file." detail={error} />;
  if (data === undefined) return <Loading />;
  const cut = data.length > TEXT_CAP;
  const lines = data ? data.split("\n").length : 0;
  return (
    <Zoomable info={`${lines.toLocaleString()} ${lines === 1 ? "line" : "lines"}`}>
      <div className="fv-sheet fv-textsheet">
        {data ? <pre className="fv-text">{cut ? data.slice(0, TEXT_CAP) : data}</pre> : <p className="fv-empty">This file is empty.</p>}
        {cut && <p className="fv-note">Only the first {TEXT_CAP.toLocaleString()} characters are shown. {restOf(path)}</p>}
      </div>
    </Zoomable>
  );
}

// ---- CSV / TSV ----

const ROW_CAP = 5000;

/** RFC 4180-style parsing: quoted fields may hold the delimiter, quotes ("") and line breaks. */
function parseDelimited(text: string, sep: string, cap: number) {
  const rows: string[][] = [];
  let row: string[] = [], field = "", quoted = false, i = 0, more = false;
  const n = text.length;
  while (i < n) {
    const c = text[i];
    if (quoted) {
      if (c === '"') {
        if (text[i + 1] === '"') { field += '"'; i += 2; continue; }
        quoted = false; i++; continue;
      }
      field += c; i++; continue;
    }
    if (c === '"' && field === "") { quoted = true; i++; continue; }
    if (c === sep) { row.push(field); field = ""; i++; continue; }
    if (c === "\r" || c === "\n") {
      row.push(field); field = "";
      rows.push(row); row = [];
      i += c === "\r" && text[i + 1] === "\n" ? 2 : 1;
      if (rows.length > cap) { more = i < n; break; }
      continue;
    }
    field += c; i++;
  }
  if (!more && (field !== "" || row.length)) { row.push(field); rows.push(row); }
  return { rows, more };
}

// A .csv saved with a European locale often uses semicolons; go by the first line.
function guessSep(text: string, ext: string) {
  if (ext === "tsv") return "\t";
  const nl = text.search(/\r?\n/);
  const first = text.slice(0, nl < 0 ? 2000 : nl);
  const count = (ch: string) => first.split(ch).length - 1;
  return count(";") > count(",") ? ";" : count("\t") > count(",") ? "\t" : ",";
}

export function TableView({ path, stamp }: Props) {
  const { data, error } = useLoad(() => readText(path, stamp), [path, stamp]);
  const parsed = useMemo(() => {
    if (data === undefined) return null;
    const { rows, more } = parseDelimited(data, guessSep(data, extOf(path)), ROW_CAP);
    const width = rows.reduce((m, r) => Math.max(m, r.length), 0);
    // Some files (career-ops' status-log.tsv) have no header row: a first row with a
    // date or number in it is data, so show plain column numbers instead.
    const looksLikeData = (rows[0] ?? []).some((c) => /^\s*[-+]?\d/.test(c));
    if (looksLikeData) return { head: Array.from({ length: width }, (_, i) => `Column ${i + 1}`), body: rows, more, width };
    return { head: rows[0] ?? [], body: rows.slice(1), more, width };
  }, [data, path]);
  if (error) return <FailBox path={path} title="Job Desk couldn't open this table." detail={error} />;
  if (!parsed) return <Loading what="table" />;
  const { head, body, more, width } = parsed;
  if (!width) return <div className="fv-center"><span className="fv-empty">This table is empty.</span></div>;
  const cols = Array.from({ length: width }, (_, i) => i);
  return (
    <Zoomable info={`${body.length.toLocaleString()}${more ? "+" : ""} ${body.length === 1 && !more ? "row" : "rows"} · ${width} ${width === 1 ? "column" : "columns"}`}>
      <div className="fv-tablewrap">
        <table className="fv-table">
          <thead><tr><th className="fv-rownum" />{cols.map((c) => <th key={c}>{head[c] ?? ""}</th>)}</tr></thead>
          <tbody>
            {body.map((r, i) => <tr key={i}><td className="fv-rownum">{i + 1}</td>{cols.map((c) => <td key={c}>{r[c] ?? ""}</td>)}</tr>)}
          </tbody>
        </table>
        {more && <p className="fv-note">Only the first {ROW_CAP.toLocaleString()} rows are shown. {restOf(path)}</p>}
      </div>
    </Zoomable>
  );
}

// ---- Web pages ----

// Shown in a sandboxed frame: no scripts, no forms, no navigation of the app.
export function HtmlView({ path, stamp }: Props) {
  const { data, error } = useLoad(() => readText(path, stamp), [path, stamp]);
  if (error) return <FailBox path={path} title="Job Desk couldn't open this page." detail={error} />;
  if (data === undefined) return <Loading what="page" />;
  return <div className="fv-framebox"><iframe className="fv-frame" sandbox="" srcDoc={data} title={path} /></div>;
}
