// The job page's "Write" card: AI drafts for this job, each in its own panel.
import { useCallback, useEffect, useRef, useState } from "react";
import { useApp, type Application } from "../../state";
import { Icon } from "../../icons";
import { Dialog } from "../../ui/bits";
import { AnswersDraft } from "./AnswersDraft";
import { TextDraft } from "./TextDraft";
import { KINDS, keyOf, listSaved, takeOpenAsk, useLive, useOpenAsk, type DraftJob, type DraftKind } from "./drafts";
import "./drafts.css";

export function WriteMenu({ job, report }: { job: Application; report: string | null }) {
  const { person, go } = useApp();
  const [open, setOpen] = useState<DraftKind | null>(null);
  const openRef = useRef(open);
  openRef.current = open;
  const [saved, setSaved] = useState<Set<string>>(new Set());

  const loadSaved = useCallback(() => {
    if (!report) return;
    listSaved(person, report).then((r) => setSaved(new Set(Object.keys(r ?? {})))).catch(() => {});
  }, [person, report]);
  useEffect(() => { loadSaved(); }, [loadSaved]);
  // Arrived from a "draft is ready" notification: open that draft.
  const ask = useOpenAsk();
  useEffect(() => { if (report) { const k = takeOpenAsk(person, report); if (k) setOpen(k); } }, [ask, person, report]);

  if (!report) return null;
  const dj: DraftJob = { person, report, n: job.n, company: job.company, role: job.role, go: (n) => go({ name: "job", n }), isOpen: () => openRef.current !== null };
  const close = () => setOpen(null);
  return (
    <div className="card jd-menu">
      <h2>Write</h2>
      <div className="stack" style={{ gap: 2 }}>
        {KINDS.map((k) => <Item key={k.kind} person={person} report={report} kind={k.kind} icon={k.icon} title={k.title} saved={saved.has(k.kind)} onOpen={() => setOpen(k.kind)} />)}
      </div>
      <Dialog open={open !== null} onClose={close} wide label="Draft">
        {open === "answers" ? <AnswersDraft job={dj} /> : open ? <TextDraft key={open} job={dj} kind={open} onSaved={loadSaved} /> : null}
        <div className="actions" style={{ marginTop: 14 }}><button className="btn" onClick={close}>Close</button></div>
      </Dialog>
    </div>
  );
}

function Item({ person, report, kind, icon, title, saved, onOpen }: { person: string; report: string; kind: DraftKind; icon: string; title: string; saved: boolean; onOpen: () => void }) {
  const st = useLive(keyOf(person, report, kind));
  const state = st.running ? "Drafting…" : st.text || st.answers ? "Ready" : st.error ? "Failed" : saved ? "Saved" : "";
  return (
    <button className="btn ghost full left jd-item" onClick={onOpen}>
      <Icon name={st.running ? "loader" : icon} size="sm" className={st.running ? "spin" : undefined} />
      <span className="jd-item-t">{title}</span>
      {state && <span className={`jd-tag${st.error ? " bad" : st.text || st.answers ? " new" : ""}`}>{state}</span>}
    </button>
  );
}
