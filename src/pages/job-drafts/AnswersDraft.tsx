// Answers to an application form's questions, through career-ops' answers route. The
// route drafts only blank answers and keeps the list on the job's fit report
// ("## Application Answers"), the same place career-ops' own apply step reads.
import { useEffect, useState } from "react";
import { call } from "../../engine";
import { Icon } from "../../icons";
import { fail } from "../../ui/notify";
import { ago, clearResult, copy, draftAnswers, keyOf, kindInfo, splitQuestions, useLive, wordCap, words, type DraftJob, type Question } from "./drafts";

type Stored = { present: boolean; date: string; state: string; freeText: Question[]; source?: string };
const same = (a: Question[], b: Question[]) => JSON.stringify(a.map((q) => [q.question, q.answer])) === JSON.stringify(b.map((q) => [q.question, q.answer]));

export function AnswersDraft({ job }: { job: DraftJob }) {
  const key = keyOf(job.person, job.report, "answers");
  const st = useLive(key);
  const info = kindInfo("answers");
  const [qs, setQs] = useState<Question[] | null>(null);
  const [saved, setSaved] = useState<{ list: Question[]; at: number | null }>({ list: [], at: null });
  const [paste, setPaste] = useState("");
  const [adding, setAdding] = useState(false);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState("");

  useEffect(() => {
    let live = true;
    call<Stored>(job.person, "answers", { query: { n: job.report } }).then((r) => {
      if (!live) return;
      const list = (r.freeText ?? []).map((q) => ({ question: q.question, answer: q.answer ?? "" }));
      // Questions the evaluation suggested (its Block H) are not saved answers yet.
      setSaved({ list: r.source === "saved" || r.present ? list : [], at: r.present ? Date.parse(r.date) || null : null });
      if (!st.answers) setQs(list);
    }).catch((e) => { if (live) { setQs([]); fail("Could not read this job's saved answers", e); } });
    return () => { live = false; };
  }, [job.person, job.report]); // eslint-disable-line react-hooks/exhaustive-deps

  // A draft finished: the route already saved what it returned.
  useEffect(() => {
    if (!st.answers) return;
    const list = st.answers.questions;
    setQs(list); setSaved({ list, at: st.answers.at });
    const blank = list.filter((q) => !q.answer.trim()).length;
    setNote(st.answers.drafted === 0 && blank === 0 ? "" : blank ? `${blank === 1 ? "One question was" : `${blank} questions were`} left blank on purpose: visa, salary, legal and personal questions are yours to answer.` : "");
  }, [st.answers]);

  if (qs === null) return <div className="jd-draft"><div className="sk" /><div className="sk" /></div>;
  const blank = qs.filter((q) => !q.question.trim() || !q.answer.trim()).length;
  const dirty = !same(qs, saved.list);
  const edit = (i: number, answer: string) => { setQs(qs.map((q, j) => (j === i ? { ...q, answer } : q))); clearResult(key); };
  const remove = (i: number) => setQs(qs.filter((_, j) => j !== i));
  const pasted = splitQuestions(paste).filter((p) => !qs.some((q) => q.question === p));
  const draft = (list: Question[]) => { setNote(""); setQs(list); draftAnswers(job, list); };
  const addAndDraft = () => { const list = [...qs, ...pasted.map((question) => ({ question, answer: "" }))]; setPaste(""); setAdding(false); draft(list); };
  const save = async () => {
    setBusy(true);
    try {
      const keep = qs.filter((q) => q.question.trim());
      await call(job.person, "answers", { method: "POST", body: { n: job.report, questions: keep.map(({ question, answer }) => ({ question, answer })) } });
      setQs(keep); setSaved({ list: keep, at: Date.now() }); clearResult(key);
    } catch (e) { fail("Could not save the answers", e); }
    finally { setBusy(false); }
  };
  const copyAll = () => copy(qs.filter((q) => q.answer.trim()).map((q) => `${q.question}\n${q.answer.trim()}`).join("\n\n"));

  const pasteBox = (
    <div className="jd-paste">
      <textarea className="input" rows={qs.length ? 4 : 7} value={paste} disabled={st.running} onChange={(e) => setPaste(e.target.value)}
        placeholder={"Paste the questions from the application form, one per line\n(or with a blank line between questions that run over several lines)."} />
      <div className="row between">
        <span className="small">{pasted.length ? `${pasted.length} question${pasted.length === 1 ? "" : "s"} found` : " "}</span>
        <div className="row" style={{ gap: 8 }}>
          {qs.length > 0 && <button className="btn ghost" onClick={() => { setAdding(false); setPaste(""); }}>Cancel</button>}
          <button className="btn primary" disabled={!pasted.length || st.running} onClick={addAndDraft}><Icon name="zap" size="sm" />Draft answers</button>
        </div>
      </div>
    </div>
  );

  return (
    <div className="jd-draft">
      <div className="jd-head">
        <div className="badge b-brand"><Icon name={info.icon} /></div>
        <div><h3>{info.title}</h3><p className="small">Job Desk drafts each answer from your resume and this job's fit report. You check it, then copy it into the form yourself. Questions about visa, salary, legal status or personal details are left for you.</p></div>
      </div>

      {st.running && (
        <div className="jd-run"><Icon name="loader" className="spin" /><div style={{ flex: 1, minWidth: 0 }}><b>Drafting</b><div className="small">{st.step} This usually takes a minute or two; you can close this and keep working.</div></div>
          <button className="btn ghost" onClick={() => st.cancel?.()} disabled={!st.cancel}>Stop</button></div>
      )}
      {st.error && <p className="jd-err"><Icon name="alert" size="sm" />{st.error}</p>}
      {note && <p className="jd-info"><Icon name="shield" size="sm" />{note}</p>}

      {qs.length === 0 ? pasteBox : (
        <>
          <ol className="jd-qs">
            {qs.map((q, i) => {
              const cap = q.maxWords ?? wordCap(q.question);
              const n = words(q.answer);
              return (
                <li key={i} className="jd-q">
                  <div className="row between" style={{ alignItems: "flex-start", gap: 8 }}>
                    <b className="jd-qt">{q.question}</b>
                    <button className="tb-btn" title="Remove this question" disabled={st.running} onClick={() => remove(i)}><Icon name="x" size="sm" /></button>
                  </div>
                  <textarea className="input" rows={Math.min(8, Math.max(3, Math.ceil(q.answer.length / 90)))} value={q.answer} readOnly={st.running}
                    placeholder={st.running ? "Drafting…" : "No answer yet"} onChange={(e) => edit(i, e.target.value)} />
                  <div className="row between">
                    <span className={`small${cap && n > cap ? " jd-over" : ""}`}>{n} word{n === 1 ? "" : "s"}{cap ? ` of ${cap}` : ""}</span>
                    <div className="row" style={{ gap: 6 }}>
                      <button className="btn ghost" disabled={!q.answer.trim()} onClick={() => copy(q.answer.trim())}><Icon name="copy" size="sm" />Copy</button>
                      <button className="btn ghost" disabled={st.running} title="Draft this answer again" onClick={() => draft(qs.map((x, j) => (j === i ? { ...x, answer: "" } : x)))}><Icon name="refresh" size="sm" />Redo</button>
                    </div>
                  </div>
                </li>
              );
            })}
          </ol>
          {adding ? pasteBox : <button className="btn ghost" disabled={st.running} onClick={() => setAdding(true)}><Icon name="plus" size="sm" />Add more questions</button>}
          <div className="actions jd-actions">
            <span className="small" style={{ marginRight: "auto" }}>{dirty ? "Changed since you saved" : saved.at ? `Kept on this job's report, saved ${ago(saved.at)}` : ""}</span>
            <button className="btn" onClick={copyAll}><Icon name="copy" size="sm" />Copy all</button>
            {blank > 0 && <button className="btn" disabled={st.running} onClick={() => draft(qs)}><Icon name="zap" size="sm" />Draft the blank ones</button>}
            <button className="btn primary" disabled={busy || st.running || !dirty} onClick={save}><Icon name="download" size="sm" />{busy ? "Saving…" : "Save"}</button>
          </div>
        </>
      )}
    </div>
  );
}
