// "Check before sending" on a job's page: keyword coverage, the ATS check, a plain-text
// copy for application forms, and one button that runs every check on the resume and
// cover letter. All of it is career-ops' own checks, run with no AI (engine/checks.mjs).
import { useEffect, useState } from "react";
import { latexNow } from "../engine";
import { Icon } from "../icons";
import { Dialog } from "./bits";
import { fail, ok } from "./notify";
import { modKey } from "../os";
import "./resume-checks.css";

type Level = "fail" | "warn" | "info" | "ok";
type Item = { level: Level; area: string; text: string };
type Coverage = { total: number; presentCount: number; coveragePct: number; present: string[]; missing: string[]; tailored: boolean; cv: string; keywordSource: string };
type Ats = { score: number; grade: string; pass: boolean; from: "pdf" | "html"; file: string; issues: { level: Level; text: string }[] };
type All = { items: Item[]; counts: { fail: number; warn: number }; ats: Ats | null; keywords: Coverage | null; resume: string | null; cover: string | null };

const ORDER: Record<Level, number> = { fail: 0, warn: 1, info: 2, ok: 3 };

export function ResumeChecks({ person, report, pdf }: { person: string; report: string | null; pdf?: string }) {
  const [busy, setBusy] = useState("");
  const [all, setAll] = useState<All | null>(null);
  const [kw, setKw] = useState<Coverage | null>(null);
  const [ats, setAts] = useState<Ats | null>(null);
  const [links, setLinks] = useState(false);
  const [dlg, setDlg] = useState<"" | "keywords" | "ats" | "text">("");
  // Results belong to one resume file.
  useEffect(() => { setAll(null); setKw(null); setAts(null); }, [person, report, pdf]);

  const check = async <T,>(name: string, args: Record<string, unknown>) => {
    setBusy(name);
    try { return await latexNow<T>(person, { action: "checks", report, pdf, ...args }); }
    catch (e) { fail("The check couldn't run", (e as Error).message); return null; }
    finally { setBusy(""); }
  };
  const runAll = async () => {
    const r = await check<All>("all", { check: "all", links });
    if (!r) return;
    setAll(r);
    if (r.keywords) setKw({ ...r.keywords, tailored: !!pdf });
    if (r.ats) setAts(r.ats);
  };
  const openKeywords = async () => {
    if (!kw) { const r = await check<Coverage>("keywords", { check: "keywords" }); if (!r) return; setKw(r); }
    setDlg("keywords");
  };
  const openAts = async () => {
    if (!ats) { const r = await check<Ats>("ats", { check: "ats" }); if (!r) return; setAts(r); }
    setDlg("ats");
  };

  const items = (all?.items ?? []).slice().sort((a, b) => ORDER[a.level] - ORDER[b.level]);
  const problems = all ? all.counts.fail : 0;
  const looks = all ? all.counts.warn : 0;

  return (
    <div className="card rc">
      <h2>Check before sending</h2>
      <p className="small">Checks this job's resume and cover letter on your computer, with no AI: facts, how an ATS reads it, keywords and wording.</p>
      <label className="rc-opt"><input type="checkbox" checked={links} onChange={(e) => setLinks(e.target.checked)} /> Also test the links on my resume (uses the internet)</label>
      <button className="btn full" disabled={!report || !!busy} onClick={runAll}>
        {busy === "all" ? <><Icon name="loader" size="sm" className="spin" />Checking…</> : <><Icon name="shield" size="sm" />Check before sending</>}
      </button>

      {all && (
        <div className="rc-result">
          <div className={`rc-sum ${problems ? "bad" : looks ? "warn" : "ok"}`}>
            <Icon name={problems ? "alert" : looks ? "eye" : "check-c"} size="sm" />
            <b>{problems ? `${problems} problem${problems === 1 ? "" : "s"} to fix` : looks ? "No problems, a few things to look at" : "All clear"}</b>
            {problems > 0 && looks > 0 && <span className="small">and {looks} to look at</span>}
          </div>
          <ul className="rc-list">
            {items.map((it, i) => (
              <li key={i} className={`rc-item ${it.level}`}><span className="rc-dot" /><div><span className="rc-area">{it.area}</span>{it.text}</div></li>
            ))}
          </ul>
        </div>
      )}

      <div className="rc-rows">
        <button className="rc-row" disabled={!report || !!busy} onClick={openKeywords}>
          <Icon name="target" size="sm" /><span>Keywords</span>
          <span className="rc-val">{busy === "keywords" ? "Checking…" : kw ? `${kw.presentCount} of ${kw.total}` : ""}</span><Icon name="right" size="sm" />
        </button>
        <button className="rc-row" disabled={!pdf || !!busy} onClick={openAts} title={pdf ? "" : "Make a tailored resume first"}>
          <Icon name="scan" size="sm" /><span>ATS check</span>
          <span className="rc-val">{busy === "ats" ? "Checking…" : ats ? `${ats.score} / 100` : ""}</span><Icon name="right" size="sm" />
        </button>
        <button className="rc-row" disabled={!!busy} onClick={() => setDlg("text")}>
          <Icon name="copy" size="sm" /><span>Plain-text copy</span><span className="rc-val" /><Icon name="right" size="sm" />
        </button>
      </div>

      <Dialog open={dlg === "keywords"} onClose={() => setDlg("")} wide label="Keyword coverage">
        {kw && <>
          <h3>Keywords: {kw.presentCount} of {kw.total} ({kw.coveragePct}%)</h3>
          <p>{kw.tailored ? "Words from the job's fit report, looked for in this job's resume." : "There is no tailored resume yet, so this is your main resume."} Add a missing word only if it's true for you: ATS search for these words, and recruiters read them.</p>
          {kw.keywordSource === "archived-jd" && <p className="small">The fit report had no keyword list, so these are the skills named in the saved job posting.</p>}
          <div className="rc-kw-head">Missing ({kw.missing.length})</div>
          <div className="rc-chips">{kw.missing.length ? kw.missing.map((k) => <span key={k} className="chip plain rc-miss">{k}</span>) : <span className="small">None. Every keyword is there.</span>}</div>
          <div className="rc-kw-head">Covered ({kw.present.length})</div>
          <div className="rc-chips">{kw.present.map((k) => <span key={k} className="chip plain rc-have"><Icon name="check" size="sm" />{k}</span>)}</div>
        </>}
        <div className="actions"><button className="btn primary" onClick={() => setDlg("")}>Done</button></div>
      </Dialog>

      <Dialog open={dlg === "ats"} onClose={() => setDlg("")} label="ATS check">
        {ats && <>
          <div className="rc-score"><div className={`rc-grade ${ats.score >= 80 ? "ok" : ats.score >= 70 ? "warn" : "bad"}`}>{ats.grade}</div>
            <div><h3>ATS score {ats.score} out of 100</h3><p className="small">{ats.from === "pdf" ? "From the text an ATS reads out of your PDF." : "From the page your PDF was printed from."} An ATS is the system many companies use to read and sort resumes.</p></div></div>
          {ats.issues.length ? (
            <ul className="rc-list">{ats.issues.map((it, i) => <li key={i} className={`rc-item ${it.level}`}><span className="rc-dot" /><div>{it.text}</div></li>)}</ul>
          ) : <p>No issues found. An ATS should read this resume well.</p>}
        </>}
        <div className="actions"><button className="btn primary" onClick={() => setDlg("")}>Done</button></div>
      </Dialog>

      <PlainText open={dlg === "text"} onClose={() => setDlg("")} person={person} report={report} pdf={pdf} />
    </div>
  );
}

/** The resume as plain text, to paste into application forms. */
function PlainText({ open, onClose, person, report, pdf }: { open: boolean; onClose: () => void; person: string; report: string | null; pdf?: string }) {
  const [main, setMain] = useState(!pdf);
  const [text, setText] = useState<string | null>(null);
  const [err, setErr] = useState("");
  useEffect(() => { setMain(!pdf); }, [pdf]);
  useEffect(() => {
    if (!open) return;
    let live = true;
    setText(null); setErr("");
    latexNow<{ text: string }>(person, { action: "checks", check: "text", report, pdf, main })
      .then((r) => live && setText(r.text), (e) => live && setErr((e as Error).message));
    return () => { live = false; };
  }, [open, main, person, report, pdf]);
  const copy = async () => {
    if (!text) return;
    await navigator.clipboard.writeText(text).then(() => ok("Copied", "Paste it into the application form."), () => fail("Couldn't copy", `Select the text and press ${modKey} C.`));
  };
  return (
    <Dialog open={open} onClose={onClose} wide label="Plain-text copy">
      <h3>Plain-text copy of your resume</h3>
      <p>For application forms that ask you to paste your resume. Check it reads right before you paste.</p>
      {pdf && <div className="seg" style={{ marginBottom: 10 }}>
        <button className={main ? "" : "on"} onClick={() => setMain(false)}>This job's resume</button>
        <button className={main ? "on" : ""} onClick={() => setMain(true)}>Main resume, by section</button>
      </div>}
      {err ? <p className="fld-err">{err}</p>
        : text == null ? <div className="stack"><div className="shimmer" /><div className="shimmer" style={{ width: "80%" }} /><div className="shimmer" style={{ width: "60%" }} /></div>
        : <textarea className="input rc-text" readOnly value={text} rows={16} onFocus={(e) => e.currentTarget.select()} />}
      <div className="actions"><button className="btn" onClick={onClose}>Close</button><button className="btn primary" disabled={!text} onClick={copy}><Icon name="copy" size="sm" />Copy</button></div>
    </Dialog>
  );
}
