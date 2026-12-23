// Resume shelf: the main resume ("Full Name.pdf") and every resume made for a job,
// with how many jobs each was used for. Cover letters sit on their own shelf.
import { useCallback, useEffect, useMemo, useState } from "react";
import { openPath, revealItemInDir } from "@tauri-apps/plugin-opener";
import { openPdf } from "../ui/PdfReader";
import { useApp, dataRootOf, hasPdf, resumeName, type Application } from "../state";
import { call, latexNow, latex, type TexFile } from "../engine";
import { cliId, task } from "../runs";
import { onConnected } from "../phone";
import { isPhone, joinPath, trashName } from "../os";
import { Icon } from "../icons";
import { Dialog, Skeleton } from "../ui/bits";
import { fail, notify } from "../ui/notify";
import { CoverDialog, writeCover, reportOf } from "../ui/CoverDialog";
import "./shelf-delete.css";

type Doc = { id: string; filename: string; kind: string; date: string; reportId?: string; company?: string; role?: string; title?: string; mtimeMs: number };
const TONES = ["#3C6E91", "#7A5C2E", "#4E7A4B", "#7A4FB8", "#B03A5B", "#2E6F6A"];
const APPLIED = ["Applied", "Responded", "Assessment", "Interview", "Offer", "Hired", "Rejected"];

/** What a Delete sends to the Recycle Bin or Trash. `extras` go along only if they are on disk. */
type Doomed = { key: string; title: string; what: "main" | "job" | "editor"; files: string[]; extras: string[] };
const baseName = (p: string) => p.split(/[\\/]/).pop() ?? p;

export default function Shelf() {
  const { person, personName, root, data, go } = useApp();
  const [docs, setDocs] = useState<Doc[] | null>(null);
  const [tex, setTex] = useState<TexFile[]>([]);
  const [shelf, setShelf] = useState<"cv" | "cover">("cv");
  const [coverOpen, setCoverOpen] = useState(false);
  const [doomed, setDoomed] = useState<Doomed | null>(null);
  const [deleting, setDeleting] = useState<string | null>(null);
  const out = joinPath(dataRootOf(root, person), "output");

  const load = useCallback(async () => {
    try {
      const [d, t] = await Promise.all([call<Doc[]>(person, "documents"), latexNow<TexFile[]>(person, { action: "list" })]);
      setDocs(Array.isArray(d) ? d : []); setTex(t ?? []);
    } catch (e) { setDocs([]); fail("Could not read your resumes", e); }
  }, [person]);
  useEffect(() => { load(); return onConnected(load); }, [load]);

  // The LaTeX editor needs a big screen and a keyboard: it stays on the computer.
  const openCode = isPhone ? undefined : (o: { file?: string; n?: string }) => go({ name: "editor", ...o });
  const main = tex.find((t) => t.name === personName);
  const byReport = useMemo(() => new Map(data.applications.map((a) => [/\[(\d+)\]/.exec(a.report)?.[1], a])), [data.applications]);
  // The main resume went to every job you applied to without a tailored one.
  const mainUses = data.applications.filter((a) => APPLIED.includes(a.status) && !hasPdf(a)).length;
  const list = (docs ?? []).filter((d) => (shelf === "cv" ? d.kind === "cv" : d.kind !== "cv")).sort((a, b) => b.mtimeMs - a.mtimeMs);

  // One resume per job. A job's LaTeX version, once made, is its resume: the PDF and the
  // LaTeX code are the same document. The HTML-made PDF is only shown until then.
  const texByName = useMemo(() => new Map(tex.map((t) => [t.name, t])), [tex]);
  const jobCards = useMemo(() => {
    if (shelf !== "cv") return [];
    const seen = new Set<string>();
    const used = new Set<string>([personName]);
    const cards: { key: string; tab: string; title: string; sub: string; pdf: string | null; texName?: string; n?: string; job: boolean; files: string[]; extras: string[] }[] = [];
    // Every first draft of a job, so deleting its resume doesn't bring an older one back.
    const drafts = new Map<string, string[]>();
    for (const d of list) {
      if (/\.overflow\.pdf$/i.test(d.filename)) continue;
      const k = d.reportId ?? d.filename;
      drafts.set(k, [...(drafts.get(k) ?? []), joinPath(out, d.filename)]);
    }
    for (const d of list) {
      if (/\.overflow\.pdf$/i.test(d.filename)) continue; // refused for running over its page budget
      const a = d.reportId ? byReport.get(d.reportId) : undefined;
      const jobKey = d.reportId ?? d.filename;
      if (seen.has(jobKey)) continue; // older drafts of the same job's resume
      seen.add(jobKey);
      const tn = a ? resumeName(personName, a.company, a.role) : undefined;
      const t = tn ? texByName.get(tn) : undefined;
      if (t) used.add(t.name);
      const firsts = drafts.get(jobKey) ?? [];
      cards.push({
        key: d.id, tab: (d.company ?? "Job").split(" ")[0],
        title: a ? `${resumeName(personName, a.company, a.role)}.pdf` : d.filename,
        sub: `${d.role ?? d.title ?? ""} · ${t ? (t.pdf ? "LaTeX" : "LaTeX, not compiled yet") : "first draft"} · ${d.date}`,
        pdf: t ? t.pdf : joinPath(out, d.filename), texName: t?.name, n: a?.n, job: true,
        files: [...(t ? [t.pdf, t.tex].filter((f): f is string => !!f) : []), ...firsts],
        // career-ops keeps the HTML each first draft was printed from next to it
        extras: firsts.map((f) => f.replace(/\.pdf$/i, ".html")),
      });
    }
    // LaTeX resumes with no career-ops PDF: matched to their job by name where possible.
    for (const t of tex) {
      if (used.has(t.name)) continue;
      const a = data.applications.find((x) => resumeName(personName, x.company, x.role) === t.name);
      cards.push({ key: t.tex, tab: a ? a.company.split(" ")[0] : "Editor", title: `${t.name}.pdf`,
        sub: a ? `${a.role} · LaTeX` : t.pdf ? "Made in the editor" : "Not compiled yet", pdf: t.pdf, texName: t.name, n: a?.n,
        job: !!a, files: [t.pdf, t.tex].filter((f): f is string => !!f), extras: [] });
    }
    return cards;
  }, [shelf, list, tex, texByName, byReport, data.applications, personName, out]);

  const makeMain = () => task({
    title: "Making your main resume", typical: 120, failTitle: "Could not make your main resume",
    work: async (step, onCancel) => {
      const h = await latex(person, { action: "write", source: { kind: "cv", cli: cliId() }, name: personName }, (e) => { if (e.type === "status") step(e.label); });
      onCancel(h.cancel);
      const r = await h.done;
      if (!r.ok) throw new Error(r.errors?.[0]?.msg ?? "pdfLaTeX could not compile it.");
      return r;
    },
    done: (r: any) => { load(); return { title: `${personName}.pdf is ready`, desc: `Compiled with pdfLaTeX in ${(r.ms / 1000).toFixed(1)} s.`, actions: [{ label: "Open", primary: true, run: () => openPdf(r.pdf, undefined, person) }, ...(isPhone ? [] : [{ label: "Edit", run: () => go({ name: "editor", file: personName }) }])] }; },
  });

  // Send a resume's files to the Recycle Bin or Trash, then reread the shelf.
  const remove = async (d: Doomed) => {
    setDeleting(d.key);
    try {
      const r = await latexNow<{ trashed: string[]; failed: { path: string; error: string }[] }>(person, { action: "trash", paths: d.files, ifExists: d.extras });
      // A file that is already gone is as good as deleted. The engine's error says what to
      // do (for a file open in another app: close it there and try again).
      const failed = (r?.failed ?? []).filter((f) => !/does not exist/i.test(f.error));
      const more = failed.length - 1;
      if (failed.length) fail(`Could not delete ${baseName(failed[0].path)}`, `${failed[0].error}${more > 0 ? ` ${more} more ${more === 1 ? "file was" : "files were"} not deleted either.` : ""}`);
      else notify({ type: "ok", title: `${d.title} deleted`, desc: `It's in the ${trashName} if you need it back.` });
    } catch (e) {
      fail(`Could not delete ${d.title}`, e);
    } finally {
      setDeleting(null);
      setDoomed(null);
      load();
    }
  };

  return (
    <div className="page on">
      <div className="row between">
        <div><h1>Resume shelf</h1><p className="lead">Your main resume and every version made for a job.</p></div>
        <button className="btn pc-only" onClick={() => revealItemInDir(out).catch(() => openPath(out))}><Icon name="folder" size="sm" />Open folder</button>
      </div>
      <div className="row between" style={{ marginBottom: 22 }}>
        <div className="seg"><button className={shelf === "cv" ? "on" : ""} onClick={() => setShelf("cv")}>Resumes</button><button className={shelf === "cover" ? "on" : ""} onClick={() => setShelf("cover")}>Cover letters</button></div>
        <span className="hint">{main ? 1 : 0} main resume · {jobCards.length} made for jobs · stored on {isPhone ? "your" : "this"} computer</span>
      </div>
      {!docs ? <Skeleton rows={3} /> : (
        <div className="shelf-row"><div className="shelf">
          {shelf === "cv" && (
            <Sheet tab="Main" color="#1E5F74" title={`${personName}.pdf`} sub={main ? `Main resume · used for ${mainUses} ${mainUses === 1 ? "job" : "jobs"}` : "Not made yet"}
              onClick={() => (main?.pdf ? openPdf(main.pdf) : main ? openCode?.({ file: personName }) : makeMain())}
              extra={main ? <Views pdf={main.pdf} onCode={openCode && (() => openCode({ file: personName }))} title={`${personName}.pdf`} busy={deleting === "main"}
                onDelete={() => setDoomed({ key: "main", title: `${personName}.pdf`, what: "main", files: [main.pdf, main.tex].filter((f): f is string => !!f), extras: [] })} /> : undefined} />
          )}
          {shelf === "cover" && list.map((d, i) => {
            const a = d.reportId ? byReport.get(d.reportId) : undefined;
            return <Sheet key={d.id} tab={(d.company ?? "Job").split(" ")[0]} color={TONES[i % TONES.length]}
              title={d.filename} sub={`${a?.role ?? d.role ?? d.title ?? ""} · ${d.date}`}
              onClick={() => openPdf(joinPath(out, d.filename))} />;
          })}
          {jobCards.map((c, i) => {
            const code = openCode && (c.texName ? () => openCode({ file: c.texName }) : c.n ? () => openCode({ n: c.n }) : undefined);
            return <Sheet key={c.key} tab={c.tab} color={TONES[i % TONES.length]} title={c.title} sub={c.sub}
              onClick={() => (c.pdf ? openPdf(c.pdf) : code?.())}
              extra={<Views pdf={c.pdf} onCode={code} codeLabel={c.texName ? "LaTeX code" : "Make LaTeX version"} title={c.title} busy={deleting === c.key}
                onDelete={() => setDoomed({ key: c.key, title: c.title, what: c.job ? "job" : "editor", files: c.files, extras: c.extras })} />} />;
          })}
          {shelf === "cover" && (
            <div className="doc new" onClick={() => setCoverOpen(true)} role="button" tabIndex={0}><div className="sheet"><div style={{ textAlign: "center" }}><Icon name="zap" size="lg" /><div className="small" style={{ marginTop: 6 }}>Write with AI</div></div></div>
              <div className="meta"><div className="t">New cover letter</div><div className="s">Your connected AI writes it, facts checked</div></div></div>
          )}
          {shelf === "cv" && !main && (
            <div className="doc new" onClick={makeMain}><div className="sheet"><div style={{ textAlign: "center" }}><Icon name="plus" size="lg" /><div className="small" style={{ marginTop: 6 }}>Make main resume</div></div></div>
              <div className="meta"><div className="t">From your profile</div><div className="s">The AI lays it out, LaTeX is built from code</div></div></div>
          )}
        </div></div>
      )}
      {docs && shelf === "cover" && list.length === 0 && <p className="hint" style={{ marginTop: 14 }}>No cover letters yet. Choose Write with AI, or open a job and choose Write a cover letter.</p>}
      <Dialog open={!!doomed} onClose={() => { if (!deleting) setDoomed(null); }} kind="alert" label="Delete resume">
        {doomed && <>
          <div className="badge b-del"><Icon name="trash" size="lg" /></div>
          <h3>Delete {doomed.title}?</h3>
          <p>{doomed.files.length + doomed.extras.length > 1 ? `These files go to the ${trashName}, so you can restore them` : `This file goes to the ${trashName}, so you can restore it`} from there:</p>
          <ul className="del-files">
            {doomed.files.map((f) => <li key={f}><Icon name="doc" size="sm" />{baseName(f)}{/\.tex$/i.test(f) ? <span className="hint"> (LaTeX code)</span> : null}</li>)}
            {doomed.extras.map((f) => <li key={f}><Icon name="doc" size="sm" />{baseName(f)}<span className="hint"> (if it's still there)</span></li>)}
          </ul>
          <p>{doomed.what === "job" ? "The job itself stays in My jobs, and you can make a new resume for it any time."
            : doomed.what === "main" ? "You can make a new main resume from your profile any time."
            : "Nothing else on the shelf changes."}</p>
          <div className="actions">
            <button className="btn" onClick={() => setDoomed(null)} disabled={!!deleting}>Keep it</button>
            <button className="btn primary del-go" onClick={() => remove(doomed)} disabled={!!deleting}>{deleting ? `Moving to ${trashName}…` : `Move to ${trashName}`}</button>
          </div>
        </>}
      </Dialog>
      <CoverDialog open={coverOpen} jobs={data.applications} onClose={() => setCoverOpen(false)} onStart={(brief, job) => {
        setCoverOpen(false);
        const report = job && reportOf(job);
        if (job && report) writeCover({ person, report, company: job.company, brief, onDone: load });
      }} />
    </div>
  );
}


/** The two ways to open one resume (its PDF, or the LaTeX code it is compiled from), and Delete. */
function Views({ pdf, onCode, codeLabel = "LaTeX code", title, onDelete, busy }: { pdf: string | null; onCode?: () => void; codeLabel?: string; title?: string; onDelete?: () => void; busy?: boolean }) {
  return (
    <div className="row" style={{ gap: 10, marginTop: 4 }}>
      {pdf && <button className="link-btn" onClick={(e) => { e.stopPropagation(); openPdf(pdf); }}>PDF</button>}
      {onCode && <button className="link-btn" onClick={(e) => { e.stopPropagation(); onCode(); }}>{codeLabel}</button>}
      {onDelete && <button className="link-btn shelf-del" title={`Move to the ${trashName}`} aria-label={title ? `Delete ${title}` : "Delete"} disabled={busy}
        onClick={(e) => { e.stopPropagation(); onDelete(); }} onKeyDown={(e) => e.stopPropagation()}><Icon name="trash" size="sm" /></button>}
    </div>
  );
}

function Sheet({ tab, color, title, sub, onClick, extra }: { tab: string; color: string; title: string; sub: string; onClick: () => void; extra?: React.ReactNode }) {
  return (
    <div className="doc" onClick={onClick} role="button" tabIndex={0} onKeyDown={(e) => e.key === "Enter" && onClick()} title={title}>
      <div className="sheet"><span className="tabl" style={{ background: color }}>{tab}</span><div className="nm" /><div className="ln" style={{ width: "70%", margin: "0 auto 8px" }} /><div className="hd" /><div className="ln" /><div className="ln" style={{ width: "80%" }} /><div className="hd" /><div className="ln" /><div className="ln" style={{ width: "60%" }} /></div>
      <div className="meta"><div className="t">{title}</div><div className="s">{sub}</div>{extra}</div>
    </div>
  );
}
export type { Application };
