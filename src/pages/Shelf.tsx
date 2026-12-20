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
  const latexOnly = tex.filter((t) => t.name !== personName);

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
        <span className="hint">{main ? 1 : 0} main resume · {(docs ?? []).filter((d) => d.kind === "cv").length} made for jobs · stored on this computer</span>
      </div>
      {!docs ? <Skeleton rows={3} /> : (
        <div className="shelf-row"><div className="shelf">
          {shelf === "cv" && (
            <Sheet tab="Main" color="#1E5F74" title={`${personName}.pdf`} sub={main ? `Main resume · used for ${mainUses} ${mainUses === 1 ? "job" : "jobs"}` : "Not made yet"}
              onClick={() => (main ? go({ name: "editor", file: personName }) : makeMain())} />
          )}
          {list.map((d, i) => {
            const a = d.reportId ? byReport.get(d.reportId) : undefined;
            const pdf = `${out}\\${d.filename}`;
            return <Sheet key={d.id} tab={(d.company ?? "Job").split(" ")[0]} color={TONES[i % TONES.length]}
              title={a ? `${resumeName(personName, a.company, a.role)}.pdf` : d.filename}
              sub={`${d.role ?? d.title ?? ""} · used for 1 job · ${d.date}`}
              onClick={() => openPath(pdf).catch((e) => fail("Could not open the PDF", e))}
              extra={shelf === "cv" && a ? <button className="link-btn" onClick={(e) => { e.stopPropagation(); go({ name: "editor", n: a.n }); }}>Edit in LaTeX</button> : undefined} />;
          })}
          {shelf === "cv" && latexOnly.map((t, i) => (
            <Sheet key={t.tex} tab="LaTeX" color={TONES[(i + 3) % TONES.length]} title={`${t.name}.pdf`} sub={t.pdf ? "Made in the editor" : "Not compiled yet"} onClick={() => go({ name: "editor", file: t.name })} />
          ))}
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

function Sheet({ tab, color, title, sub, onClick, extra }: { tab: string; color: string; title: string; sub: string; onClick: () => void; extra?: React.ReactNode }) {
  return (
    <div className="doc" onClick={onClick} role="button" tabIndex={0} onKeyDown={(e) => e.key === "Enter" && onClick()} title={title}>
      <div className="sheet"><span className="tabl" style={{ background: color }}>{tab}</span><div className="nm" /><div className="ln" style={{ width: "70%", margin: "0 auto 8px" }} /><div className="hd" /><div className="ln" /><div className="ln" style={{ width: "80%" }} /><div className="hd" /><div className="ln" /><div className="ln" style={{ width: "60%" }} /></div>
      <div className="meta"><div className="t">{title}</div><div className="s">{sub}</div>{extra}</div>
    </div>
  );
}
export type { Application };
