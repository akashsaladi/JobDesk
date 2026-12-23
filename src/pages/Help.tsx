// Help: the first steps for someone new, with buttons that do them, then short answers.
import { useEffect, useState, type ReactNode } from "react";
import { openUrl } from "@tauri-apps/plugin-opener";
import { useApp } from "../state";
import { call } from "../engine";
import { isPhone, latexApp } from "../os";
import { Icon } from "../icons";
import { ByHand, openSetup, useTools } from "../ui/Installs";

const SITE = "https://github.com/akashsaladi/JobDesk";

export default function Help() {
  const { person, data, go } = useApp();
  const { tools, check } = useTools(true);
  const [others, setOthers] = useState<string[]>([]);
  useEffect(() => {
    call<{ clis?: { id: string; name: string; installed: boolean }[] }>(person, "clis").then((r) => setOthers((r.clis ?? []).filter((c) => c.installed && c.id !== "claude").map((c) => c.name)), () => {});
  }, [person]);
  const ai = !!tools?.claude || others.length > 0;

  return (
    <div className="page on">
      <h1>Help</h1>
      <p className="lead">New here? Do these in order. Each one takes a few minutes.</p>

      <div className="card" style={{ marginBottom: 16 }}>
        <h2>First steps</h2>
        {!isPhone && <>
          <Step n={1} done={ai} title="Install an AI assistant" text={others.length && !tools?.claude ? `Found: ${others.join(", ")}. Choose it in Settings.` : "Job Desk uses it to score jobs and write resumes. Claude Code is the easiest to set up."}
            action={!ai && tools && <button className="btn" onClick={() => openSetup("install-claude")}>Install Claude Code</button>}>
            {!ai && tools && <ByHand kind="install-claude" />}
          </Step>
          <Step n={2} title="Sign in to it" text="A window opens. Sign in with your own Claude account, then type /exit in it. Settings shows which account is in use."
            action={<button className="btn" disabled={!tools?.claude} onClick={() => openSetup("login-claude")}>Sign in</button>}>
            {tools?.claude && <ByHand kind="login-claude" />}
          </Step>
          <Step n={3} done={!!tools?.pdflatex} title={`Install ${latexApp} (optional)`} text="Only the Simple and Classic templates need it. It is free and takes about 5 minutes. Web page templates work without it."
            action={tools && !tools.pdflatex && <button className="btn" onClick={() => openSetup("install-latex")}>Install {latexApp}</button>}>
            {tools && !tools.pdflatex && <ByHand kind="install-latex" />}
          </Step>
        </>}
        <Step n={isPhone ? 1 : 4} title="Add your resume" text="Import a PDF, Word or LaTeX file, or paste the text. Every resume is made from it, and nothing is added to it." action={<button className="btn" onClick={() => go({ name: "me" })}>My profile</button>} />
        <Step n={isPhone ? 2 : 5} done={data.applications.length > 0} title="Check your first job" text="Paste a job's link on Home and choose Check fit. After 2 to 4 minutes you get a score out of 5 and a report." action={<button className="btn" onClick={() => go({ name: "home" })}>Home</button>} />
        <Step n={isPhone ? 3 : 6} title="Make a resume and apply" text="Open the job, choose Make tailored resume and pick a template. Read the PDF, apply, then mark the job as applied." action={<button className="btn" onClick={() => go({ name: "jobs" })}>My jobs</button>} />
        {!isPhone && <button className="btn ghost" style={{ marginTop: 10 }} onClick={check}><Icon name="refresh" size="sm" />Check again</button>}
      </div>

      <div className="card" style={{ marginBottom: 16 }}>
        <h2>Common questions</h2>
        <Q q="An install window closed or showed an error">Open "Window didn't open or didn't work?" above, copy the command and run it yourself. You need an internet connection. This page notices by itself when it is installed.</Q>
        <Q q="It says no AI assistant is installed">Do steps 1 and 2 above. Finding jobs and keeping track of them works without one. Scores, resumes and letters need it.</Q>
        <Q q="Does it cost anything?">Job Desk is free. The AI assistant uses your own account with its maker, with that account's limits and price.</Q>
        <Q q="Where is my data?">In the folder you chose, on this computer. When the AI scores or writes something, your resume, profile and the job posting go to the company that makes it.</Q>
        <Q q="How long is a resume?">As long as what you put in your profile. Nothing is cut out to make it shorter.</Q>
        <Q q="How do I use it on my phone?">Install the Android app from the releases page. Then open Settings here, turn on Use Job Desk on your phone and choose Add a phone.</Q>
        <Q q="Does it send applications for me?">No. It can fill in a form, and you press Submit.</Q>
      </div>

      <div className="row" style={{ gap: 8, flexWrap: "wrap" }}>
        <button className="btn" onClick={() => openUrl(`${SITE}#how-to-use`)}>Full guide</button>
        <button className="btn" onClick={() => openUrl(`${SITE}/issues`)}>Report a problem</button>
      </div>
    </div>
  );
}

function Step({ n, done, title, text, action, children }: { n: number; done?: boolean; title: string; text: string; action?: ReactNode; children?: ReactNode }) {
  return (
    <div className="setting" style={{ alignItems: "flex-start" }}>
      <div style={{ minWidth: 0 }}>
        <b>{n}. {title}{done && <span style={{ color: "var(--ok)" }}> · Done</span>}</b>
        <span className="small">{text}</span>
        {children}
      </div>
      {action}
    </div>
  );
}
const Q = ({ q, children }: { q: string; children: ReactNode }) => <details style={{ padding: "8px 0" }}><summary style={{ cursor: "pointer", fontWeight: 600 }}>{q}</summary><p className="small" style={{ margin: "6px 0 0" }}>{children}</p></details>;
