// Cover letters, written with the connected AI (engine/cover.mjs): four short answers,
// then career-ops' cover mode writes the letter and its own script makes the PDF.
// Used from a job's page (job fixed) and from the shelf's Cover letters tab (pick a job).
import { useEffect, useState } from "react";
import { openPdf } from "./PdfReader";
import { latex } from "../engine";
import { task, cliId } from "../runs";
import { Dialog } from "./bits";
import { Field, FormNote, rules, useForm } from "./form";
import type { Application } from "../state";

export type CoverBrief = { why: string; problem: string; approach: string; tone: string };
type CoverResult = { ok: boolean; pdf: string | null; ms: number; error: string | null };

/** Runs in the background with a side notification, like every other AI job. */
export function writeCover(o: { person: string; report: string; company: string; brief: CoverBrief; onDone?: () => void }) {
  return task<CoverResult>({
    title: `Cover letter for ${o.company}`, typical: 150, failTitle: `Could not write the cover letter for ${o.company}`,
    work: async (step, onCancel) => {
      const h = await latex<CoverResult>(o.person, { action: "cover", report: o.report, brief: o.brief, cli: cliId() }, (e) => { if (e.type === "status") step(e.label); });
      onCancel(h.cancel);
      const r = await h.done;
      if (!r.ok) throw new Error(r.error ?? "The cover letter could not be made.");
      return r;
    },
    done: (r) => { o.onDone?.(); return { title: `Cover letter for ${o.company} is ready`, desc: "Saved next to your resumes.", actions: [{ label: "Open", primary: true, run: () => r.pdf && openPdf(r.pdf, undefined, o.person) }] }; },
  });
}

const reportOf = (a: Application) => /\[(\d+)\]/.exec(a.report)?.[1] ?? null;

export function CoverDialog({ open, onClose, onStart, jobs }: {
  open: boolean; onClose: () => void;
  onStart: (b: CoverBrief, job?: Application) => void;
  /** Given: the dialog asks which job the letter is for. */
  jobs?: Application[];
}) {
  const [b, setB] = useState<CoverBrief>({ why: "", problem: "", approach: "", tone: "direct" });
  const withReport = (jobs ?? []).filter(reportOf);
  const [pick, setPick] = useState("");
  useEffect(() => { if (open && jobs && !pick && withReport[0]) setPick(withReport[0].n); }, [open]); // eslint-disable-line react-hooks/exhaustive-deps
  const job = withReport.find((a) => a.n === pick);
  const short = "Write a sentence or two. The letter can only use what you say here.";
  const form = useForm({ ...b, job: jobs ? pick : "x" }, {
    job: [rules.required("which job this letter is for")],
    why: [rules.required("why you want this job"), rules.min(20, short), rules.max(1000)],
    problem: [rules.required("a problem you'd help with"), rules.min(20, short), rules.max(1000)],
    approach: [rules.required("how you'd go about it"), rules.min(20, short), rules.max(1000)],
  });
  const q = (k: "why" | "problem" | "approach", label: string, ph: string) => (
    <Field label={label} required error={form.error(k)}>
      <textarea className="input" rows={2} placeholder={ph} value={b[k]} onChange={(e) => setB((x) => ({ ...x, [k]: e.target.value }))} {...form.bind(k)} />
    </Field>
  );
  return (
    <Dialog open={open} onClose={onClose} wide label="Write a cover letter">
      <h3>Write a cover letter with AI</h3>
      <p>Three short answers in your own words. The AI writes the letter from these, your resume and the job's fit report, using your connected AI. It adds nothing you didn't say, and the facts are checked before the PDF is made.</p>
      <div className="stack">
        {jobs && (withReport.length ? (
          <label className="row"><b style={{ width: 60 }}>Job</b>
            <select className="input" value={pick} onChange={(e) => setPick(e.target.value)} {...form.bind("job")}>
              {withReport.map((a) => <option key={a.n} value={a.n}>{a.company} · {a.role}</option>)}
            </select></label>
        ) : <p className="small">Check a job first: a cover letter is written for a job that has a fit report.</p>)}
        {q("why", "Why this company?", "What draws you to them, in a sentence or two")}
        {q("problem", "What problem would you help them with?", "Something from the posting you can take on")}
        {q("approach", "How would you go about it?", "Your approach, or a time you did something similar")}
        <label className="row"><b style={{ width: 60 }}>Tone</b>
          <select className="input" style={{ width: 220 }} value={b.tone} onChange={(e) => setB({ ...b, tone: e.target.value })}>
            <option value="direct">Direct</option><option value="formal">Formal</option><option value="conversational">Conversational</option><option value="mirror">Match the posting</option>
          </select></label>
      </div>
      <div className="actions"><button className="btn" onClick={onClose}>Cancel</button><FormNote form={form} /><button className="btn primary" disabled={!!jobs && !withReport.length} onClick={form.submit(() => { onStart(b, job); form.reset(); })}>Write it</button></div>
    </Dialog>
  );
}

export { reportOf };
