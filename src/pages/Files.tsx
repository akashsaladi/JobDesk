// My files: everything in this person's data folder, searchable, opened inside Job Desk.
// Documents come first; saved web pages, settings and the app's own data are under "Technical files".
import { useCallback, useDeferredValue, useEffect, useMemo, useState } from "react";
import { openPath, revealItemInDir } from "@tauri-apps/plugin-opener";
import { useApp } from "../state";
import { latexNow } from "../engine";
import { filesApp } from "../os";
import { openFile } from "../ui/PdfReader";
import { Icon } from "../icons";
import { Empty, Skeleton } from "../ui/bits";
import { fail, plainError } from "../ui/notify";
import "./files.css";

type FileItem = { path: string; rel: string; name: string; ext: string; bytes: number; mtime: number };
type Listing = { root: string; files: FileItem[]; cut?: boolean; limit?: number };

type Kind = "pdf" | "doc" | "photo" | "data" | "other";
const KINDS: Record<Exclude<Kind, "other">, string[]> = {
  pdf: ["pdf"],
  doc: ["docx", "doc", "md", "txt"],
  photo: ["png", "jpg", "jpeg", "gif", "webp", "bmp", "svg"],
  data: ["csv", "tsv", "json", "yml", "yaml"],
};
const BY_EXT = new Map<string, Kind>(Object.entries(KINDS).flatMap(([k, exts]) => exts.map((e) => [e, k as Kind])));
const kindOf = (ext: string): Kind => BY_EXT.get(ext) ?? "other";
const FILTERS: [Kind | "all", string][] = [["all", "All"], ["pdf", "PDFs"], ["doc", "Documents"], ["photo", "Photos"], ["data", "Data"], ["other", "Other"]];
const ICONS: Record<Kind, string> = { pdf: "doc", doc: "pen", photo: "eye", data: "list", other: "code" };

// Files Job Desk works with rather than files someone reads: its data, settings and saved
// web answers. They are only put under their own choice; nothing is hidden or deleted.
const TECH_DIRS = /^(data(?!\/offers\/)|config|batch|modes|plugins|output\/diagnostics)\//;
const TECH_EXTS = new Set(["json", "jsonl", "ndjson", "yml", "yaml", "tsv", "log", "lock", "tmp", "map", "db", "sqlite", "gz"]);
// A web page in output/ is what a PDF beside it was printed from.
const isTech = (f: FileItem) => TECH_DIRS.test(f.rel) || /^output\/.*\.html?$/i.test(f.rel) || !f.ext || TECH_EXTS.has(f.ext) || /\.bak\b/i.test(f.name);
// The folders of documents, in plain words.
const FOLDERS: Record<string, string> = { "": "Main resume and notes", output: "Resumes and letters", "output/latex": "LaTeX code of resumes", reports: "Fit reports", jds: "Saved postings", "interview-prep": "Interview prep", "data/offers": "Offers" };

// Rows drawn at once; more on request so a few thousand files stay quick.
const PAGE = 400;

const folderOf = (rel: string) => { const i = rel.lastIndexOf("/"); return i < 0 ? "" : rel.slice(0, i); };
function size(b: number) {
  if (b < 1024) return `${b} B`;
  if (b < 1024 * 1024) return `${Math.max(1, Math.round(b / 1024))} KB`;
  return `${(b / 1024 / 1024).toFixed(1)} MB`;
}
const dateFmt = new Intl.DateTimeFormat(undefined, { day: "numeric", month: "short", year: "numeric" });
const timeFmt = new Intl.DateTimeFormat(undefined, { hour: "2-digit", minute: "2-digit" });
function when(ms: number) {
  const d = new Date(ms);
  return d.toDateString() === new Date().toDateString() ? `Today ${timeFmt.format(d)}` : dateFmt.format(d);
}

export default function Files() {
  const { person } = useApp();
  const [list, setList] = useState<Listing | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [q, setQ] = useState("");
  const [kind, setKind] = useState<Kind | "all">("all");
  const [tech, setTech] = useState(false);
  const [shown, setShown] = useState(PAGE);
  const query = useDeferredValue(q);

  const load = useCallback(async () => {
    setBusy(true); setError(null);
    try {
      const r = await latexNow<Listing>(person, { action: "files" });
      setList({ root: r?.root ?? "", files: Array.isArray(r?.files) ? r.files : [], cut: r?.cut, limit: r?.limit });
    } catch (e) {
      setError(plainError(e) ?? "Something went wrong.");
    } finally { setBusy(false); }
  }, [person]);
  useEffect(() => { setList(null); load(); }, [load]);
  useEffect(() => setShown(PAGE), [query, kind, tech]);

  // Each file's kind and lowercase search text, worked out once per listing.
  const every = useMemo(() => (list?.files ?? []).map((f) => { const folder = folderOf(f.rel); return { ...f, kind: kindOf(f.ext), folder, tech: isTech(f), hay: `${f.rel} ${FOLDERS[folder] ?? ""}`.toLowerCase() }; }), [list]);
  const rows = useMemo(() => every.filter((r) => r.tech === tech), [every, tech]);
  // The engine reads data/cache last: once it got there, every document is in the list.
  const cut = !!list?.cut && (tech || !every.some((r) => r.rel.startsWith("data/cache/")));
  const counts = useMemo(() => {
    const c: Record<string, number> = { all: rows.length };
    for (const r of rows) c[r.kind] = (c[r.kind] ?? 0) + 1;
    return c;
  }, [rows]);
  const words = useMemo(() => query.trim().toLowerCase().split(/\s+/).filter(Boolean), [query]);
  const matches = useMemo(() => rows.filter((r) => (kind === "all" || r.kind === kind) && words.every((w) => r.hay.includes(w))), [rows, words, kind]);
  // What a search also finds under the other choice, so nothing seems to be gone.
  const others = useMemo(() => (words.length ? every.filter((r) => r.tech !== tech && words.every((w) => r.hay.includes(w))).length : 0), [every, words, tech]);
  const view = (t: boolean) => { setTech(t); setKind("all"); };
  // Grouped by folder; folders ordered by their newest file (the list is newest first already).
  const groups = useMemo(() => {
    const m = new Map<string, typeof matches>();
    for (const r of matches.slice(0, shown)) {
      const g = m.get(r.folder);
      if (g) g.push(r); else m.set(r.folder, [r]);
    }
    return [...m.entries()];
  }, [matches, shown]);

  const root = list?.root ?? "";
  const openRoot = () => { if (root) revealItemInDir(root).catch(() => openPath(root)).catch((e) => fail("Could not open the folder", e)); };
  const show = (p: string) => revealItemInDir(p).catch((e) => fail("Could not show the file", e));
  const open = (f: FileItem) => { try { openFile(f.path, f.name); } catch (e) { fail("Could not open the file", e); } };

  return (
    <div className="page on files-page">
      <div className="row between">
        <div><h1>My files</h1><p className="lead">Reports, resumes, letters and photos, opened right here in Job Desk.</p></div>
        <div className="row">
          <button className="btn" onClick={load} disabled={busy} title="Read the folder again"><Icon name="refresh" size="sm" className={busy ? "spin" : ""} />Refresh</button>
          <button className="btn pc-only" onClick={openRoot} disabled={!root}><Icon name="folder" size="sm" />Open folder in {filesApp}</button>
        </div>
      </div>

      <div className="files-bar">
        <label className="files-search">
          <Icon name="find" size="sm" />
          <input className="input" placeholder="Search by name or folder" value={q} onChange={(e) => setQ(e.target.value)}
            onKeyDown={(e) => { if (e.key === "Escape") setQ(""); }} aria-label="Search files" />
        </label>
        <div className="seg files-view" role="group" aria-label="Which files">
          <button className={tech ? "" : "on"} aria-pressed={!tech} onClick={() => view(false)}>Documents</button>
          <button className={tech ? "on" : ""} aria-pressed={tech} onClick={() => view(true)}>Technical files</button>
        </div>
        <div className="files-chips" role="radiogroup" aria-label="File type">
          {FILTERS.filter(([k]) => k === "all" || k === kind || !list || counts[k]).map(([k, label]) => (
            <button key={k} role="radio" aria-checked={kind === k} className={kind === k ? "on" : ""} onClick={() => setKind(k)}>
              {label}{list && <span className="n">{counts[k] ?? 0}</span>}
            </button>
          ))}
        </div>
      </div>

      {tech && <p className="hint files-count">Saved web pages, settings and data Job Desk works with. You don't need to open these.</p>}
      {error && !list ? (
        <Empty icon="alert" title="Could not read your files">
          <p className="small">{error}</p>
          <button className="btn" onClick={load}><Icon name="refresh" size="sm" />Try again</button>
        </Empty>
      ) : !list ? <Skeleton rows={6} /> : rows.length === 0 && !others ? (
        <Empty icon="folder" title={tech ? "No technical files" : "No documents yet"}>
          <p className="small">{tech ? "Job Desk has not saved any here." : "Reports, resumes and cover letters show up here as Job Desk makes them."}</p>
        </Empty>
      ) : matches.length === 0 ? (
        <Empty icon="find" title="Nothing matches">
          <p className="small">{others ? `${others} found under ${tech ? "Documents" : "Technical files"}.` : "Try another word, or pick All."}</p>
          <div className="row" style={{ justifyContent: "center" }}>
            {others > 0 && <button className="btn" onClick={() => view(!tech)}>Show {others === 1 ? "it" : "them"}</button>}
            <button className="btn" onClick={() => { setQ(""); setKind("all"); }}>Clear search</button>
          </div>
        </Empty>
      ) : (
        <>
          <p className="hint files-count">
            {matches.length === rows.length ? `${rows.length} ${rows.length === 1 ? "file" : "files"}` : `${matches.length} of ${rows.length} files`}
            {cut && ` · there are more files than the ${list.limit ?? every.length} Job Desk can list`}
            {others > 0 && <> · <button className="files-more" onClick={() => view(!tech)}>{others} more under {tech ? "Documents" : "Technical files"}</button></>}
          </p>
          {groups.map(([folder, items]) => (
            <section key={folder} className="files-group">
              <h3 className="files-folder"><Icon name="folder" size="sm" />{FOLDERS[folder] ?? folder}</h3>
              <div className="card files-list">
                {items.map((f) => (
                  <div key={f.path} className="frow">
                    <button className="fmain" onClick={() => open(f)} title={`Open ${f.name}`}>
                      <span className={`ficon k-${f.kind}`}><Icon name={ICONS[f.kind]} size="sm" /></span>
                      <span className="fname">
                        <span className="t">{f.name}</span>
                        <span className="s">{f.folder || "Top folder"}</span>
                      </span>
                      <span className="fext">{f.ext || "file"}</span>
                      <span className="fsize">{size(f.bytes)}</span>
                      <span className="fdate">{when(f.mtime)}</span>
                    </button>
                    <button className="btn ghost fshow pc-only" title="Show in folder" aria-label={`Show ${f.name} in folder`} onClick={() => show(f.path)}><Icon name="ext" size="sm" /></button>
                  </div>
                ))}
              </div>
            </section>
          ))}
          {matches.length > shown && (
            <div className="row" style={{ justifyContent: "center", marginTop: 14 }}>
              <button className="btn" onClick={() => setShown((s) => s + PAGE)}>Show more ({matches.length - shown} left)</button>
            </div>
          )}
        </>
      )}
    </div>
  );
}
