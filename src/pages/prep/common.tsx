// Pieces the interview kit tabs share: the engine call and a job picker.
import { useMemo } from "react";
import { latex, latexNow, type RunEvent } from "../../engine";
import type { Application } from "../../state";

/** Run one of engine/interview.mjs's actions (action names start with "kit-"). */
export const kit = <T = any,>(person: string, args: { action: `kit-${string}` } & Record<string, unknown>, onEvent?: (e: RunEvent) => void) => latex<T>(person, args, onEvent);
export const kitNow = <T = any,>(person: string, args: { action: `kit-${string}` } & Record<string, unknown>) => latexNow<T>(person, args);

/** The evaluation report a tracker row links to, as a data-folder path. */
export const reportPath = (a: Application) => /\]\(\.\.\/(reports\/[^)]+\.md)\)/.exec(a.report || "")?.[1];

// Jobs most likely to have an interview come first.
const ORDER = ["Interview", "Assessment", "Responded", "Offer", "Applied", "Evaluated"];
export function interviewJobs(apps: Application[]) {
  return apps.filter((a) => ORDER.includes(a.status)).sort((a, b) => ORDER.indexOf(a.status) - ORDER.indexOf(b.status));
}

/** A drop-down of the person's jobs, interviews first. `value` is the tracker number. */
export function JobSelect({ apps, value, onChange, placeholder = "Pick a job", style }: { apps: Application[]; value: string; onChange: (n: string) => void; placeholder?: string; style?: React.CSSProperties }) {
  const list = useMemo(() => interviewJobs(apps), [apps]);
  return (
    <select className="input" value={value} onChange={(e) => onChange(e.target.value)} style={style} aria-label="Job">
      <option value="">{list.length ? placeholder : "No jobs yet. Check a job first."}</option>
      {list.map((a) => <option key={a.n} value={a.n}>{a.company}, {a.role}</option>)}
    </select>
  );
}
