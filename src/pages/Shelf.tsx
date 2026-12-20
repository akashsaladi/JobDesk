// Resume shelf: the main resume ("Full Name.pdf") and every resume made for a job,
// with how many jobs each was used for. Cover letters sit on their own shelf.
import { useCallback, useEffect, useMemo, useState } from "react";
import { openPath, revealItemInDir } from "@tauri-apps/plugin-opener";
import { useApp, dataRootOf, hasPdf, resumeName, type Application } from "../state";
import { call, latexNow, latex, type TexFile } from "../engine";
import { cliId, task } from "../runs";
import { Icon } from "../icons";
import { Skeleton } from "../ui/bits";
import { fail } from "../ui/notify";
import { CoverDialog, writeCover, reportOf } from "../ui/CoverDialog";

type Doc = { id: string; filename: string; kind: string; date: string; reportId?: string; company?: string; role?: string; title?: string; mtimeMs: number };
const TONES = ["#3C6E91", "#7A5C2E", "#4E7A4B", "#7A4FB8", "#B03A5B", "#2E6F6A"];
const APPLIED = ["Applied", "Responded", "Assessment", "Interview", "Offer", "Hired", "Rejected"];

export default function Shelf() {
  const { person, personName, root, data, go } = useApp();
  const [docs, setDocs] = useState<Doc[] | null>(null);
  const [tex, setTex] = useState<TexFile[]>([]);
  const [shelf, setShelf] = useState<"cv" | "cover">("cv");
  const [coverOpen, setCoverOpen] = useState(false);
  const out = `${dataRootOf(root, person)}\\output`;

  const load = useCallback(async () => {
    try {
      const [d, t] = await Promise.all([call<Doc[]>(person, "documents"), latexNow<TexFile[]>(person, { action: "list" })]);
      setDocs(Array.isArray(d) ? d : []); setTex(t ?? []);
    } catch (e) { setDocs([]); fail("Could not read your resumes", e); }
  }, [person]);
  useEffect(() => { load(); }, [load]);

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
    const cards: { key: string; tab: string; title: string; sub: string; pdf: string | null; texName?: string; n?: string }[] = [];
    for (const d of list) {
      if (/\.overflow\.pdf$/i.test(d.filename)) continue; // refused for running over its page budget
      const a = d.reportId ? byReport.get(d.reportId) : undefined;
      const jobKey = d.reportId ?? d.filename;
      if (seen.has(jobKey)) continue; // older drafts of the same job's resume
      seen.add(jobKey);
      const tn = a ? resumeName(personName, a.company, a.role) : undefined;
      const t = tn ? texByName.get(tn) : undefined;
      if (t) used.add(t.name);
      cards.push({
        key: d.id, tab: (d.company ?? "Job").split(" ")[0],
        title: a ? `${resumeName(personName, a.company, a.role)}.pdf` : d.filename,
        sub: `${d.role ?? d.title ?? ""} · ${t ? (t.pdf ? "LaTeX" : "LaTeX, not compiled yet") : "first draft"} · ${d.date}`,
        pdf: t ? t.pdf : `${out}\\${d.filename}`, texName: t?.name, n: a?.n,
      });
    }
    // LaTeX resumes with no career-ops PDF: matched to their job by name where possible.
    for (const t of tex) {
      if (used.has(t.name)) continue;
      const a = data.applications.find((x) => resumeName(personName, x.company, x.role) === t.name);
      cards.push({ key: t.tex, tab: a ? a.company.split(" ")[0] : "Editor", title: `${t.name}.pdf`,
        sub: a ? `${a.role} · LaTeX` : t.pdf ? "Made in the editor" : "Not compiled yet", pdf: t.pdf, texName: t.name, n: a?.n });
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
    done: (r: any) => { load(); return { title: `${personName}.pdf is ready`, desc: `Compiled with pdfLaTeX in ${(r.ms / 1000).toFixed(1)} s.`, actions: [{ label: "Open", primary: true, run: () => openPath(r.pdf) }, { label: "Edit", run: () => go({ name: "editor", file: personName }) }] }; },
  });

  return (
    <div className="page on">
      <div className="row between">
        <div><h1>Resume shelf</h1><p className="lead">Your main resume and every version made for a job.</p></div>
        <button className="btn" onClick={() => revealItemInDir(out).catch(() => openPath(out))}><Icon name="folder" size="sm" />Open folder</button>
      </div>
      <div className="row between" style={{ marginBottom: 22 }}>
        <div className="seg"><button className={shelf === "cv" ? "on" : ""} onClick={() => setShelf("cv")}>Resumes</button><button className={shelf === "cover" ? "on" : ""} onClick={() => setShelf("cover")}>Cover letters</button></div>
        <span className="hint">{main ? 1 : 0} main resume · {jobCards.length} made for jobs · stored on this computer</span>
      </div>
      {!docs ? <Skeleton rows={3} /> : (
        <div className="shelf-row"><div className="shelf">
          {shelf === "cv" && (
            <Sheet tab="Main" color="#1E5F74" title={`${personName}.pdf`} sub={main ? `Main resume · used for ${mainUses} ${mainUses === 1 ? "job" : "jobs"}` : "Not made yet"}
              onClick={() => (main?.pdf ? openPdf(main.pdf) : main ? go({ name: "editor", file: personName }) : makeMain())}
              extra={main ? <Views pdf={main.pdf} onCode={() => go({ name: "editor", file: personName })} /> : undefined} />
          )}
          {shelf === "cover" && list.map((d, i) => {
            const a = d.reportId ? byReport.get(d.reportId) : undefined;
            return <Sheet key={d.id} tab={(d.company ?? "Job").split(" ")[0]} color={TONES[i % TONES.length]}
              title={d.filename} sub={`${a?.role ?? d.role ?? d.title ?? ""} · ${d.date}`}
              onClick={() => openPdf(`${out}\\${d.filename}`)} />;
          })}
          {jobCards.map((c, i) => {
            const code = c.texName ? () => go({ name: "editor", file: c.texName! }) : c.n ? () => go({ name: "editor", n: c.n! }) : undefined;
            return <Sheet key={c.key} tab={c.tab} color={TONES[i % TONES.length]} title={c.title} sub={c.sub}
              onClick={() => (c.pdf ? openPdf(c.pdf) : code?.())}
              extra={<Views pdf={c.pdf} onCode={code} codeLabel={c.texName ? "LaTeX code" : "Make LaTeX version"} />} />;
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
      <CoverDialog open={coverOpen} jobs={data.applications} onClose={() => setCoverOpen(false)} onStart={(brief, job) => {
        setCoverOpen(false);
        const report = job && reportOf(job);
        if (job && report) writeCover({ person, report, company: job.company, brief, onDone: load });
      }} />
    </div>
  );
}

const openPdf = (pdf: string) => openPath(pdf).catch((e) => fail("Could not open the PDF", e));

/** The two ways to open one resume: its PDF, or the LaTeX code it is compiled from. */
function Views({ pdf, onCode, codeLabel = "LaTeX code" }: { pdf: string | null; onCode?: () => void; codeLabel?: string }) {
  return (
    <div className="row" style={{ gap: 10, marginTop: 4 }}>
      {pdf && <button className="link-btn" onClick={(e) => { e.stopPropagation(); openPdf(pdf); }}>PDF</button>}
      {onCode && <button className="link-btn" onClick={(e) => { e.stopPropagation(); onCode(); }}>{codeLabel}</button>}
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
