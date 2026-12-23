import { Fragment, lazy, Suspense, useCallback, useEffect, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { openUrl, revealItemInDir } from "@tauri-apps/plugin-opener";
import { openPdf, useFileSrc } from "../ui/PdfReader";
import { isPhone } from "../os";
import { isOffline, onConnected } from "../phone";
import { Icon } from "../icons";
import { call, lib, latex, latexNow, type TexResult } from "../engine";
import { useApp, scoreOf, reportNum, colorsFor, resumeName } from "../state";
import { startRun, useRuns, task } from "../runs";
import { Dialog, StatusChip, companyMark, statusLabel } from "../ui/bits";
import { Markdown } from "../ui/Markdown";
import { notify, fail } from "../ui/notify";
import { confetti, askForStarOnce } from "../ui/celebrate";
import { CoverDialog, writeCover } from "../ui/CoverDialog";
import { WriteMenu } from "./job-drafts/WriteMenu";
import { ResumeChecks } from "../ui/ResumeChecks";
import { JobExtras } from "./tracker/JobExtras";
import { useApply, isActive } from "../apply";
import { isHaveloc, openHaveloc } from "../haveloc";
// pdf.js is large, so the preview loads only when a resume is shown.
const PdfView = lazy(() => import("../ui/PdfView").then((m) => ({ default: m.PdfView })));


type Header = { title: string; fields: { label: string; value: string }[]; legitimacy?: string; body: string };
type PdfInfo = { status: string; path?: string };

const STAGES = ["Checked", "Applied", "Interview", "Result"];
function stageOf(status: string) {
  if (["Applied", "Responded"].includes(status)) return 1;
  if (["Assessment", "Interview"].includes(status)) return 2;
  if (["Offer", "Hired", "Rejected"].includes(status)) return 3;
  return 0;
}

export default function Job({ n }: { n: string }) {
  const { data, person, personName, refresh, go } = useApp();
  const a = data.applications.find((x) => x.n === n);
  const rn = a ? reportNum(a) : null;
  const [report, setReport] = useState<Header | null | undefined>(undefined);
  // On a phone: the report is on the computer, and this phone has no copy yet.
  const [away, setAway] = useState(false);
  const [pdf, setPdf] = useState<PdfInfo | null>(null);
  // The LaTeX version of the tailored resume (built by code from the same content), if made.
  const [texPdf, setTexPdf] = useState<string | null>(null);
  const [texBusy, setTexBusy] = useState(false);
  const texName = a ? resumeName(personName, a.company, a.role) : "";
  const [tab, setTab] = useState<"report" | "resume" | "notes">("report");
  const [dlg, setDlg] = useState<"" | "applied" | "result" | "skip" | "cover" | "lowfit">("");
  const runs = useRuns().filter((r) => r.person === person && r.input === rn && r.state === "running");
  const ap = useApply(person, n);
  // After the weak-fit warning: assisted apply, or their own site.
  const [next, setNext] = useState<"apply" | "site">("apply");

  const [stamp, setStamp] = useState(0);
  const load = useCallback(async () => {
    if (!rn) { setReport(null); return; }
    let off = false;
    const r = await lib<{ content: string } | null>(person, "career-ops", "readReport", rn).catch((e) => { off = isOffline(e); return null; });
    setAway(off);
    setReport(r ? await lib<Header>(person, "report-header", "readReport", r.content).catch(() => ({ title: "", fields: [], body: r.content })) : null);
    setPdf(await lib<PdfInfo>(person, "career-ops", "pdfPathStatusForReport", rn).catch(() => null));
    setStamp(Date.now());
    setTexPdf(texName ? (await latexNow<{ pdf: string | null }>(person, { action: "read", name: texName }).catch(() => null))?.pdf ?? null : null);
  }, [person, rn, texName]);
  useEffect(() => { setReport(undefined); load(); return onConnected(load); }, [load]);

  // One resume per job: the LaTeX version once it exists (its PDF and its code are the
  // same document). The HTML-made PDF is only the first draft, shown until then.
  const htmlPdf = pdf?.status === "found" ? pdf.path : undefined;
  const pdfPath = texPdf ?? htmlPdf;
  const { src: pdfSrc, stamp: pdfStamp } = useFileSrc(person, pdfPath, stamp);

  if (!a) return <div className="page on"><h1>Job not found</h1><p className="lead">It may belong to another person, or was removed.</p><button className="btn" onClick={() => go({ name: "jobs" })}>Back to my jobs</button></div>;

  const score = scoreOf(a.score);
  const stage = stageOf(a.status);
  const field = (l: string) => report?.fields.find((f) => f.label.toLowerCase() === l.toLowerCase())?.value;
  const [c1, c2] = colorsFor(a.company);
  const postUrl = a.applyLink || a.url;
  const haveloc = !!postUrl && isHaveloc(postUrl);
  // Haveloc pages need the sign-in kept in the Haveloc window; others open in the browser.
  const openPosting = (u: string) => (isHaveloc(u) ? openHaveloc(person, u) : openUrl(u));

  const setStatus = async (status: string, note?: string) => {
    try {
      const saved = await call<{ later?: boolean }>(person, "status", { method: "POST", body: { n: a.n, status, expectStatus: a.status, ...(note ? { note } : {}) } });
      const was = a.status;
      await refresh();
      notify({ type: "ok", title: `${a.company}: ${statusLabel(status)}`, desc: saved?.later ? "Saved on this phone. Your computer gets it when it's connected." : "Saved to your tracker.",
        actions: [{ label: "Undo", run: async () => { await call(person, "status", { method: "POST", body: { n: a.n, status: was, expectStatus: status, undo: true } }).catch((e) => fail("Could not undo", String(e.message))); refresh(); } }] });
      return true;
    } catch (e) {
      fail("Could not save the change", (e as Error).message);
      return false;
    }
  };

  /** The LaTeX version, built by code from the content the tailoring run kept. No AI. */
  const makeLatex = (quiet = false) => {
    setTexBusy(true);
    return task<TexResult>({
      title: `LaTeX resume for ${a.company}`, typical: 15, failTitle: `Could not make the LaTeX resume for ${a.company}`, retry: !quiet,
      work: async (step, onCancel) => {
        const h = await latex<TexResult>(person, { action: "tailored", report: rn, name: texName }, (e) => { if (e.type === "status") step(e.label); });
        onCancel(h.cancel);
        const r = await h.done;
        if (!r.ok) throw new Error(r.errors?.[0]?.msg ?? "pdfLaTeX could not compile it.");
        return r;
      },
      done: (r) => ({ title: `${texName}.pdf is ready`, desc: `Built from your tailored resume and compiled with pdfLaTeX in ${(r.ms / 1000).toFixed(1)} s.`,
        actions: [{ label: "Open", primary: true, run: () => r.pdf && openPdf(r.pdf, undefined, person) }, ...(isPhone ? [] : [{ label: "Edit", run: () => go({ name: "editor", file: texName }) }])] }),
    }).finally(() => { setTexBusy(false); load(); });
  };

  const makeResume = () => startRun({
    person, kind: "pdf", input: rn!, label: a.company,
    onDone: async () => {
      refresh(); load(); setTab("resume");
      // With LaTeX installed, every tailored resume also gets its LaTeX version.
      const tools = await invoke<{ pdflatex: string | null }>("find_tools").catch(() => null);
      if (tools?.pdflatex) makeLatex(true);
    },
    actions: () => [{ label: "Open the job", primary: true, run: () => go({ name: "job", n: a.n }) }],
  });

  return (
    <div className="page on">
      <div className="row" style={{ gap: 14, alignItems: "flex-start", marginBottom: 6 }}>
        <div className="co" style={{ width: 48, height: 48, borderRadius: 12, fontSize: 16, background: `linear-gradient(135deg, ${c1}, ${c2})` }}>{companyMark(a.company)}</div>
        <div style={{ flex: 1, minWidth: 0 }}>
          <h1>{a.role}</h1>
          <div className="row" style={{ flexWrap: "wrap", gap: 8 }}>
            <span className="small">{a.company}{a.location ? ` · ${a.location}` : ""} · checked {a.date}</span>
            <StatusChip status={a.status} />
            {report?.legitimacy && <span className="chip plain c-neutral" title="Is the posting genuine?">{report.legitimacy}</span>}
          </div>
        </div>
        <div className="ring" style={{ ["--p" as string]: String(((score ?? 0) / 5) * 100) }} title={`Fit ${score ?? "?"} out of 5`}><div>{score?.toFixed(1) ?? "–"}</div></div>
      </div>

      <div className="steps" style={{ margin: "22px 0 6px" }}>
        {STAGES.map((s, i) => (
          <div key={s} className={`st${i < stage ? " done" : i === stage ? " now" : ""}`}><div className="dot">{i < stage ? <Icon name="check" size="sm" /> : i + 1}</div>{s}</div>
        ))}
      </div>

      {score != null && score < 4 && a.status === "Evaluated" && (
        <div className="card" style={{ margin: "16px 0", background: "var(--warn-soft)", boxShadow: "none" }}>
          <div className="row"><Icon name="alert" style={{ color: "var(--warn)" }} /><div><b>A weak fit for you ({score} out of 5)</b><div className="small">Job Desk suggests spending your time on better-matched jobs. Apply only if you have a specific reason.</div></div></div>
        </div>
      )}

      <div className="two" style={{ marginTop: 18 }}>
        <div className="card" style={{ minWidth: 0 }}>
          <div className="tabs" style={{ marginTop: 0 }}>
            <button className={`tab${tab === "report" ? " on" : ""}`} onClick={() => setTab("report")}>Fit report</button>
            <button className={`tab${tab === "resume" ? " on" : ""}`} onClick={() => setTab("resume")}>Tailored resume</button>
            <button className={`tab${tab === "notes" ? " on" : ""}`} onClick={() => setTab("notes")}>Notes</button>
          </div>
          {tab === "report" && (report === undefined ? <div className="stack"><div className="shimmer" /><div className="shimmer" style={{ width: "80%" }} /><div className="shimmer" style={{ width: "60%" }} /></div>
            : report ? <Markdown text={report.body} /> : <p className="hint">{away ? "This report isn't on your phone yet. Connect to your computer to read it." : "No report is linked to this job yet."}</p>)}
          {tab === "resume" && (pdfPath ? (<>
            <div className="row between" style={{ marginBottom: 10 }}>
              {texPdf ? (
                <div className="seg pc-only"><button className="on">PDF</button><button onClick={() => go({ name: "editor", file: texName })}>LaTeX code</button></div>
              ) : (
                <span className="small">First draft. Make the LaTeX version to edit it as code; it then replaces this one.</span>
              )}
              <span className="small">{texPdf ? `${texName}.pdf` : ""}</span>
            </div>
            {pdfSrc === "" ? <p className="hint">This resume isn't on your phone yet. Connect to your computer to see it.</p>
              : <div className="job-pdf"><Suspense fallback={<div className="sk" style={{ height: "100%" }} />}>{pdfSrc ? <PdfView key={pdfPath} src={pdfSrc} stamp={pdfStamp} selectable /> : <div className="sk" style={{ height: "100%" }} />}</Suspense></div>}
          </>) : (
            <div className="empty-state"><div className="badge b-brand"><Icon name="doc" size="lg" /></div><h2>No tailored resume yet</h2><p>Job Desk can rewrite your resume for this job, using only what is already in your resume, and save it as a PDF.</p>
              <button className="btn primary" style={{ marginTop: 8 }} disabled={!rn || runs.length > 0} onClick={makeResume}><Icon name="zap" size="sm" />Make tailored resume</button></div>
          ))}
          {tab === "notes" && <p className="note-text">{a.notes || "No notes."}</p>}
        </div>

        <div className="stack">
          <div className="card split-actions">
            {runs.map((r) => (
              <div key={r.id} className="run-row"><Icon name="loader" className="spin" /><div style={{ flex: 1, minWidth: 0 }}><b>Working</b><div className="small">{r.step}</div></div><button className="btn ghost" onClick={() => r.cancel?.()}>Stop</button></div>
            ))}
            {isActive(ap) && !isPhone && <button className="btn primary full" onClick={() => go({ name: "apply", n: a.n })}><Icon name="send" size="sm" />Continue applying</button>}
            {a.status === "Evaluated" && !isActive(ap) && <>
              {!haveloc && !isPhone && <button className="btn primary full" disabled={!postUrl} onClick={() => (score != null && score < 4 ? (setNext("apply"), setDlg("lowfit")) : go({ name: "apply", n: a.n }))}><Icon name="send" size="sm" />Apply with Job Desk</button>}
              <button className="btn full" onClick={() => (score != null && score < 4 ? (setNext("site"), setDlg("lowfit")) : (postUrl && openPosting(postUrl), setDlg("applied")))}><Icon name="ext" size="sm" />{haveloc ? "Apply on Haveloc" : "Apply on their site"}</button>
              <button className="btn full" onClick={() => setDlg("applied")}>I already applied</button>
            </>}
            {stage >= 1 && stage < 3 && <button className="btn primary full" onClick={() => setDlg("result")}><Icon name="flag" size="sm" />Record what happened</button>}
            <div className="section" style={{ marginTop: 6, paddingTop: 10 }} />
            {!pdfPath && <button className="btn full left" disabled={!rn || runs.length > 0} onClick={makeResume}><Icon name="zap" size="sm" />Make tailored resume</button>}
            {pdfPath && <button className="btn full left" onClick={() => openPdf(pdfPath)}><Icon name="doc" size="sm" />Open resume PDF</button>}
            {pdfPath && !isPhone && <button className="btn full left" onClick={() => revealItemInDir(pdfPath)}><Icon name="folder" size="sm" />Show in folder</button>}
            {texPdf && !isPhone && <button className="btn full left" onClick={() => go({ name: "editor", file: texName })}><Icon name="code" size="sm" />Open LaTeX code</button>}
            {htmlPdf && !texPdf && <button className="btn full left" disabled={texBusy} onClick={() => makeLatex()}><Icon name="code" size="sm" />{texBusy ? "Making the LaTeX version…" : "Make LaTeX version"}</button>}
            <button className="btn full left" disabled={!rn} onClick={() => setDlg("cover")}><Icon name="pen" size="sm" />Write a cover letter</button>
            {postUrl && <button className="btn full left" onClick={() => openPosting(postUrl)}><Icon name="ext" size="sm" />Open the posting</button>}
            {a.status === "Evaluated" && <button className="btn ghost full left" onClick={() => setDlg("skip")}><Icon name="x" size="sm" />Not for me</button>}
          </div>
          <WriteMenu job={a} report={rn} />
          <ResumeChecks person={person} report={rn} pdf={pdfPath} />
          {report && (
            <div className="card">
              <h2>Details</h2>
              <div className="kv">
                {["Archetype", "Date", "Legitimacy", "URL"].map((l) => field(l) && <Fragment key={l}><span>{l === "Archetype" ? "Role type" : l === "Legitimacy" ? "Genuine?" : l}</span><span style={{ overflowWrap: "anywhere" }}>{l === "URL" ? <button className="link-btn" onClick={() => openPosting(field(l)!)}>{field(l)}</button> : field(l)}</span></Fragment>)}
                <span>Report</span><span>#{rn}</span>
              </div>
            </div>
          )}
          <JobExtras a={a} />
        </div>
      </div>

      <Dialog open={dlg === "lowfit"} onClose={() => setDlg("")} kind="alert" label="Weak fit">
        <div className="badge b-warn"><Icon name="alert" size="lg" /></div>
        <h3>Apply to a weak fit?</h3>
        <p>This job scored {score} out of 5 for you. A few well-matched applications usually do better than many weak ones.</p>
        <div className="actions"><button className="btn" onClick={() => setDlg("")}>Don't apply</button><button className="btn primary" onClick={() => { if (next === "apply") { setDlg(""); go({ name: "apply", n: a.n }); } else { if (postUrl) openPosting(postUrl); setDlg("applied"); } }}>I have a reason, go on</button></div>
      </Dialog>

      <Dialog open={dlg === "applied"} onClose={() => setDlg("")} kind="alert" label="Mark as applied">
        <div className="badge b-ok"><Icon name="send" size="lg" /></div>
        <h3>Did you send the application?</h3>
        <p>Only mark it once you have pressed Submit on their site yourself. Job Desk never submits for you.</p>
        <div className="actions"><button className="btn" onClick={() => setDlg("")}>Not yet</button>
          <button className="btn primary" onClick={async (e) => {
            const r = (e.currentTarget as HTMLElement).getBoundingClientRect();
            setDlg("");
            if (await setStatus("Applied")) { confetti(r.left + r.width / 2, r.top); askForStarOnce(); }
          }}>Yes, I applied</button></div>
      </Dialog>

      <Dialog open={dlg === "skip"} onClose={() => setDlg("")} kind="alert" label="Skip this job">
        <h3>Skip {a.company}?</h3><p>It stays in your list as skipped, so it won't come up again.</p>
        <div className="actions"><button className="btn" onClick={() => setDlg("")}>Keep it</button><button className="btn primary" onClick={() => { setDlg(""); setStatus("SKIP"); }}>Skip it</button></div>
      </Dialog>

      <ResultDialog open={dlg === "result"} onClose={() => setDlg("")} onPick={(s) => { setDlg(""); setStatus(s); if (s === "Offer" || s === "Hired") confetti(innerWidth / 2, innerHeight / 3); }} />
      <CoverDialog open={dlg === "cover"} onClose={() => setDlg("")} onStart={(brief) => {
        setDlg("");
        writeCover({ person, report: rn!, company: a.company, brief });
      }} />
    </div>
  );
}


const RESULTS: [string, string, string][] = [
  ["Responded", "They replied", "A recruiter or the team got back to you"],
  ["Assessment", "A test or task", "Online test, assignment or take-home"],
  ["Interview", "Interview", "Any interview round"],
  ["Offer", "Offer", "You received an offer"],
  ["Hired", "Hired", "You accepted and joined"],
  ["Rejected", "Not selected", "They said no"],
  ["Discarded", "Closed", "The posting closed, or you withdrew"],
];
function ResultDialog({ open, onClose, onPick }: { open: boolean; onClose: () => void; onPick: (s: string) => void }) {
  const [pick, setPick] = useState("Interview");
  return (
    <Dialog open={open} onClose={onClose} label="Record what happened">
      <h3>What happened?</h3><p>Job Desk uses this to plan follow-ups and learn which jobs suit you.</p>
      <div className="stack" style={{ gap: 6 }}>
        {RESULTS.map(([s, t, d]) => (
          <button key={s} className={`choice${pick === s ? " on" : ""}`} onClick={() => setPick(s)} style={{ textAlign: "left", border: 0, width: "100%", cursor: "pointer" }}>
            <span className="radio" /><div><b>{t}</b><div className="hint">{d}</div></div>
          </button>
        ))}
      </div>
      <div className="actions"><button className="btn" onClick={onClose}>Cancel</button><button className="btn primary" onClick={() => onPick(pick)}>Save</button></div>
    </Dialog>
  );
}

