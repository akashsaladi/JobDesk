// What a posting asks for, with the sentence each point came from. Used in the inbox and on a job.
import { useCallback, useEffect, useRef, useState } from "react";
import { Icon } from "../icons";
import { latex, latexNow } from "../engine";
import { onConnected } from "../phone";
import { tagsOf, type Requirements, type Said } from "../student";
import "./requirements.css";

type All = Record<string, Requirements>;
type Failed = Record<string, "site" | "closed" | "error">;
const cache = new Map<string, { sig: string; jobs: All }>();

/** What is known about every open inbox job, and a way to read more. `sig` changes with the inbox.
 *  `on` false: nothing here needs it, so the engine isn't asked. */
export function useRequirements(person: string, sig: string, on = true) {
  const [jobs, setJobs] = useState<All>(() => cache.get(person)?.jobs ?? {});
  const [state, setState] = useState<"loading" | "ready" | "failed">(() => (cache.get(person)?.sig === sig ? "ready" : "loading"));
  const [reading, setReading] = useState<{ done: number; total: number; urls: string[] } | null>(null);
  const [failed, setFailed] = useState<Failed>({});
  const [note, setNote] = useState("");
  const cancel = useRef<(() => void) | null>(null);
  const now = useRef(person); now.current = person;

  const load = useCallback(() => {
    latexNow<{ jobs?: All }>(person, { action: "find-requirements" })
      .then((r) => { const all = r.jobs ?? {}; cache.set(person, { sig, jobs: all }); if (now.current === person) { setJobs(all); setState("ready"); } })
      .catch(() => { if (now.current === person) setState((s) => (s === "ready" ? s : "failed")); });
  }, [person, sig]);
  useEffect(() => { setJobs(cache.get(person)?.jobs ?? {}); setFailed({}); setNote(""); }, [person]);
  useEffect(() => { if (!on) return; load(); return onConnected(load); }, [load, on]);

  /** Reads these postings from their sites. Only when someone presses the button. */
  const read = async (urls: string[]) => {
    if (reading || !urls.length) return;
    const who = person;
    setNote(""); setReading({ done: 0, total: urls.length, urls });
    try {
      const h = await latex<{ jobs: All; failed: Failed; stopped?: boolean }>(who, { action: "find-read-postings", urls }, ((e: { type: string; done: number; total: number }) => {
        if (e.type === "reading" && now.current === who) setReading((r) => r && { ...r, done: e.done, total: e.total });
      }) as never);
      cancel.current = h.cancel;
      const r = await h.done;
      const all = { ...(cache.get(who)?.jobs ?? {}), ...r.jobs };
      cache.set(who, { sig: cache.get(who)?.sig ?? "", jobs: all });
      if (now.current !== who) return;
      setJobs(all); setFailed((f) => ({ ...f, ...r.failed }));
      const got = Object.keys(r.jobs).length, not = Object.keys(r.failed).length;
      setNote(`${r.stopped ? "Stopped. " : ""}Read ${got} ${got === 1 ? "posting" : "postings"}.${not ? ` ${not} couldn't be read: open ${not === 1 ? "it" : "them"} to see what ${not === 1 ? "it asks" : "they ask"} for.` : ""}`);
    } catch (e) { if (now.current === who) setNote(`The postings couldn't be read. ${e instanceof Error ? e.message : ""}`.trim()); }
    finally { cancel.current = null; setReading(null); }
  };
  return { jobs, state, reading, failed, note, read, retry: load, stop: () => cancel.current?.() };
}

const LOOK = { limits: "rq-limits", asks: "rq-asks", open: "rq-open", facts: "c-neutral" } as const;
export function Tags({ r, loading }: { r?: Requirements; loading?: boolean }) {
  if (!r) return loading ? null : <span className="chip plain c-neutral">Requirements not read</span>;
  const { tags, more } = tagsOf(r);
  return <>
    {tags.map((t) => <span key={t.id} className={`chip plain ${LOOK[t.kind]}`} title={`“${t.quote}”`}>{t.kind === "limits" && <Icon name="alert" size="sm" />}{t.label}</span>)}
    {more > 0 && <span className="small">+{more} more</span>}
    {!r.read && <span className="chip plain c-neutral" title="Only the title is known. Nobody has read the posting yet.">Requirements not read</span>}
    {r.read && !r.says.some((s) => s.kind !== "facts") && <span className="chip plain c-neutral" title="The posting was read, and none of the points Job Desk looks for were found.">Doesn't say who can apply</span>}
  </>;
}

const HEAD: [Said["kind"], string][] = [["limits", "Limits on who can apply"], ["asks", "What it asks for"], ["open", "Who it welcomes"], ["facts", "Pay, place and dates"]];
const day = (s: string | null) => { const d = s ? new Date(s) : null; return d && !Number.isNaN(d.getTime()) ? d.toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" }) : ""; };
const WHY = {
  site: "Job Desk can't read this site by itself. Open the posting, or copy its text and use Add a job.",
  closed: "The site says this posting is closed.",
  error: "The site didn't answer. Try again later, or open the posting.",
};

export function RequirementDetails({ r, failed, onOpen, onRead, busy, id }: { r?: Requirements; failed?: Failed[string]; onOpen?: () => void; onRead?: () => void; busy?: boolean; id?: string }) {
  return (
    <div className="rq-box" id={id}>
      {!r?.read && <p className="small">Nobody has read this posting yet, so its requirements are unknown.{r?.says.length ? " This comes from the title only." : ""}</p>}
      {HEAD.map(([kind, title]) => {
        const some = r?.says.filter((s) => s.kind === kind) ?? [];
        return some.length > 0 && (
          <div key={kind} className="rq-group"><b>{title}</b>
            <ul>{some.map((s) => <li key={s.id}><span className={`chip plain ${LOOK[kind]}`}>{s.label}</span><q>{s.quote}</q><span className="small">{s.from === "title" ? "From the title" : "From the posting"}</span></li>)}</ul></div>
        );
      })}
      {!!r?.unknown.length && <p className="small"><b>It doesn't say:</b> {r.unknown.join(", ").toLowerCase()}. Check the posting, or ask the company.</p>}
      {failed && <p className="small rq-why" role="status">{WHY[failed]}</p>}
      <div className="row rq-acts">
        {onRead && !r?.read && !failed && <button className="btn" disabled={busy} onClick={onRead}>{busy ? "Reading…" : "Read its requirements"}</button>}
        {onOpen && <button className="btn ghost" onClick={onOpen}><Icon name="ext" size="sm" />Open the posting</button>}
        {r?.read && <span className="small">{r.source === "read" ? "Read from the job site" : "From the copy saved here"}{day(r.at) ? ` on ${day(r.at)}` : ""}. It is found by simple rules, so the posting itself decides.</span>}
      </div>
    </div>
  );
}

/** For a checked job: the same points, from the posting saved in its report. */
export function JobRequirements({ person, report, title }: { person: string; report: string | null; title: string }) {
  const [r, setR] = useState<Requirements | null>(null);
  useEffect(() => {
    let live = true;
    setR(null);
    if (report) latexNow<Requirements>(person, { action: "find-report-requirements", report, title }).then((x) => { if (live && Array.isArray(x?.says)) setR(x); }).catch(() => {});
    return () => { live = false; };
  }, [person, report, title]);
  if (!r?.read || (!r.says.length && !r.unknown.length)) return null;
  return <details className="rq-job" open={r.says.some((s) => s.kind === "limits")}><summary>What the posting says about who can apply</summary><RequirementDetails r={r} /></details>;
}
