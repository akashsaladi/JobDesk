// Interview prep: guides career-ops' interview-prep mode writes, one per company and role.
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useApp, type Application } from "../state";
import { call, latex } from "../engine";
import { cliId, task } from "../runs";
import { Icon } from "../icons";
import { Dialog, Empty, Skeleton } from "../ui/bits";
import { fail } from "../ui/notify";
import Stories from "./prep/Stories";
import Practice from "./prep/Practice";
import Tests from "./prep/Tests";
import Plan from "./prep/Plan";
import Questions from "./prep/Questions";
import After from "./prep/After";
import JobPack from "./prep/JobPack";
import { Guide, Ready, type Look } from "./prep/Guide";
import { isGuide, jobOf } from "./prep/guide-job";
import { kitNow, usePrepTab, type PrepTab } from "./prep/common";

type F = { path: string; size: number; mtime: number };
const reportPath = (a: Application) => /\]\(\.\.\/(reports\/[^)]+\.md)\)/.exec(a.report || "")?.[1];
const TABS: [PrepTab, string][] = [["guides", "Guides"], ["questions", "Questions"], ["practice", "Practice interview"], ["stories", "My stories"], ["tests", "Online tests"], ["plan", "Plan and calendar"], ["after", "After an interview"]];
type Tab = PrepTab;
let lastTab: Tab = "guides";
const title = (p: string) => p.replace(/^interview-prep\//, "").replace(/\.md$/, "").replace(/-/g, " ").replace(/\b\w/g, (c) => c.toUpperCase());

export default function Prep() {
  const { person, data } = useApp();
  const [files, setFiles] = useState<F[] | null>(null);
  const [open, setOpen] = useState<string | null>(null);
  const [look, setLook] = useState<Look | null>(null);
  const [looking, setLooking] = useState(true);
  const [job, setJob] = useState("");
  const packAt = useRef<HTMLDivElement>(null), guideAt = useRef<HTMLDivElement>(null);
  const [pick, setPick] = useState(false);
  const [tab, setTabState] = useState<Tab>(lastTab);
  const setTab = (t: Tab) => { lastTab = t; setTabState(t); };
  usePrepTab(setTab);

  const load = useCallback(async () => {
    try {
      const r = await call<{ files: F[] }>(person, "output");
      const g = r.files.filter((f) => isGuide(f.path)).sort((a, b) => b.mtime - a.mtime);
      setFiles(g);
      setOpen((o) => o ?? g[0]?.path ?? null);
    } catch (e) { setFiles([]); fail("Could not list your prep guides", e); }
  }, [person]);
  useEffect(() => { load(); }, [load]);
  const apps = data.applications;
  /** What is ready for the picked job, or for the next interview when none is picked. */
  const ready = useCallback(async (n: string) => {
    try {
      const jobs = apps.map(({ n, company, role, status }) => ({ n, company, role, status }));
      const r = await kitNow<Look | { n: null }>(person, { action: "kit-ready", op: "look", jobs, n: n || undefined });
      setLook(r.n ? (r as Look) : null);
      if (r.n) { setJob(r.n); if ((r as Look).guide) setOpen((r as Look).guide!.file); }
    } catch { setLook(null); } finally { setLooking(false); }
  }, [person, apps]);
  useEffect(() => { if (tab === "guides") ready(job); }, [tab, ready]); // eslint-disable-line react-hooks/exhaustive-deps
  const pickJob = (n: string) => { setJob(n); if (n) ready(n); else setLook(null); };
  const openGuide = (path: string) => { setOpen(path); const j = jobOf(apps, path); if (j) pickJob(j.n); };
  const picked = apps.find((a) => a.n === job);

  const make = (a: Application) => {
    setPick(false);
    task({
      title: `Preparing you for ${a.company}`, typical: 300, failTitle: `Could not make the prep guide for ${a.company}`,
      work: async (step, onCancel) => {
        const h = await latex<{ file: string }>(person, { action: "prep", company: a.company, role: a.role, report: reportPath(a), cli: cliId() }, (e) => { if (e.type === "status") step(e.label); });
        onCancel(h.cancel);
        return h.done;
      },
      done: (r) => { load().then(() => setOpen(r.file)); return { title: `Your prep guide for ${a.company} is ready` }; },
    });
  };

  const guides = files ?? [];
  const guideJob = open ? jobOf(apps, open) : undefined;
  return (
    <div className="page on">
      <div className="row between">
        <div><h1>Interview prep</h1><p className="lead">Likely questions, the stories to tell, and what to read up on, for each interview.</p></div>
        {tab === "guides" && <button className="btn primary pill" onClick={() => setPick(true)}>Prepare for an interview<span className="arr"><Icon name="plus" size="sm" /></span></button>}
      </div>
      <div className="tabs prep-tabs">{TABS.map(([k, label]) => <button key={k} className={`tab${tab === k ? " on" : ""}`} onClick={() => setTab(k)}>{label}</button>)}</div>
      {tab === "stories" ? <Stories /> : tab === "practice" ? <Practice /> : tab === "tests" ? <Tests /> : tab === "plan" ? <Plan /> : tab === "questions" ? <Questions /> : tab === "after" ? <After /> : !files ? <Skeleton rows={3} /> : <div className="guide-page">
          <Ready look={look} loading={looking} apps={apps} n={job} onPick={pickJob} onStale={() => ready(job)} onMake={() => (picked ? make(picked) : setPick(true))}
            onGuide={() => guideAt.current?.scrollIntoView({ block: "start" })} onPack={() => packAt.current?.scrollIntoView({ block: "start" })} />
          {picked && <div ref={packAt}><JobPack key={`${person} ${picked.n}`} job={picked} /></div>}
          <div ref={guideAt}>{!open || (picked && guideJob !== picked)
            ? <Empty icon="mic" title={picked ? `No guide for ${picked.company} yet` : "No prep guides yet"}><p className="small">{picked ? "Job Desk can research the company and write one." : "Got an interview? Pick the job and Job Desk researches the company and writes a guide."} It takes about 5 minutes and uses your AI plan.</p>
                {guides.length > 0 && <div className="stack" style={{ gap: 4 }}>{guides.map((f) => <button key={f.path} className="btn ghost" onClick={() => openGuide(f.path)}>{title(f.path)}</button>)}</div>}</Empty>
            : <Guide file={open} name={guideJob ? `${guideJob.company}, ${guideJob.role}` : title(open)} job={guideJob} left={look && guideJob?.n === look.n ? look.questions.left : undefined}
                list={<div className="stack" style={{ gap: 4 }}>{guides.map((f) => <button key={f.path} className={`file${open === f.path ? " on" : ""}`} aria-current={open === f.path} onClick={() => openGuide(f.path)}><Icon name="doc" size="sm" /><span>{title(f.path)}</span></button>)}</div>} />}</div>
        </div>}
      <PickJob open={pick} onClose={() => setPick(false)} apps={data.applications} onPick={make} />
    </div>
  );
}

function PickJob({ open, onClose, apps, onPick }: { open: boolean; onClose: () => void; apps: Application[]; onPick: (a: Application) => void }) {
  const [q, setQ] = useState("");
  const list = useMemo(() => {
    const order = ["Interview", "Assessment", "Responded", "Offer", "Applied", "Evaluated"];
    const s = q.trim().toLowerCase();
    return apps.filter((a) => order.includes(a.status) && (!s || `${a.company} ${a.role}`.toLowerCase().includes(s)))
      .sort((a, b) => order.indexOf(a.status) - order.indexOf(b.status));
  }, [apps, q]);
  return (
    <Dialog open={open} onClose={onClose} label="Pick a job" wide>
      <h2>Which interview?</h2>
      <input className="input" aria-label="Search company or role" placeholder="Search company or role" value={q} onChange={(e) => setQ(e.target.value)} style={{ marginBottom: 10 }} />
      <div className="list" style={{ maxHeight: 340, overflowY: "auto" }}>
        {list.length === 0 ? <div className="item act"><span /><span className="small">No jobs to pick. Check a job first.</span><span /></div> :
          list.map((a) => (
            <div key={a.n} className="item act" role="button" tabIndex={0} style={{ cursor: "pointer" }} onClick={() => onPick(a)} onKeyDown={(e) => e.key === "Enter" && onPick(a)}>
              <div className="co" style={{ background: "var(--brand)" }}>{a.company.slice(0, 2).toUpperCase()}</div>
              <div><div className="t">{a.company}, {a.role}</div><div className="s">{a.status}</div></div>
              <Icon name="right" size="sm" />
            </div>
          ))}
      </div>
    </Dialog>
  );
}
