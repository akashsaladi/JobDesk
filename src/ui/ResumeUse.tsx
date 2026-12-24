// What a resume was used for, in words: "Applied to Stripe and Composio · used 2 times".
import { Fragment, useState } from "react";
import { useApp, type Application } from "../state";
import { labelsOf, listOf, times, type Group } from "../resumes";

/** Companies by name, each opening its job. A long list shows three, and the rest on a click.
 *  `end` stays on the line of the last one, so no line starts with a dot. */
export function Companies({ jobs, end = "" }: { jobs: Application[]; end?: string }) {
  const { go } = useApp();
  const [all, setAll] = useState(false);
  const labels = labelsOf(jobs);
  const cut = !all && jobs.length > 3 ? 3 : jobs.length;
  const stop = (f: () => void) => (e: React.MouseEvent) => { e.stopPropagation(); f(); };
  return <>
    {jobs.slice(0, cut).map((a, i) => (
      <Fragment key={a.n}>{i > 0 && (i === jobs.length - 1 ? " and " : ", ")}<span className="co-end"><button type="button" className="link-btn" title={`Open ${a.company}: ${a.role}`} onClick={stop(() => go({ name: "job", n: a.n }))}>{labels[i]}</button>{i === jobs.length - 1 && end}</span></Fragment>
    ))}
    {cut < jobs.length && <> <span className="co-end"><button type="button" className="link-btn more" onClick={stop(() => setAll(true))}>+{jobs.length - cut} more</button>{end}</span></>}
  </>;
}

export function UsedFor({ g }: { g: Group<Application> }) {
  const { sent, waiting, was, main } = g;
  if (!sent.length && !waiting.length) return <div className="s">{main ? "Not used for an application yet" : g.item.own ? "Your own, not used for a job yet" : was.length ? <>Made for <Companies jobs={was} />, which {was.length > 1 ? "use" : "uses"} another resume now</> : "Not linked to a job"}</div>;
  return <>
    {sent.length > 0 && <div className="s">Applied to <Companies jobs={sent} end=" ·" /> used {times(sent.length)}</div>}
    {waiting.length > 0 && <div className="s">{sent.length ? "Also for" : main ? "Picked for" : "Made for"} <Companies jobs={waiting} end=" ·" /> not sent yet</div>}
  </>;
}

/** The same as plain text, for a list someone picks from. */
export function usedText({ sent, waiting, was, main, item }: Group) {
  const names = (list: typeof sent) => { const l = labelsOf(list); return l.length > 4 ? `${l.slice(0, 3).join(", ")} and ${l.length - 3} more` : listOf(l); };
  if (sent.length) return `Applied to ${names(sent)} · used ${times(sent.length)}`;
  if (waiting.length) return `${main ? "Picked" : "Made"} for ${names(waiting)} · not sent yet`;
  return main ? "Not used for an application yet" : item.own ? "Your own, not used yet" : was.length ? `Made for ${names(was)} · not used` : "Not linked to a job";
}
