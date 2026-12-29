// A job report for reading: the advice first, then its parts with plain names, and what few
// people need closed at the end. The stored report is one press away, word for word.
import { useMemo, useState, type ReactNode } from "react";
import { Icon } from "../icons";
import { Markdown } from "./Markdown";
import { POSTING_NOTE, postingState, splitReport, splitUnchecked, tidy, type Advice, type Section } from "../report-view";
import "./report.css";

const TONE = { skip: "bad", research: "warn", consider: "warn", apply: "plain" } as const;

export function ReportView({ body, says, score, instead, onOpen, children }: { body: string; says: Advice; score: number | null; /** Shown in place of the advice, for a job nobody checked. */ instead?: ReactNode; onOpen?: () => void; children?: ReactNode }) {
  const [original, setOriginal] = useState(false);
  const parts = useMemo(() => splitReport(body).map((s) => {
    if (s.kind === "posting" || s.kind === "data") return { ...s, shown: s.text, unchecked: "" };
    const { shown, unchecked } = s.id === "risks" ? splitUnchecked(s.text) : { shown: s.text, unchecked: "" };
    return { ...s, shown: tidy(shown, s.id), unchecked: tidy(unchecked) };
  }), [body]);
  const of = (kind: Section["kind"]) => parts.filter((s) => s.kind === kind);
  const verdict = parts.find((s) => s.id === "verdict");
  const main = of("main").filter((s) => s !== verdict && (s.shown || !s.unchecked));
  const unchecked = parts.map((s) => s.unchecked).filter(Boolean).join("\n");
  // A report with nothing else to read shows what it has.
  const bare = !main.length && !verdict;

  return (
    <div className="report">
      <div className="rep-bar"><button className="btn" aria-pressed={original} onClick={() => setOriginal(!original)}><Icon name="doc" size="sm" />Original report</button></div>
      {original ? <Markdown text={body} /> : <>
        {instead ?? <section className={`rep-advice ${says.verdict ? TONE[says.verdict] : "plain"}`} aria-label="What the report suggests">
          <h2>{says.words}</h2>
          {verdict?.shown && <Markdown text={verdict.shown} />}
          {says.hardStops.length > 0 && <><b>What stands in the way</b><ul>{says.hardStops.map((s, i) => <li key={i}>{tidy(s)}</li>)}</ul></>}
          {says.workAuth && <p>{says.workAuth}</p>}
          <p className="small">{score != null && `Fit score: ${score} out of 5. `}This is advice from an automated check. The decision is yours.</p>
        </section>}
        {children}
        {main.map((s, i) => (
          <section key={i} className="rep-part">
            {s.title && <h2>{s.title}</h2>}
            {s.id === "genuine" && <p className="rep-care">These are surface signs. They can't show that a job is safe or real. Check the employer's own site before you share documents or pay anything.</p>}
            {s.shown && <Markdown text={s.shown} tables={s.title || "Report"} />}
          </section>
        ))}
        {of("detail").map((s, i) => <More key={i} title={s.title}><Markdown text={s.shown} tables={s.title} /></More>)}
        {unchecked && <More title="Points nobody checked"><p className="small">The report says nothing about these, good or bad.</p><Markdown text={unchecked} /></More>}
        {of("posting").map((s, i) => {
          const note = POSTING_NOTE[postingState(s.text)];
          return (
            <More key={i} title={s.title}>
              {note && <p className="rep-care">{note}</p>}
              {onOpen && <button className="btn" onClick={onOpen}><Icon name="ext" size="sm" />Open the original posting</button>}
              {s.text && <Markdown text={s.text} />}
            </More>
          );
        })}
        {of("data").map((s, i) => <More key={i} title="Technical data" open={bare}><p className="small">{s.original}</p><Markdown text={s.text} /></More>)}
      </>}
    </div>
  );
}

const More = ({ title, open, children }: { title: string; open?: boolean; children: ReactNode }) => (
  <details className="rep-more" open={open}><summary>{title}</summary><div>{children}</div></details>
);
