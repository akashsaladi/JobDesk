// Interview prep: guides career-ops' interview-prep mode writes, one per company and role.
import { useCallback, useEffect, useMemo, useState } from "react";
import { useApp, type Application } from "../state";
import { call, latex } from "../engine";
import { cliId, task } from "../runs";
import { Icon } from "../icons";
import { Dialog, Empty, Skeleton } from "../ui/bits";
import { Markdown } from "../ui/Markdown";
import { fail } from "../ui/notify";
import Stories from "./prep/Stories";
import Practice from "./prep/Practice";
import Tests from "./prep/Tests";
import Plan from "./prep/Plan";
import Questions from "./prep/Questions";
import After from "./prep/After";
import { usePrepTab, type PrepTab } from "./prep/common";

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
  const [text, setText] = useState("");
  const [pick, setPick] = useState(false);
  const [tab, setTabState] = useState<Tab>(lastTab);
  const setTab = (t: Tab) => { lastTab = t; setTabState(t); };
  usePrepTab(setTab);

  const load = useCallback(async () => {
    try {
      const r = await call<{ files: F[] }>(person, "output");
      const g = r.files.filter((f) => /^interview-prep\/[^/]+\.md$/.test(f.path) && !/\.bak\.md$/.test(f.path)).sort((a, b) => b.mtime - a.mtime);
      setFiles(g);
      setOpen((o) => o ?? g.find((f) => !/story-bank/.test(f.path))?.path ?? null);
    } catch (e) { setFiles([]); fail("Could not list your prep guides", e); }
  }, [person]);
  useEffect(() => { load(); }, [load]);
  useEffect(() => {
    if (!open) return;
    setText("");
    call<string>(person, "output", { query: { file: open } }).then((t) => setText(t || "This guide is empty.")).catch((e) => setText(`Could not open this guide. ${e}`));
  }, [open, person]);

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

  const guides = files?.filter((f) => !/story-bank/.test(f.path)) ?? [];
  const bank = files?.find((f) => /story-bank/.test(f.path));
  return (
    <div className="page on">
      <div className="row between">
        <div><h1>Interview prep</h1><p className="lead">Likely questions, the stories to tell, and what to read up on, for each interview.</p></div>
        {tab === "guides" && <button className="btn primary pill" onClick={() => setPick(true)}>Prepare for an interview<span className="arr"><Icon name="plus" size="sm" /></span></button>}
      </div>
      <div className="tabs">{TABS.map(([k, label]) => <button key={k} className={`tab${tab === k ? " on" : ""}`} onClick={() => setTab(k)}>{label}</button>)}</div>
      {tab === "stories" ? <Stories /> : tab === "practice" ? <Practice /> : tab === "tests" ? <Tests /> : tab === "plan" ? <Plan /> : tab === "questions" ? <Questions /> : tab === "after" ? <After /> : !files ? <Skeleton rows={3} /> : guides.length === 0 && !bank
        ? <Empty icon="mic" title="No prep guides yet"><p className="small">Got an interview? Pick the job and Job Desk researches the company and writes a guide. It takes about 5 minutes.</p></Empty>
        : <div className="prep-guides">
            <div className="stack" style={{ gap: 4 }}>
              {guides.map((f) => <button key={f.path} className={`file${open === f.path ? " on" : ""}`} style={{ border: 0, textAlign: "left" }} onClick={() => setOpen(f.path)}><Icon name="doc" size="sm" />{title(f.path)}</button>)}
              {bank && <button className="file" style={{ border: 0, background: "none", textAlign: "left", marginTop: 10 }} onClick={() => setTab("stories")}><Icon name="book" size="sm" />My stories</button>}
            </div>
            <div className="card md" style={{ minWidth: 0 }}>{open ? (text ? <Markdown text={text} /> : <Skeleton rows={6} />) : <p className="small">Pick a guide.</p>}</div>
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
      <input className="input" placeholder="Search company or role" value={q} onChange={(e) => setQ(e.target.value)} style={{ marginBottom: 10 }} />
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
