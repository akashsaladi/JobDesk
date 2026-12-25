// Help: the first steps for someone new, with buttons that do them, then short answers.
import { useEffect, useState, type ReactNode } from "react";
import { openUrl } from "@tauri-apps/plugin-opener";
import { useApp } from "../state";
import { call } from "../engine";
import { isPhone, latexApp } from "../os";
import { Icon } from "../icons";
import { AiChoice } from "../ui/AiChoice";
import "../ui/ai-choice.css";
import { ByHand, openSetup, useTools } from "../ui/Installs";
import { reportBug } from "../report";
import { fail } from "../ui/notify";

const SITE = "https://github.com/akashsaladi/JobDesk";

export default function Help() {
  const { person, data, go } = useApp();
  const { tools, check } = useTools(true);
  const [others, setOthers] = useState<string[]>([]);
  useEffect(() => {
    call<{ clis?: { id: string; name: string; installed: boolean }[] }>(person, "clis").then((r) => setOthers((r.clis ?? []).filter((c) => c.installed).map((c) => c.name)), () => {});
  }, [person]);
  const ai = !!(tools?.claude || tools?.antigravity || tools?.codex) || others.length > 0;

  return (
    <div className="page on">
      <h1>Help</h1>
      <p className="lead">New here? Do these in order. Each one takes a few minutes.</p>

      <div className="card" style={{ marginBottom: 16 }}>
        <h2>First steps</h2>
        {!isPhone && <>
          <div style={{ padding: "4px 0 6px" }}>
            <b>1. Choose an AI assistant{ai && <span style={{ color: "var(--ok)" }}> · Installed</span>}</b>
            <p className="small" style={{ margin: "2px 0 12px" }}>{others.length ? `Found on this computer: ${others.join(", ")}.` : "It scores jobs and writes resumes, on your own account with its maker. No Claude plan? Antigravity works with a free Google account."}</p>
            <AiChoice person={person} tools={tools} />
          </div>
          <Step n={2} done={!!tools?.pdflatex} title={`Install ${latexApp} (optional)`} text="Only the Simple and Classic templates need it. It is free and takes about 5 minutes. Web page templates work without it."
            action={tools && !tools.pdflatex && <button className="btn" onClick={() => openSetup("install-latex")}>Install {latexApp}</button>}>
            {tools && !tools.pdflatex && <ByHand kind="install-latex" />}
          </Step>
        </>}
        <Step n={isPhone ? 1 : 3} title="Add your resume" text="Import a PDF, Word or LaTeX file, or paste the text. Every resume is made from it, and nothing is added to it." action={<button className="btn" onClick={() => go({ name: "me" })}>My profile</button>} />
        <Step n={isPhone ? 2 : 4} done={data.applications.length > 0} title="Check your first job" text="Paste a job's link on Home and choose Check fit. After 2 to 4 minutes you get a score out of 5 and a report." action={<button className="btn" onClick={() => go({ name: "home" })}>Home</button>} />
        <Step n={isPhone ? 3 : 5} title="Make a resume and apply" text="Open the job, choose Make tailored resume and pick a template. Read the PDF, apply, then mark the job as applied." action={<button className="btn" onClick={() => go({ name: "jobs" })}>My jobs</button>} />
        {!isPhone && <button className="btn ghost" style={{ marginTop: 10 }} onClick={check}><Icon name="refresh" size="sm" />Check again</button>}
      </div>

      <div className="card" style={{ marginBottom: 16 }}>
        <h2>Common questions</h2>
        <Q q="An install window closed or showed an error">Open "Window didn't open or didn't work?" above, copy the command and run it yourself. You need an internet connection. This page notices by itself when it is installed.</Q>
        <Q q="It says no AI assistant is installed">Do step 1 above. Finding jobs and keeping track of them works without one. Scores, resumes and letters need it.</Q>
        <Q q="Does it cost anything?">Job Desk is free. Claude Code needs a paid Claude plan. Antigravity works with a free Google account and has a daily limit. Codex uses your ChatGPT account.</Q>
        <Q q="Which model should I use?">Start with Automatic. The assistant then uses its usual model. If its work missed something it should have seen, try a higher effort. If it still gets things wrong, choose a stronger model. Both can take longer and use more of your plan, so go back to Automatic, or to a smaller model, when your plan runs out too soon. You choose this in <button type="button" className="link-btn" onClick={() => go({ name: "settings" })}>Settings</button>, under Model and effort.</Q>
        <Q q="How do I edit the LaTeX?">Open Resume shelf and choose LaTeX code. Double-click a word in the PDF to go to that word in the code. The buttons above the code make text bold, add links and lists, and the PDF updates when you pause.</Q>
        <Q q="Where is my data?">In the folder you chose, on this computer. When the AI scores or writes something, your resume, profile and the job posting go to the company that makes it.</Q>
        <Q q="How long is a resume?">As long as what you put in your profile. Nothing is cut out to make it shorter.</Q>
        <Q q="How do I use it on my phone?">Install the Android app from the releases page. Then open Settings here, turn on Use Job Desk on your phone and choose Add a phone.</Q>
        <Q q="Does it send applications for me?">No. It can fill in a form, and you press Submit.</Q>
      </div>

      <div className="card" style={{ marginBottom: 16 }}>
        <h2>Something isn't working?</h2>
        <div className="setting">
          <div><b>Tell us about it</b><span className="small">Opens a short form on GitHub, with your version filled in. You need a free GitHub account, and everyone can read what you post, so leave out phone numbers, emails and resumes.</span></div>
          <button className="btn" onClick={() => reportBug().catch((e) => fail("The form could not be opened", e))}>Report a bug</button>
        </div>
      </div>

      <button className="btn" onClick={() => openUrl(`${SITE}#how-to-use`)}>Full guide</button>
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
