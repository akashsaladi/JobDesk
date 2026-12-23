// My files: everything in this person's data folder, searchable, opened inside Job Desk.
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
  useEffect(() => setShown(PAGE), [query, kind]);

  // Each file's kind and lowercase search text, worked out once per listing.
  const rows = useMemo(() => (list?.files ?? []).map((f) => ({ ...f, kind: kindOf(f.ext), folder: folderOf(f.rel), hay: f.rel.toLowerCase() })), [list]);
  const counts = useMemo(() => {
    const c: Record<string, number> = { all: rows.length };
    for (const r of rows) c[r.kind] = (c[r.kind] ?? 0) + 1;
    return c;
  }, [rows]);
  const matches = useMemo(() => {
    const words = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
    return rows.filter((r) => (kind === "all" || r.kind === kind) && words.every((w) => r.hay.includes(w)));
  }, [rows, query, kind]);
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
        <div className="files-chips" role="radiogroup" aria-label="File type">
          {FILTERS.map(([k, label]) => (
            <button key={k} role="radio" aria-checked={kind === k} className={kind === k ? "on" : ""} onClick={() => setKind(k)}>
              {label}{list && <span className="n">{counts[k] ?? 0}</span>}
            </button>
          ))}
        </div>
      </div>

      {error && !list ? (
        <Empty icon="alert" title="Could not read your files">
          <p className="small">{error}</p>
          <button className="btn" onClick={load}><Icon name="refresh" size="sm" />Try again</button>
        </Empty>
      ) : !list ? <Skeleton rows={6} /> : rows.length === 0 ? (
        <Empty icon="folder" title="No files yet">
          <p className="small">Reports, resumes and cover letters show up here as Job Desk makes them.</p>
        </Empty>
      ) : matches.length === 0 ? (
        <Empty icon="find" title="Nothing matches">
          <p className="small">Try another word, or pick All.</p>
          <button className="btn" onClick={() => { setQ(""); setKind("all"); }}>Clear search</button>
        </Empty>
      ) : (
        <>
          <p className="hint files-count">
            {matches.length === rows.length ? `${rows.length} files` : `${matches.length} of ${rows.length} files`}
            {list.cut && ` · only the first ${list.limit ?? rows.length} are listed`}
          </p>
          {groups.map(([folder, items]) => (
            <section key={folder} className="files-group">
              <h3 className="files-folder"><Icon name="folder" size="sm" />{folder || "Top folder"}</h3>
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
