// More tools: everything that is not a daily screen, in one place.
import { useState } from "react";
import { useApp } from "../state";
import { Icon } from "../icons";
import { asButton } from "../ui/bits";
import { HealthCheck } from "../ui/health-check";
import { isPhone } from "../os";

export default function Tools() {
  const { go, person } = useApp();
  const [health, setHealth] = useState(false);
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
    ["shield", "Health check", "Make sure everything Job Desk needs is set up.", () => setHealth(true)],
    ...(isPhone ? [["gear", "Settings", "Your computer, the copy on this phone, and the look.", () => go({ name: "settings" })] as [string, string, string, () => void]] : []),
  ];
  return (
    <div className="page on">
      <h1>More tools</h1>
      <p className="lead">Everything else Job Desk can do.</p>
      <div className="grid wide">
        {tools.map(([icon, title, text, run]) => (
          <div key={title} className="card tool" style={{ cursor: "pointer", display: "flex", gap: 14 }} {...asButton(run)}>
            <div className="badge b-brand" style={{ margin: 0, width: 44, height: 44 }}><Icon name={icon} /></div>
            <div><h2 style={{ margin: 0 }}>{title}</h2><p className="small" style={{ margin: "4px 0 0" }}>{text}</p></div>
          </div>
        ))}
      </div>
      <HealthCheck open={health} onClose={() => setHealth(false)} person={person} />
    </div>
  );
}
