// On Home for someone new: what is left to do before Job Desk can help. Goes away by itself
// after the first job, or when it is closed.
import { useEffect, useState } from "react";
import { useApp, store } from "../state";
import { call } from "../engine";
import { isPhone } from "../os";
import { Icon } from "../icons";
import "./ai-choice.css";

export function StartCard() {
  const { person, data, fresh, go } = useApp();
  const key = `started.${person}`;
  const [closed, setClosed] = useState(() => store.get(key, false));
  const [ai, setAi] = useState<boolean | null>(null);
  const [resume, setResume] = useState<boolean | null>(null);
  const show = !isPhone && !closed && fresh && data.applications.length === 0;
  useEffect(() => {
    if (!show) return;
    const look = () => {
      call<{ clis?: { installed: boolean }[] }>(person, "clis").then((r) => setAi((r.clis ?? []).some((c) => c.installed)), () => {});
      call<{ content?: string; exists?: boolean }>(person, "cv").then((r) => setResume(r.exists !== false && (r.content ?? "").trim().length > 150), () => setResume(null));
    };
    look();
    window.addEventListener("focus", look);
    return () => window.removeEventListener("focus", look);
  }, [show, person]);
  if (!show) return null;
  const Row = ({ done, text, label, to }: { done: boolean; text: string; label: string; to: "help" | "me" }) => (
    <li className={done ? "done" : ""}><Icon name={done ? "check-c" : "arrow"} size="sm" /><span>{text}</span>{!done && <button className="btn" onClick={() => go({ name: to })}>{label}</button>}</li>
  );
  return (
    <div className="card start-card">
      <div className="row between"><h2 style={{ margin: 0 }}>Get started</h2><button className="btn ghost" aria-label="Close" onClick={() => { setClosed(true); store.set(key, true); }}><Icon name="x" size="sm" /></button></div>
      <ul>
        <Row done={!!ai} text="Choose an AI assistant. Antigravity works with a free Google account." label="Set it up" to="help" />
        <Row done={!!resume} text="Add your resume, from a PDF, Word or LaTeX file." label="Add it" to="me" />
        <li><Icon name="arrow" size="sm" /><span>Paste a job's link below and choose <b>Check fit</b>.</span></li>
      </ul>
    </div>
  );
}
