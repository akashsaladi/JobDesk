import { Fragment, lazy, Suspense, useCallback, useEffect, useMemo, useState, type KeyboardEvent } from "react";
import { openUrl, revealItemInDir } from "@tauri-apps/plugin-opener";
import { openPdf, useFileSrc } from "../ui/PdfReader";
import { isPhone } from "../os";
import { isOffline, onConnected } from "../phone";
import { Icon } from "../icons";
import { call, lib, latexNow } from "../engine";
import { useApp, scoreOf, reportNum, colorsFor } from "../state";
import { startRun, useRuns } from "../runs";
import { copyName, isOldDraft, labelsOf, listOf, lookOf, madeForJob, mainResume, newName, othersUsing, ownResume, reportKey, sentWith, titleOf, shelfOf, type Resume, type Resumes, type Template } from "../resumes";
import { layOut, makeMain, readResumes, useTemplates } from "../resume-work";
import { Dialog, StatusChip, companyMark, statusLabel } from "../ui/bits";
import { ReportView } from "../ui/ReportView";
import { JobRequirements } from "../ui/Requirements";
import { advice, legitimacy } from "../report-view";
import { fitBand } from "../fit";
import { fitExtra, fitInput } from "../haveloc";
import { needResume } from "../ui/ResumeFirst";
import { niceDate } from "../dates";
import { notify, fail, plainError } from "../ui/notify";
import { confetti, askForStarOnce } from "../ui/celebrate";
import { CoverDialog, writeCover } from "../ui/CoverDialog";
import { TemplateDialog } from "../ui/TemplateDialog";
import { Companies } from "../ui/ResumeUse";
import { WriteMenu } from "./job-drafts/WriteMenu";
import { ResumeChecks } from "../ui/ResumeChecks";
import { JobExtras } from "./tracker/JobExtras";
import { useApply, isActive } from "../apply";
import { isHaveloc, openHaveloc } from "../haveloc";
// pdf.js is large, so the preview loads only when a resume is shown.
const PdfView = lazy(() => import("../ui/PdfView").then((m) => ({ default: m.PdfView })));


type Header = { title: string; fields: { label: string; value: string }[]; legitimacy?: string; body: string };

const TABS = [["report", "Fit report"], ["resume", "Tailored resume"], ["notes", "Notes"]] as const;
/** The arrow keys, Home and End move between tabs, as in any row of tabs. */
function tabKeys(e: KeyboardEvent<HTMLElement>) {
  const all = [...e.currentTarget.querySelectorAll<HTMLElement>("[role=tab]")], at = all.indexOf(e.target as HTMLElement);
  const to = e.key === "ArrowRight" ? (at + 1) % all.length : e.key === "ArrowLeft" ? (at - 1 + all.length) % all.length : e.key === "Home" ? 0 : e.key === "End" ? all.length - 1 : -1;
  if (at < 0 || to < 0) return;
  e.preventDefault(); all[to].focus(); all[to].click();
}

const STAGES = ["Checked", "Applied", "Interview", "Result"];
function stageOf(status: string) {
  if (["Applied", "Responded"].includes(status)) return 1;
  if (["Assessment", "Interview"].includes(status)) return 2;
  if (["Offer", "Hired", "Rejected"].includes(status)) return 3;
  return 0;
}

export default function Job({ n }: { n: string }) {
  const { data, person, personName, refresh, go, switchPerson } = useApp();
  const a = data.applications.find((x) => x.n === n);
  const rn = a ? reportNum(a) : null;
  const [report, setReport] = useState<Header | null | undefined>(undefined);
  // On a phone: the report is on the computer, and this phone has no copy yet.
  const [away, setAway] = useState(false);
  // Every resume there is, and which job uses which. Undefined: still being read.
  const [resumes, setResumes] = useState<Resumes | null | undefined>(undefined);
  const [resumesErr, setResumesErr] = useState("");
  const [laying, setLaying] = useState(false);
  const templates = useTemplates(person)?.templates;
  // The template dialog: make a new resume (or take one that is there), or change its look.
  const [pick, setPick] = useState<"" | "make" | "have" | "change">("");
  const [tab, setTab] = useState<"report" | "resume" | "notes">("report");
  const [dlg, setDlg] = useState<"" | "applied" | "result" | "skip" | "cover" | "lowfit" | "shared">("");
  // A fit check goes by the posting's link, everything else by the report's number.
  const [checkId, setCheckId] = useState<number | null>(null);
  const runs = useRuns().filter((r) => r.person === person && r.state === "running" && (r.input === rn || r.id === checkId || (r.kind === "evaluate" && !!a && r.input === (a.applyLink || a.url))));
  const ap = useApply(person, n);
  // After the weak-fit warning: assisted apply, or their own site.
  const [next, setNext] = useState<"apply" | "site">("apply");

  const says = useMemo(() => (report ? advice(report.fields, report.body) : null), [report]);

  const [stamp, setStamp] = useState(0);
  const loadReport = useCallback(async () => {
    if (!rn) { setReport(null); return; }
    let off = false;
    const r = await lib<{ content: string } | null>(person, "career-ops", "readReport", rn).catch((e) => { off = isOffline(e); return null; });
    setAway(off);
    setReport(r ? await lib<Header>(person, "report-header", "readReport", r.content).catch(() => ({ title: "", fields: [], body: r.content })) : null);
  }, [person, rn]);
  useEffect(() => { setReport(undefined); loadReport(); return onConnected(loadReport); }, [loadReport]);
  const loadResumes = useCallback(async () => {
    try { setResumes(await readResumes(person)); setResumesErr(""); setStamp(Date.now()); }
    catch (e) { setResumes((r) => r ?? null); setResumesErr(plainError(e) ?? "Your resumes could not be read."); }
  }, [person]);
  // Again when a run ends, even a failed one: the words may be written and kept. And when the
  // job list was read again: a status changed, or work started on another page is done.
  useEffect(() => { loadResumes(); return onConnected(loadResumes); }, [loadResumes, runs.length, data.applications]);

  // The job's own resume. After applying without one, the main resume that went out instead.
  const went = resumes && a ? sentWith(resumes, a, personName, data.applications) : null;
  const shown = (resumes && a && ownResume(resumes, a, personName, data.applications)) || (went !== "gone" ? went : null);
  const pdfPath = shown?.pdf ?? undefined;
  const { src: pdfSrc, stamp: pdfStamp } = useFileSrc(person, pdfPath, stamp);

  if (!a) return <div className="page on"><h1>Job not found</h1><p className="lead">It may belong to another person, or was removed.</p><button className="btn" onClick={() => go({ name: "jobs" })}>Back to my jobs</button></div>;

  const score = scoreOf(a.score);
  const band = fitBand(score);
  const weak = score != null && score < 4;
  // What the report suggests, apart from the person's own status, which only they change.
  const against = says?.verdict === "skip" || says?.verdict === "research" ? says.verdict : null;
  const doubt = weak || !!against;
  const genuine = report?.legitimacy ? legitimacy(report.legitimacy) : null;
  const stage = stageOf(a.status);
  const field = (l: string) => report?.fields.find((f) => f.label.toLowerCase() === l.toLowerCase())?.value;
  const [c1, c2] = colorsFor(a.company);
  const postUrl = a.applyLink || a.url;
  const haveloc = !!postUrl && isHaveloc(postUrl);
  // In My jobs without a fit check: moved there from the inbox, or added by hand.
  const unchecked = score == null && report !== undefined && !away && (!report || /not checked/i.test(field("Decision") ?? ""));
  const checking = runs.some((r) => r.kind === "evaluate");
  const checkFit = async () => {
    if (!postUrl || await needResume(person)) return;
    const url = postUrl;
    const input = await fitInput(person, url, a.company);
    if (input == null) return;
    setCheckId(startRun({
      person, kind: "evaluate", input, extra: fitExtra(url), label: a.company, onDone: () => refresh(),
      actions: () => [{ label: "Open the job", primary: true, run: () => { switchPerson(person); go({ name: "job", n: a.n }); } }],
    }));
  };
  const askCheck = (
    <section className="rep-advice plain" aria-label="Fit check">
      <h2>This job hasn't been checked yet</h2>
      <p>{postUrl ? "Check fit compares the posting with your resume, then gives a score and a report. It takes 2 to 4 minutes and uses your AI plan."
        : "Check fit needs the posting, and this job has no link. Paste the posting's text under Add a job to check it."}</p>
      {postUrl && <button className="btn primary" disabled={checking} onClick={checkFit}>{checking ? "Checking…" : "Check fit"}</button>}
    </section>
  );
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

  /* ----- The resume ----- */
  const jobs = data.applications;
  const isMain = !!shown && shown.name === personName;
  const others = resumes && shown ? othersUsing(resumes, shown, jobs, a, personName) : [];
  const content = !!resumes?.jobs[reportKey(a) ?? ""]?.content;
  const canChange = !!shown && !isOldDraft(shown) && (isMain || (content && madeForJob(shown, a, personName, jobs)));
  const sentAs = resumes && went && went !== "gone" && went !== shown && went.same !== shown?.same ? shelfOf(resumes, jobs, personName).groups.find((g) => g.items.includes(went)) : undefined;
  const working = runs.length > 0 || laying;
  const sentTitle = sentAs ? titleOf(sentAs, jobs, personName) : "";
  const sentText = !sentAs ? "" : sentAs.main ? "your main resume"
    : madeForJob(went as Resume, a, personName, jobs) ? `an earlier resume for this job, ${(went as Resume).name}.pdf`
    : /\.pdf$/.test(sentTitle) ? sentTitle : `the resume for ${sentTitle}`;
  // From a note, someone else can be on screen by now: go back to this person first.
  const editor = () => { switchPerson(person); go({ name: "editor", n: a.n }); };

  /** Lay the kept words out in a template, no AI. The main resume is made from the profile. */
  const lay = async (t: Template, main = isMain) => {
    setLaying(true);
    const o = { person, template: t.id, onDone: () => { refresh(); setTab("resume"); } };
    await (main ? makeMain({ ...o, name: personName, edit: () => { switchPerson(person); go({ name: "editor", file: personName }); } })
      : layOut({ ...o, report: rn!, company: a.company, name: async () => newName((await readResumes(person).catch(() => resumes)) ?? { items: [], jobs: {} }, jobs, a, personName), edit: editor }));
    setLaying(false);
    loadResumes();
  };

  const make = (t: Template) => startRun({
    person, kind: "pdf", input: rn!, label: a.company,
    extra: { template: t.id, name: newName(resumes ?? { items: [], jobs: {} }, jobs, a, personName) },
    onDone: () => { refresh(); setTab("resume"); },
    rescue: async () => {
      const r = await readResumes(person);
      return r.jobs[reportKey(a) ?? ""]?.content && !ownResume(r, a, personName, jobs) ? { label: "Lay it out without AI", primary: true, run: () => lay(t, false) } : null;
    },
    actions: () => [{ label: "Open the job", primary: true, run: () => { switchPerson(person); go({ name: "job", n: a.n }); } }],
  });

  const use = async (r: Resume) => {
    try {
      const { warnings } = await latexNow<{ warnings?: string[] }>(person, { action: "resume-use", report: reportKey(a), resume: r.name });
      const card = shelfOf(resumes!, jobs, personName).groups.find((g) => g.items.includes(r));
      notify({ type: "ok", title: `${a.company} uses this resume now`, desc: [card ? titleOf(card, jobs, personName) : `${r.name}.pdf`, ...(warnings ?? [])].join(". ") });
      setTab("resume");
      refresh();
    } catch (e) { fail("Could not use that resume", e); }
    loadResumes();
  };

  /** Give the job its own copy, so changing it leaves the other jobs' resume alone. */
  const copyAndEdit = async () => {
    try {
      const { warnings } = await latexNow<{ warnings?: string[] }>(person, { action: "resume-copy", report: reportKey(a), from: shown!.name, name: copyName(resumes!, a, personName) });
      if (warnings?.length) notify({ type: "info", title: "The copy is ready", desc: warnings.join(" ") });
      refresh();
      editor();
    } catch (e) { fail("Could not copy the resume", e); }
  };
  const openCode = () => (isMain || others.length ? setDlg("shared") : editor());
  const makeButton = <button className="btn primary" style={{ marginTop: 8 }} disabled={!rn || working} onClick={() => setPick("make")}><Icon name="zap" size="sm" />Make tailored resume</button>;

  return (
    <div className="page on">
      <div className="row" style={{ gap: 14, alignItems: "flex-start", marginBottom: 6 }}>
        <div className="co" style={{ width: 48, height: 48, borderRadius: 12, fontSize: 16, background: `linear-gradient(135deg, ${c1}, ${c2})` }}>{companyMark(a.company)}</div>
        <div style={{ flex: 1, minWidth: 0 }}>
          <h1>{a.role}</h1>
          <div className="row" style={{ flexWrap: "wrap", gap: 8 }}>
            <span className="small">{a.company}{a.location ? ` · ${a.location}` : ""} · {score == null ? "added" : "checked"} {niceDate(a.date)}</span>
            <span className="row" style={{ gap: 6 }}><span className="small">Your status:</span><StatusChip status={a.status} /></span>
            {genuine && <span className={`chip plain ${genuine.tone}`} title={`Posting check. The report's own words: ${report!.legitimacy}`}>{genuine.label}</span>}
          </div>
        </div>
        <div className="fit-ring" role="img" aria-label={score == null ? "Fit: not checked" : `Fit ${score} out of 5: ${band.label}`} title={score == null ? "No fit score" : `Fit ${score} out of 5`}>
          <div className="ring" style={{ background: `conic-gradient(${band.tone} ${((score ?? 0) / 5) * 100}%, var(--subtle) 0)` }}><div>{score?.toFixed(1) ?? "–"}</div></div>
          <span className="small">{band.label}</span>
        </div>
      </div>

      <div className="steps" style={{ margin: "22px 0 6px" }}>
        {[score == null ? "Added" : STAGES[0], ...STAGES.slice(1)].map((s, i) => (
          <div key={s} className={`st${i < stage ? " done" : i === stage ? " now" : ""}`}><div className="dot">{i < stage ? <Icon name="check" size="sm" /> : i + 1}</div>{s}</div>
        ))}
      </div>

      {score == null && !unchecked && a.status === "Evaluated" && report && (
        <p className="small" style={{ margin: "14px 0 0" }}>This report gives no fit score, so how well the job fits you is not known.</p>
      )}
      {weak && !against && report !== undefined && a.status === "Evaluated" && (
        <div className="card" style={{ margin: "16px 0", background: "var(--warn-soft)", boxShadow: "none" }}>
          <div className="row"><Icon name="alert" style={{ color: "var(--warn)" }} /><div><b>A weak fit for you ({score} out of 5)</b><div className="small">Job Desk suggests spending your time on better-matched jobs. Apply only if you have a specific reason.</div></div></div>
        </div>
      )}

      <div className={`two${tab === "report" ? " with-report" : ""}`} style={{ marginTop: 18 }}>
        <div className="card" style={{ minWidth: 0 }}>
          <div className="tabs" role="tablist" aria-label="About this job" style={{ marginTop: 0 }} onKeyDown={tabKeys}>
            {TABS.map(([id, label]) => (
              <button key={id} id={`job-tab-${id}`} role="tab" aria-selected={tab === id} aria-controls="job-panel" tabIndex={tab === id ? 0 : -1} className={`tab${tab === id ? " on" : ""}`} onClick={() => setTab(id)}>{label}</button>
            ))}
          </div>
          <div role="tabpanel" id="job-panel" aria-labelledby={`job-tab-${tab}`}>
          {tab === "report" && (report === undefined ? <div className="stack"><div className="shimmer" /><div className="shimmer" style={{ width: "80%" }} /><div className="shimmer" style={{ width: "60%" }} /></div>
            : report ? <ReportView key={`${person} ${rn}`} body={report.body} says={says!} score={score} instead={unchecked ? askCheck : undefined} onOpen={postUrl ? () => openPosting(postUrl) : undefined}>
                <JobRequirements person={person} report={rn} title={a.role} />
              </ReportView> : away ? <p className="hint">This report isn't on your phone yet. Connect to your computer to read it.</p> : unchecked ? <div className="report">{askCheck}</div> : <p className="hint">No report is linked to this job yet.</p>)}
          {tab === "resume" && (resumes === undefined ? <div className="stack"><div className="shimmer" /><div className="shimmer" style={{ width: "70%" }} /></div> : shown ? (<>
            <div className="res-head">
              <div className="res-what">
                <b>{isMain ? "Main resume" : `${shown.name}.pdf`}</b>
                <div className="small">{lookOf(shown, templates)}{shown.archived && " · in the archive"}{others.length > 0 && <> · also used for <Companies jobs={others} /></>}</div>
              </div>
              <div className="res-acts">
                {canChange && <button className="btn" disabled={working} onClick={() => setPick("change")}>Change template</button>}
                <button className="btn" disabled={!rn || working} onClick={() => setPick("have")}>Use a different resume</button>
              </div>
            </div>
            {isOldDraft(shown) && !isMain && (
              <div className="res-note"><Icon name="alert" size="sm" /><span>This is an early draft, made as a web page. {content ? "It can be made again in the template you choose, with the same words and no AI." : "The AI can make it again in the template you choose."}</span>
                <button className="btn" disabled={!rn || working} onClick={() => setPick(content ? "change" : "make")}>Make it again</button></div>
            )}
            {went === "gone" && <p className="small res-sent">You applied with a resume that has since been deleted.</p>}
            {sentText && <p className="small res-sent">You applied with {sentText}.</p>}
            {isMain && went === shown && <p className="small res-sent">You applied with your main resume.</p>}
            {!pdfPath ? <p className="hint">This resume has no PDF yet. {isPhone ? "Compile it in the editor on your computer." : "Open its LaTeX code and compile it."}</p>
              : pdfSrc === "" ? <p className="hint">This resume isn't on your phone yet. Connect to your computer to see it.</p>
              : <div className="job-pdf"><Suspense fallback={<div className="sk" style={{ height: "100%" }} />}>{pdfSrc ? <PdfView key={pdfPath} src={pdfSrc} stamp={pdfStamp} selectable /> : <div className="sk" style={{ height: "100%" }} />}</Suspense></div>}
          </>) : !resumes ? <p className="hint">{resumesErr}</p> : (
            <div className="empty-state"><div className="badge b-brand"><Icon name="doc" size="lg" /></div>
              {content ? <>
                <h2>The words are written</h2><p>This job has no resume right now, but its words are kept. Job Desk can lay them out in the template you choose, without the AI.</p>
                <div className="row" style={{ marginTop: 8, flexWrap: "wrap", justifyContent: "center" }}>
                  <button className="btn primary" disabled={working} onClick={() => setPick("change")}><Icon name="doc" size="sm" />Lay it out</button>
                  <button className="btn" disabled={working} onClick={() => setPick("make")}><Icon name="zap" size="sm" />Write it again with AI</button>
                </div>
              </> : <><h2>No tailored resume yet</h2><p>Job Desk can rewrite your resume for this job, using only what is already in your resume, and save it as a PDF.{mainResume(resumes, personName)?.pdf ? " To send your main resume instead, press the button and choose Use one I have." : ""}</p>{makeButton}</>}
              {went === "gone" && <p className="small">You applied with a resume that has since been deleted.</p>}
            </div>
          ))}
          {tab === "notes" && <p className="note-text">{a.notes || "No notes."}</p>}
          </div>
        </div>

        <div className="stack">
          <div className="card split-actions">
            {runs.map((r) => (
              <div key={r.id} className="run-row"><Icon name="loader" className="spin" /><div style={{ flex: 1, minWidth: 0 }}><b>Working</b><div className="small">{r.step}</div></div><button className="btn ghost" onClick={() => r.cancel?.()}>Stop</button></div>
            ))}
            {isActive(ap) && !isPhone && <button className="btn primary full" onClick={() => go({ name: "apply", n: a.n })}><Icon name="send" size="sm" />Continue applying</button>}
            {a.status === "Evaluated" && !isActive(ap) && <>
              {!haveloc && !isPhone && <button className={`btn full${doubt || unchecked ? "" : " primary"}`} disabled={!postUrl} onClick={() => (doubt ? (setNext("apply"), setDlg("lowfit")) : go({ name: "apply", n: a.n }))}><Icon name="send" size="sm" />Apply with Job Desk</button>}
              <button className="btn full" onClick={() => (doubt ? (setNext("site"), setDlg("lowfit")) : (postUrl && openPosting(postUrl), setDlg("applied")))}><Icon name="ext" size="sm" />{haveloc ? "Apply on Haveloc" : "Apply on their site"}</button>
              <button className="btn full" onClick={() => setDlg("applied")}>I already applied</button>
            </>}
            {stage >= 1 && stage < 3 && <button className="btn primary full" onClick={() => setDlg("result")}><Icon name="flag" size="sm" />Record what happened</button>}
            <div className="section" style={{ marginTop: 6, paddingTop: 10 }} />
            {!shown && resumes && <button className="btn full left" disabled={!rn || working} onClick={() => setPick(content ? "change" : "make")}><Icon name={content ? "doc" : "zap"} size="sm" />{content ? "Lay out the resume" : "Make tailored resume"}</button>}
            {pdfPath && <button className="btn full left" onClick={() => openPdf(pdfPath)}><Icon name="doc" size="sm" />Open resume PDF</button>}
            {pdfPath && !isPhone && <button className="btn full left" onClick={() => revealItemInDir(pdfPath)}><Icon name="folder" size="sm" />Show in folder</button>}
            {shown?.type === "LaTeX" && shown.tex && !isPhone && <button className="btn full left" onClick={openCode}><Icon name="code" size="sm" />Open LaTeX code</button>}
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
                {["Archetype", "Date", "Legitimacy", "URL"].map((l) => field(l) && <Fragment key={l}><span>{l === "Archetype" ? "Role type" : l === "Legitimacy" ? "Genuine?" : l}</span><span style={{ overflowWrap: "anywhere" }}>{l === "URL" ? <button className="link-btn" onClick={() => openPosting(field(l)!)}>{field(l)}</button> : l === "Legitimacy" ? legitimacy(field(l)!).label : l === "Date" ? niceDate(field(l)) : field(l)}</span></Fragment>)}
                <span>Report</span><span>#{rn}</span>
              </div>
            </div>
          )}
          <JobExtras a={a} />
        </div>
      </div>

      <Dialog open={dlg === "lowfit"} onClose={() => setDlg("")} kind="alert" label={weak ? "Weak fit" : "The report's advice"}>
        <div className="badge b-warn"><Icon name="alert" size="lg" /></div>
        <h3>{weak ? "Apply to a weak fit?" : "Apply anyway?"}</h3>
        <p>{[weak && `This job scored ${score} out of 5 for you.`, against === "skip" && "The report suggests skipping this job.", against === "research" && "The report suggests finding out more before you decide."].filter(Boolean).join(" ")} It can be wrong, and the decision is yours.</p>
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

      <Dialog open={dlg === "shared"} onClose={() => setDlg("")} kind="alert" label="Used for other jobs">
        <div className="badge b-brand"><Icon name="copy" size="lg" /></div>
        <h3>{isMain ? "This is your main resume" : `${listOf(others.length > 3 ? [...labelsOf(others).slice(0, 3), `${others.length - 3} more`] : labelsOf(others))} ${others.length > 1 ? "use" : "uses"} this resume too`}</h3>
        <p>{isMain ? "Change it everywhere it is used" : `Change it for ${others.length > 1 ? "all of them" : "both"}`}, or make a copy for {a.company} and leave this one as it is?</p>
        <div className="actions"><button className="btn" onClick={() => { setDlg(""); editor(); }}>{isMain ? "Change the main one" : `Change it for ${others.length > 1 ? "all" : "both"}`}</button>
          <button className="btn primary" disabled={!rn} onClick={() => { setDlg(""); copyAndEdit(); }}>Make a copy for {a.company}</button></div>
      </Dialog>

      <TemplateDialog open={!!pick} onClose={() => setPick("")} mode={pick === "change" ? "change" : "make"} company={pick === "change" && isMain ? undefined : a.company}
        current={shown && !isOldDraft(shown) ? shown.template : undefined}
        note={pick !== "change" ? undefined : isMain ? "It changes everywhere this resume is used." : shown?.tex ? "Edits you made in the LaTeX code are not kept." : undefined}
        onTemplate={(t) => { const change = pick === "change"; setPick(""); if (change) lay(t); else make(t); }}
        have={pick !== "change" && resumes ? { resumes, now: shown?.name, first: pick === "have", onUse: (r) => { setPick(""); use(r); } } : undefined} />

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
  return <Dialog open={open} onClose={onClose} label="Record what happened"><ResultChoices onClose={onClose} onPick={onPick} /></Dialog>;
}
/** Drawn only while the dialog is open, so nothing is chosen each time it opens. */
function ResultChoices({ onClose, onPick }: { onClose: () => void; onPick: (s: string) => void }) {
  const [pick, setPick] = useState("");
  // The arrow keys, Home and End choose, as in any group of radio buttons.
  const keys = (e: KeyboardEvent<HTMLElement>) => {
    const all = [...e.currentTarget.querySelectorAll<HTMLElement>("[role=radio]")], at = all.indexOf(e.target as HTMLElement), n = all.length;
    const to = e.key === "ArrowDown" || e.key === "ArrowRight" ? (at + 1) % n : e.key === "ArrowUp" || e.key === "ArrowLeft" ? (at - 1 + n) % n : e.key === "Home" ? 0 : e.key === "End" ? n - 1 : -1;
    if (at < 0 || to < 0) return;
    e.preventDefault(); all[to].focus(); setPick(RESULTS[to][0]);
  };
  return (
    <>
      <h3>What happened?</h3><p>Job Desk uses this to plan follow-ups and learn which jobs suit you.</p>
      <div className="stack" style={{ gap: 6 }} role="radiogroup" aria-label="What happened" onKeyDown={keys}>
        {RESULTS.map(([s, t, d], i) => (
          <button key={s} type="button" role="radio" aria-checked={pick === s} tabIndex={pick === s || (!pick && i === 0) ? 0 : -1} className={`choice${pick === s ? " on" : ""}`} onClick={() => setPick(s)} style={{ textAlign: "left", border: 0, width: "100%", cursor: "pointer" }}>
            <span className="radio" /><div><b>{t}</b><div className="hint">{d}</div></div>
          </button>
        ))}
      </div>
      <div className="actions"><button className="btn" onClick={onClose}>Cancel</button><button className="btn primary" disabled={!pick} style={pick ? undefined : { opacity: .5, cursor: "default" }} title={pick ? undefined : "Choose what happened first"} onClick={() => onPick(pick)}>Save</button></div>
    </>
  );
}

