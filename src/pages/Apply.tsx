import { useEffect, useState } from "react";
import { openUrl } from "@tauri-apps/plugin-opener";
import { Icon } from "../icons";
import { call } from "../engine";
import { useApp } from "../state";
import { Dialog } from "../ui/bits";
import { notify, fail } from "../ui/notify";
import { confetti } from "../ui/celebrate";
import {
  useApply, startApply, watch, setOpener, draft, stopDraft, setAnswer, fill, front, rescan, reach, poll, finish, retry, checkApply, leftForYou, isConsent,
  type Apply as ApplyState, type ApplyField,
} from "../apply";
import "./apply.css";

const STEPS = ["Open the form", "Check answers", "Fill the form", "You submit"];
const stepOf = (s: ApplyState["stage"]) => (s === "opening" || s === "find" || s === "driving" ? 0 : s === "drafting" || s === "review" ? 1 : s === "filling" ? 2 : 3);

export default function Apply({ n }: { n: string }) {
  const { data, person, go, refresh } = useApp();
  const job = data.applications.find((x) => x.n === n);
  const ap = useApply(person, n);
  const [ready, setReady] = useState<{ ready: boolean; why?: string; browser?: string } | null>(null);
  const [ask, setAsk] = useState<"" | "reach" | "submitted">("");

  useEffect(() => { checkApply(person).then(setReady, () => setReady({ ready: false, why: "engine" })); }, [person]);
  useEffect(() => (ap ? watch(ap.key) : undefined), [ap?.key]);
  useEffect(() => setOpener((key) => go({ name: "apply", n: key.split("#")[1] })), [go]);
  // While the form is with the person, notice if they close its window.
  useEffect(() => {
    if (!ap || ap.stage !== "handed") return;
    const t = setInterval(() => poll(ap.key), 8000);
    return () => clearInterval(t);
  }, [ap?.key, ap?.stage]);

  if (!job) return <div className="page on"><h1>Job not found</h1><button className="btn" onClick={() => go({ name: "jobs" })}>Back to my jobs</button></div>;
  const url = job.applyLink || job.url;

  const markApplied = async (e?: React.MouseEvent) => {
    const r = (e?.currentTarget as HTMLElement | undefined)?.getBoundingClientRect();
    try {
      if (job.status !== "Applied") await call(person, "status", { method: "POST", body: { n: job.n, status: "Applied", expectStatus: job.status } });
      if (ap) await finish(ap.key, true);
      await refresh();
      if (r) confetti(r.left + r.width / 2, r.top);
      notify({ type: "ok", title: `${job.company}: Applied`, desc: "Saved to your tracker." });
    } catch (err) {
      fail("Could not save the change", (err as Error).message);
    }
  };

  return (
    <div className="page on apply-page">
      <div className="row between" style={{ alignItems: "flex-start", marginBottom: 4 }}>
        <div style={{ minWidth: 0 }}>
          <h1>Apply to {job.company}</h1>
          <p className="lead" style={{ marginBottom: 0 }}>{job.role}</p>
        </div>
        <button className="btn ghost" onClick={() => go({ name: "job", n })}><Icon name="left" size="sm" />Back to the job</button>
      </div>

      {ap && ap.stage !== "done" && (
        <div className="steps" style={{ margin: "20px 0 8px" }}>
          {STEPS.map((s, i) => { const at = stepOf(ap.stage); return <div key={s} className={`st${i < at ? " done" : i === at ? " now" : ""}`}><div className="dot">{i < at ? <Icon name="check" size="sm" /> : i + 1}</div>{s}</div>; })}
        </div>
      )}

      {!ap && <Start ready={ready} url={url} onStart={() => startApply({ person, n, company: job.company, role: job.role, url: url! })} onSite={() => url && openUrl(url)} />}
      {ap && <Body ap={ap} url={url} onReach={() => setAsk("reach")} onSubmitted={() => setAsk("submitted")} onDone={() => go({ name: "job", n })} />}

      <Dialog open={ask === "reach"} onClose={() => setAsk("")} kind="alert" label="Let AI find the form">
        <div className="badge b-brand"><Icon name="zap" size="lg" /></div>
        <h3>Let AI find the form?</h3>
        <p>AI will click through this page (for example its Apply button) until the application form shows, then stop. It never presses Submit, signs in or ticks consent boxes. This uses a few AI steps.</p>
        <div className="actions"><button className="btn" onClick={() => setAsk("")}>Cancel</button><button className="btn primary" onClick={() => { setAsk(""); if (ap) reach(ap.key); }}>Find the form</button></div>
      </Dialog>

      <Dialog open={ask === "submitted"} onClose={() => setAsk("")} kind="alert" label="Mark as applied">
        <div className="badge b-ok"><Icon name="send" size="lg" /></div>
        <h3>Did you press Submit?</h3>
        <p>Only mark it once you have submitted the application in the browser window yourself and the site said it was sent.</p>
        <div className="actions"><button className="btn" onClick={() => setAsk("")}>Not yet</button>
          <button className="btn primary" onClick={(e) => { setAsk(""); markApplied(e); }}>Yes, I submitted it</button></div>
      </Dialog>
    </div>
  );
}

function Start({ ready, url, onStart, onSite }: { ready: { ready: boolean; why?: string; browser?: string } | null; url?: string; onStart: () => void; onSite: () => void }) {
  return (
    <div className="two" style={{ marginTop: 18 }}>
      <div className="card">
        <h2>Job Desk fills the form. You press Submit.</h2>
        <ul className="check-list apply-how">
          <li><Icon name="ext" size="sm" className="ic" /><span>Job Desk opens their real application form in a browser window.</span></li>
          <li><Icon name="zap" size="sm" className="ic" /><span>AI drafts an answer for each question from your resume and profile. Questions about visas, salary, background or personal details, and essay questions you haven't saved an answer for, are left for you.</span></li>
          <li><Icon name="pen" size="sm" className="ic" /><span>You check and change the answers here.</span></li>
          <li><Icon name="check-c" size="sm" className="ic" /><span>Job Desk types them into the form, attaches the resume you made or picked for this job and shows you the window.</span></li>
          <li><Icon name="shield" size="sm" className="ic" /><span>Signing in, cookie and consent boxes, any "I'm not a robot" check and the Submit button are always yours.</span></li>
        </ul>
        {ready && !ready.ready && (
          <div className="apply-note warn" style={{ marginTop: 14 }}>
            <Icon name="alert" size="sm" />
            <div>{ready.why === "browser"
              ? <>Assisted apply needs Google Chrome or Microsoft Edge on this computer. Install one, then come back.</>
              : <>This copy of Job Desk can't apply for you yet: its engine needs an update first. You can still apply on their site.</>}</div>
          </div>
        )}
        <div className="row" style={{ marginTop: 16, flexWrap: "wrap" }}>
          <button className="btn primary big" disabled={!url || !ready?.ready} onClick={onStart}><Icon name="send" size="sm" />Open the form and draft answers</button>
          <button className="btn big" disabled={!url} onClick={onSite}><Icon name="ext" size="sm" />Apply on their site instead</button>
        </div>
        {!url && <p className="hint" style={{ marginTop: 8 }}>This job has no link to its posting.</p>}
        {ready?.browser && <p className="hint" style={{ marginTop: 8 }}>Uses {ready.browser}, in its own window, without your saved sign-ins.</p>}
      </div>
      <div className="card">
        <h2>Good to know</h2>
        <p className="small">Make a resume for this job first, or pick one you have, on the job's page. Job Desk attaches it to the form. Without one, attach a resume yourself in the window.</p>
        <p className="small">You can use the rest of Job Desk while the form is open. Come back here from the job's page.</p>
      </div>
    </div>
  );
}

function Body({ ap, url, onReach, onSubmitted, onDone }: { ap: ApplyState; url?: string; onReach: () => void; onSubmitted: () => void; onDone: () => void }) {
  const issues = ap.issues.filter((i) => i.level !== "info" || i.code === "multi-step" || i.code === "consent-banner");
  if (ap.stage === "opening") return <Working title="Opening the application form…" desc="Job Desk opens it in a browser window kept out of the way while it reads the questions. This takes up to a minute." onStop={() => finish(ap.key, false)} />;
  if (ap.stage === "driving") return <Working title="AI is looking for the form…" desc="It stops as soon as the application form shows." log={ap.log} />;
  if (ap.stage === "drafting") return <Working title="Drafting your answers…" desc="AI is reading your resume and profile and writing an answer for each question. This usually takes one to three minutes. You can use the rest of Job Desk meanwhile." log={ap.log} onStop={() => stopDraft(ap.key)} />;
  if (ap.stage === "filling") return <Working title="Filling the form…" desc="Typing your answers into their form and attaching your resume." />;
  if (ap.stage === "done") return (
    <div className="card empty-state" style={{ marginTop: 18 }}>
      <div className="badge b-ok"><Icon name="check-c" size="lg" /></div><h2>Marked as applied</h2>
      <p>Good luck. It now shows as Applied in My jobs.</p>
      <button className="btn primary" onClick={onDone}>Back to the job</button>
    </div>
  );
  if (ap.stage === "blocked" || ap.stage === "error") return (
    <div className="card" style={{ marginTop: 18 }}>
      <div className="row" style={{ alignItems: "flex-start" }}>
        <div className="badge b-warn" style={{ marginBottom: 0 }}><Icon name="alert" size="lg" /></div>
        <div style={{ flex: 1 }}>
          <h2>{ap.stage === "blocked" ? "Job Desk can't fill this form" : "That didn't work"}</h2>
          <p className="small">{ap.error}</p>
          <div className="row" style={{ marginTop: 12, flexWrap: "wrap" }}>
            {url && <button className="btn primary" onClick={() => openUrl(url)}><Icon name="ext" size="sm" />Apply on their site</button>}
            <button className="btn" onClick={() => retry(ap.key)}><Icon name="refresh" size="sm" />Try again</button>
            <button className="btn ghost" onClick={() => finish(ap.key, false)}>Close</button>
          </div>
        </div>
      </div>
    </div>
  );
  if (ap.stage === "find") return (
    <div className="card" style={{ marginTop: 18 }}>
      <h2>Job Desk can't see the form on this page</h2>
      <p className="small">The posting probably needs a click (like "Apply") before the form shows. Go to the form in the browser window, then let Job Desk read it.</p>
      {ap.error && <Note kind="warn">{ap.error}</Note>}
      {ap.note && <Note kind="info">{ap.note}</Note>}
      <div className="row" style={{ marginTop: 14, flexWrap: "wrap" }}>
        <button className="btn" onClick={() => front(ap.key)}><Icon name="ext" size="sm" />Show the window</button>
        <button className="btn primary" disabled={!!ap.busy} onClick={() => rescan(ap.key)}><Icon name="scan" size="sm" />{ap.busy ? "Reading…" : "I'm on the form, read it"}</button>
        <button className="btn ghost" onClick={onReach}><Icon name="zap" size="sm" />Let AI find it</button>
        <button className="btn ghost" onClick={() => finish(ap.key, false)}>Cancel</button>
      </div>
    </div>
  );

  // review and handed
  const handed = ap.stage === "handed";
  return (
    <div className="two" style={{ marginTop: 18 }}>
      <div className="card" style={{ minWidth: 0 }}>
        {handed ? <Left ap={ap} /> : <>
          <div className="row between" style={{ marginBottom: 6 }}>
            <h2 style={{ margin: 0 }}>{ap.title || "Application form"}{ap.page > 1 ? ` (page ${ap.page})` : ""}</h2>
            <button className="btn ghost" onClick={() => draft(ap.key)}><Icon name="zap" size="sm" />Draft again</button>
          </div>
          <p className="small" style={{ marginTop: 0 }}>Check every answer. Job Desk types these into the real form; it never presses Submit.</p>
          {ap.error && <Note kind="warn">{ap.error}</Note>}
          {ap.note && <Note kind="info">{ap.note}</Note>}
          {issues.map((i, k) => <Note key={k} kind={i.level === "info" ? "info" : "warn"}>{i.message}</Note>)}
          <div className="stack apply-fields">
            {ap.fields.map((f) => <FieldRow key={f.id} f={f} ap={ap} />)}
          </div>
        </>}
      </div>
      <div className="stack">
        <div className="card split-actions">
          {handed ? <>
            <button className="btn primary full" onClick={onSubmitted}><Icon name="check" size="sm" />I submitted it</button>
            <button className="btn full" onClick={() => front(ap.key)}><Icon name="ext" size="sm" />Show the form window</button>
            <button className="btn full left" disabled={!!ap.busy} onClick={() => rescan(ap.key)}><Icon name="scan" size="sm" />{ap.busy ? "Reading…" : "Read the next page"}</button>
            <button className="btn full left" onClick={() => fill(ap.key)}><Icon name="refresh" size="sm" />Fill it again</button>
            <button className="btn ghost full left" onClick={() => finish(ap.key, false)}><Icon name="x" size="sm" />I didn't submit, close it</button>
          </> : <>
            <button className="btn primary full" disabled={!ap.fields.length} onClick={() => fill(ap.key)}><Icon name="send" size="sm" />Fill the form</button>
            <button className="btn full" onClick={() => front(ap.key)}><Icon name="ext" size="sm" />Show the window</button>
            <button className="btn ghost full left" onClick={() => finish(ap.key, false)}><Icon name="x" size="sm" />Cancel</button>
          </>}
          {!ap.windowOpen && <p className="hint">The form window is closed. If you didn't submit, start again.</p>}
        </div>
        {ap.shot && <div className="card apply-shot"><div className="small">Their form, as Job Desk read it</div><img src={ap.steps.at(-1)?.thumb ?? ap.shot} alt="The application form" /></div>}
      </div>
    </div>
  );
}

/** What is left for the person once the form is filled. */
function Left({ ap }: { ap: ApplyState }) {
  const has = (c: string) => ap.issues.some((i) => i.code === c);
  const labels = (c: string) => ap.issues.filter((i) => i.code === c).flatMap((i) => i.labels ?? []);
  const boxes = ap.fields.filter(leftForYou);
  const consent = boxes.filter(isConsent);
  const files = ap.fields.filter((f) => f.type === "file" && !ap.steps.some((s) => s.fieldId === f.id && s.ok));
  // Questions Job Desk left for the person and they left blank here too.
  const blanks = ap.fields.filter((f) => ap.flagged.includes(f.id) && f.type !== "file" && !leftForYou(f) && !(ap.answers[f.id] ?? "").trim());
  const mine = new Set(boxes.map((f) => clean(f.label)));
  const empty = labels("required-empty").map(clean).filter((l) => !mine.has(l));
  const warns = ap.issues.filter((i) => i.level !== "info" && i.code !== "required-empty" && i.code !== "captcha-present");
  const ok = ap.steps.filter((s) => s.ok).length;
  return <>
    <h2 style={{ marginTop: 0 }}>The form is filled. The rest is yours.</h2>
    <p className="small" style={{ marginTop: 0 }}>Job Desk filled {ok} of {ap.steps.length} answers{ap.cvAttached ? " and attached your resume" : ""}, and brought the browser window to the front. Finish there:</p>
    {ap.note && <Note kind="info">{ap.note}</Note>}
    <ol className="apply-left">
      <li><b>Sign in</b> if the site asks you to. Job Desk never types passwords.</li>
      {has("consent-banner") && <li><b>Choose your cookie setting</b> on the cookie banner. Job Desk left it for you.</li>}
      {boxes.length > 0 && <li><b>Tick the boxes yourself</b> where they apply{consent.length ? ", including the consent ones" : ""}: {boxes.map((f) => clean(f.label)).join("; ")}.</li>}
      <li>{has("captcha-present") ? <b>Solve the "I'm not a robot" check.</b> : <b>Solve any "I'm not a robot" check</b>} if one shows.</li>
      {(empty.length > 0 || blanks.length > 0) && <li><b>Fill what's still empty:</b> {[...new Set([...empty, ...blanks.map((f) => clean(f.label))])].slice(0, 8).join("; ")}.</li>}
      {files.length > 0 && <li><b>Attach</b> {files.map((f) => clean(f.label)).join(", ")} yourself{!ap.cvAttached && files.some((f) => /resume|cv/i.test(f.label)) ? ". No resume was found for this job" : ""}.</li>}
      {has("multi-step") && <li><b>More pages:</b> after you press Continue in the window, press "Read the next page" here and Job Desk fills that page too.</li>}
      <li><b>Read every answer once more, then press Submit</b> in the window. Come back and press "I submitted it".</li>
    </ol>
    {warns.map((i, k) => <Note key={k} kind="warn">{i.message}</Note>)}
  </>;
}

const clean = (s: string) => s.replace(/\s*\*\s*$/, "").trim();

function FieldRow({ f, ap }: { f: ApplyField; ap: ApplyState }) {
  const v = ap.answers[f.id] ?? "";
  const flagged = ap.flagged.includes(f.id) && !v && !ap.edited.includes(f.id);
  const label = <span className="fld-label">{clean(f.label) || "Unnamed field"}{f.required && <span className="req" aria-hidden> *</span>}</span>;
  if (f.type === "file") {
    const resume = /resume|cv|curriculum/i.test(f.label);
    return <div className="fld apply-fld">{label}<div className="apply-fixed"><Icon name="doc" size="sm" />{resume && ap.cvAttached ? "This job's resume is attached here." : "Attach this yourself in the window."}</div></div>;
  }
  if (leftForYou(f)) return <div className="fld apply-fld">{label}<div className="apply-fixed"><Icon name="shield" size="sm" />{isConsent(f) ? "A consent box: you tick it yourself in the window." : "You tick this yourself in the window, if it applies."}</div></div>;
  const change = (x: string) => setAnswer(ap.key, f.id, x);
  const opts = f.options ?? [];
  return (
    <label className="fld apply-fld">
      {label}
      {opts.length && f.type !== "checkbox"
        ? <select className="input" value={v} onChange={(e) => change(e.target.value)}><option value="">Leave empty</option>{opts.map((o) => <option key={o} value={o}>{o}</option>)}{v && !opts.includes(v) && <option value={v}>{v}</option>}</select>
        : f.type === "textarea"
          ? <textarea className="input" rows={Math.min(10, Math.max(3, Math.ceil(v.length / 90)))} value={v} onChange={(e) => change(e.target.value)} />
          : <input className="input" value={v} onChange={(e) => change(e.target.value)} placeholder={opts.length ? `Choose from: ${opts.join(", ")}` : undefined} />}
      {flagged && <span className="fld-hint">Left for you to answer. Job Desk doesn't guess answers to questions like this.</span>}
    </label>
  );
}

function Working({ title, desc, log, onStop }: { title: string; desc: string; log?: string[]; onStop?: () => void }) {
  return (
    <div className="card" style={{ marginTop: 18 }}>
      <div className="run-row"><Icon name="loader" className="spin" /><div style={{ flex: 1, minWidth: 0 }}><b>{title}</b><div className="small">{desc}</div></div>{onStop && <button className="btn ghost" onClick={onStop}>Stop</button>}</div>
      {log && log.length > 0 && <pre className="apply-log">{log.slice(-6).join("\n")}</pre>}
    </div>
  );
}

function Note({ kind, children }: { kind: "warn" | "info"; children: React.ReactNode }) {
  return <div className={`apply-note ${kind}`}><Icon name={kind === "warn" ? "alert" : "bell"} size="sm" /><div>{children}</div></div>;
}
