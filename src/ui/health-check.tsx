// The health check of More tools. It only says all is well when the engine really said so.
import { useEffect, useRef, useState } from "react";
import { call } from "../engine";
import { Icon } from "../icons";
import { Dialog } from "./bits";
import "./trust.css";

type Verdict = { available?: boolean; onboardingNeeded?: boolean; missing?: unknown[]; unpersonalized?: unknown[]; warnings?: unknown[] };
type State = { at: "running" | "unavailable" } | { at: "done"; verdict: Verdict } | { at: "failed"; why: string };
declare global { interface Window { /** Tests shorten the wait. */ __jdHealthLimit?: number } }

export function HealthCheck({ open, onClose, person }: { open: boolean; onClose: () => void; person: string }) {
  return <Dialog open={open} onClose={onClose} label="Health check" wide><Check person={person} onClose={onClose} /></Dialog>;
}

const words = (x: any): string => {
  if (typeof x === "string") return x;
  const said = x?.impact ?? x?.reason ?? x?.message;
  return x?.path ? `${x.path}${said ? `: ${said}` : ""}` : String(said ?? JSON.stringify(x));
};
const list = (x: unknown) => (Array.isArray(x) ? x.map(words) : []);

/** Drawn only while the dialog is open, so closing it drops an answer that comes late. */
function Check({ person, onClose }: { person: string; onClose: () => void }) {
  const [state, setState] = useState<State>({ at: "running" });
  const [turn, setTurn] = useState(0);
  const main = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    let on = true;
    const end = (s: State) => { if (on) { on = false; clearTimeout(t); setState(s); } };
    const t = setTimeout(() => end({ at: "unavailable" }), window.__jdHealthLimit ?? 20000);
    setState({ at: "running" });
    // Live: on a phone, an answer kept from before says nothing about now.
    call<Verdict>(person, "doctor", { live: true }).then(
      (v) => end(v?.available === true ? { at: "done", verdict: v } : { at: "unavailable" }),
      (e) => end({ at: "failed", why: e instanceof Error ? e.message : String(e) }));
    return () => { on = false; clearTimeout(t); };
  }, [person, turn]);
  // The button that had the focus is gone when the state changes.
  useEffect(() => { if ((turn > 0 || state.at !== "running") && document.activeElement === document.body) main.current?.focus(); }, [state.at, turn]);

  const v = state.at === "done" ? state.verdict : null;
  const parts: [string, string[]][] = v ? [["Missing", list(v.missing)], ["Not filled in yet", list(v.unpersonalized)], ["Good to know", list(v.warnings)]] : [];
  const incomplete = !!v && (v.onboardingNeeded !== false || parts[0][1].length > 0);
  const said = state.at === "running" ? "Checking… this can take about 10 seconds."
    : state.at === "unavailable" ? "The check didn't finish, so Job Desk can't say whether everything is set up."
      : state.at === "failed" ? "The check couldn't run, so Job Desk can't say whether everything is set up."
        : incomplete ? "Some setup is missing."
          : parts.some(([, items]) => items.length) ? "Nothing needed is missing, but these are worth a look."
            : "Everything needed is in place.";
  return (
    <div className="health" aria-busy={state.at === "running"}>
      <h2>Health check</h2>
      <p role="status" aria-live="polite">{state.at === "running" && <><Icon name="loader" size="sm" className="spin" /> </>}{said}</p>
      {state.at === "failed" && state.why && <p className="small said">{state.why}</p>}
      {parts.filter(([, items]) => items.length).map(([title, items]) => (
        <section key={title}>
          <h3>{title}</h3>
          <ul>{items.map((w, i) => <li key={i}><Icon name="alert" size="sm" /><span className="small">{w}</span></li>)}</ul>
        </section>
      ))}
      <div className="row" style={{ justifyContent: "flex-end", gap: 8, marginTop: 14 }}>
        {state.at === "running" ? <button ref={main} className="btn" onClick={onClose}>Cancel</button>
          : state.at === "done" ? <button ref={main} className="btn primary" onClick={onClose}>Done</button>
            : <><button className="btn" onClick={onClose}>Close</button><button ref={main} className="btn primary" onClick={() => setTurn((n) => n + 1)}>Try again</button></>}
      </div>
    </div>
  );
}
