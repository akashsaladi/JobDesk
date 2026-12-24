// More tools: everything that is not a daily screen, in one place.
import { useState } from "react";
import { useApp } from "../state";
import { call } from "../engine";
import { Icon } from "../icons";
import { Dialog } from "../ui/bits";
import { fail } from "../ui/notify";
import { isPhone } from "../os";

export default function Tools() {
  const { go, person } = useApp();
  const [health, setHealth] = useState<any>(null);
  const [checking, setChecking] = useState(false);
  const check = async () => {
    setChecking(true);
    try { setHealth(await call(person, "doctor")); } catch (e) { fail("Could not run the check", e); } finally { setChecking(false); }
  };
  const tools: [string, string, string, () => void][] = [
    // On a phone the shelf has a tab of its own, and the LaTeX editor stays on the computer.
    ...(isPhone ? [] : [
      ["code", "LaTeX editor", "Open one of your resumes, or start a new one, and compile it with pdfLaTeX.", () => go({ name: "editor" })],
      ["shelf", "Resume shelf", "Your main resume and every version made for a job.", () => go({ name: "shelf" })],
    ] as [string, string, string, () => void][]),
    ["mic", "Interview prep", "Questions, stories and research for an upcoming interview.", () => go({ name: "prep" })],
    ["send", "Follow-ups", "Who to nudge, and when.", () => go({ name: "followups" })],
    ["chart", "Insights", "Your funnel and the skills to learn next.", () => go({ name: "insights" })],
    ["user", "My profile", "The resume every check and tailored resume is built from.", () => go({ name: "me" })],
    ["folder", "Open my files", "Reports, resumes, letters and photos, opened right here in Job Desk.", () => go({ name: "files" })],
    ["shield", "Health check", "Make sure everything Job Desk needs is set up.", check],
    ...(isPhone ? [["gear", "Settings", "Your computer, the copy on this phone, and the look.", () => go({ name: "settings" })] as [string, string, string, () => void]] : []),
  ];
  return (
    <div className="page on">
      <h1>More tools</h1>
      <p className="lead">Everything else Job Desk can do.</p>
      <div className="grid wide">
        {tools.map(([icon, title, text, run]) => (
          <div key={title} className="card tool" role="button" tabIndex={0} style={{ cursor: "pointer", display: "flex", gap: 14 }} onClick={run} onKeyDown={(e) => e.key === "Enter" && run()}>
            <div className="badge b-brand" style={{ margin: 0, width: 44, height: 44 }}><Icon name={icon} /></div>
            <div><h2 style={{ margin: 0 }}>{title}</h2><p className="small" style={{ margin: "4px 0 0" }}>{text}</p></div>
          </div>
        ))}
      </div>
      <Dialog open={checking || !!health} onClose={() => setHealth(null)} label="Health check" wide>
        <h2>Health check</h2>
        {!health ? <p className="small"><Icon name="loader" size="sm" className="spin" /> Checking… this takes about 10 seconds.</p> : (
          <>
            <p>{health.onboardingNeeded ? "Some setup is missing." : "Everything needed is in place."}</p>
            {[...(health.missing ?? []).map((m: string) => `Missing: ${m}`), ...(health.unpersonalized ?? []).map((u: any) => `${u.path}: ${u.impact ?? u.reason}`), ...(health.warnings ?? [])].map((w: string, i: number) => (
              <div key={i} className="row" style={{ gap: 8, alignItems: "flex-start", marginBottom: 6 }}><Icon name="alert" size="sm" style={{ color: "var(--warn)" }} /><span className="small">{String(w)}</span></div>
            ))}
            <div className="row" style={{ justifyContent: "flex-end", marginTop: 12 }}><button className="btn primary" onClick={() => setHealth(null)}>Done</button></div>
          </>
        )}
      </Dialog>
    </div>
  );
}
