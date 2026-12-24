// The window about a new version: what changed in it, and how the update is going.
import { useEffect, useState } from "react";
import { Icon } from "../icons";
import { isPhone } from "../os";
import { hideUpdate, look, openDownloads, showUpdate, startUpdates, turnUpdates, updateNow, updatesOn, useUpdate } from "../update";
import { Dialog } from "./bits";
import { Markdown } from "./Markdown";
import "./update.css";

export function UpdateHost() {
  const u = useUpdate();
  useEffect(() => startUpdates(), []);
  const going = u.step === "getting" || u.step === "waiting" || u.step === "installing";
  return (
    <Dialog open={u.open && !!u.version} onClose={hideUpdate} kind="alert" className="upd" label="A new version of Job Desk">
      <h3>Job Desk {u.version}</h3>
      <p>You have {u.have}. Your resumes, jobs and settings stay as they are.</p>
      {u.notes && <div className="upd-notes" tabIndex={0} aria-label="What's new"><Markdown text={u.notes} /></div>}
      {going && <div className="upd-go" role="status">
        <div className="bar"><b style={{ width: `${u.step === "getting" ? Math.max(3, u.pct) : 100}%` }} /></div>
        <span>{u.step === "getting" ? `Downloading… ${Math.round(u.pct)}%`
          : u.step === "waiting" ? `Downloaded. Waiting for this to finish: ${u.waitingFor}`
          : "Installing. Job Desk closes now and opens again by itself. Leave it until it does."}</span>
      </div>}
      {u.step === "failed" && <p className="upd-bad" role="alert">The update stopped: {u.error}</p>}
      {!going && !isPhone && u.step !== "failed" && <p className="small">Job Desk closes for a moment and opens again by itself. Finish what you are typing first.</p>}
      {isPhone && <p className="small">Open the downloaded file on your phone and choose Update.</p>}
      <div className="actions">
        {u.step === "installing" ? null : going ? <button className="btn" onClick={hideUpdate}>Keep working</button> : <>
          <button className="btn" onClick={hideUpdate}>Later</button>
          {u.step === "failed" && <button className="btn" onClick={openDownloads}>Download page</button>}
          <button className="btn primary" onClick={updateNow}>{isPhone ? "Download" : u.step === "ready" ? "Restart to update" : u.step === "failed" ? "Try again" : "Update now"}</button>
        </>}
      </div>
    </Dialog>
  );
}

/** The button in Settings: looks for a new version, or opens the one that was found. */
export function UpdateButton() {
  const u = useUpdate();
  const [busy, setBusy] = useState(false);
  if (u.version) return <button className="btn primary" onClick={showUpdate}><Icon name="download" size="sm" />Update to {u.version}</button>;
  return <button className="btn" disabled={busy} onClick={async () => { setBusy(true); await look(true); setBusy(false); }}><Icon name="download" size="sm" />{busy ? "Checking…" : "Check for updates"}</button>;
}

export function UpdateSwitch() {
  const [on, setOn] = useState(updatesOn);
  const turn = () => { turnUpdates(!on); setOn(!on); };
  return (
    <div className="setting"><div><b>Get new versions</b><span className="small">Job Desk asks GitHub for the newest version when it opens and once a day, downloads it in the background, and asks you before installing it. It sends nothing about you or your jobs.</span></div>
      <button className={`toggle${on ? "" : " off"}`} role="switch" aria-checked={on} aria-label="Get new versions" onClick={turn} /></div>
  );
}
