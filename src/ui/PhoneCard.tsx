// Settings > Phone, on the computer: turn the link on, add a phone with a QR code, and
// see or remove the phones that are paired.
import { useCallback, useEffect, useMemo, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { openUrl } from "@tauri-apps/plugin-opener";
import qrcode from "qrcode-generator";
import { Icon } from "../icons";
import { os } from "../os";
import { Dialog } from "./bits";
import { ago, fail, ok } from "./notify";
import { REPO } from "../update";

type Phone = { id: string; name: string; seen: number; connected: boolean };
type Status = { on: boolean; error: string | null; name: string; phones: Phone[]; pairing: boolean };

const FIREWALL = os === "win" ? "If Windows asks whether Job Desk may use the network, choose Allow."
  : os === "mac" ? "If macOS asks whether Job Desk may accept connections, choose Allow."
  : "If this computer has a firewall, let TCP and UDP port 47615 in.";

export function PhoneCard() {
  const [s, setS] = useState<Status | null>(null);
  const [busy, setBusy] = useState(false);
  const [adding, setAdding] = useState(false);
  const [gone, setGone] = useState<Phone | null>(null);
  const read = useCallback(() => invoke<Status>("phones_status").then(setS, () => {}), []);
  useEffect(() => {
    read();
    const off = listen("phones", read);
    return () => { off.then((f) => f()); };
  }, [read]);

  const turn = async () => {
    setBusy(true);
    try { await invoke("phones_turn", { on: !s?.on }); } catch (e) { fail("Could not change it", e); }
    await read();
    setBusy(false);
  };
  const remove = async (p: Phone) => {
    setGone(null);
    try { await invoke("phones_remove", { id: p.id }); ok(`${p.name} was removed`, "It can't connect any more."); } catch (e) { fail("Could not remove the phone", e); }
    read();
  };

  return (
    <div className="card" style={{ marginBottom: 16 }}>
      <h2>Phone</h2>
      <div className="setting"><div><b>Use Job Desk on your phone</b><span className="small">See your jobs and resumes on an Android phone, change a job's status and start work on this computer. It goes over your own Wi-Fi, encrypted, while Job Desk is open here.</span></div>
        <button className={`toggle${s?.on ? "" : " off"}`} aria-label="Use Job Desk on your phone" aria-pressed={!!s?.on} disabled={!s || busy} onClick={turn} /></div>
      {s?.error && <p className="small" role="alert" style={{ color: "var(--bad)", margin: "0 0 12px" }}>{s.error}</p>}
      {s?.on && <>
        {s.phones.map((p) => (
          <div key={p.id} className="setting"><div><b>{p.name}</b><span className="small">{p.connected ? "Connected now" : `Last connected ${ago(new Date(p.seen * 1000))}`}</span></div>
            {p.connected && <span className="chip c-applied">Connected</span>}
            <button className="btn" onClick={() => setGone(p)}>Remove</button></div>
        ))}
        <div className="setting"><div><b>{s.phones.length ? "Add another phone" : "Add a phone"}</b><span className="small">Install Job Desk on it first: the APK is on the <button className="link-btn" onClick={() => openUrl(REPO + "/releases/latest")}>releases page</button>.</span></div>
          <button className={`btn${s.phones.length ? "" : " primary"}`} onClick={() => setAdding(true)}><Icon name="plus" size="sm" />Add a phone</button></div>
      </>}
      <AddPhone open={adding} status={s} onClose={() => setAdding(false)} />
      <Dialog open={!!gone} onClose={() => setGone(null)} kind="alert" label="Remove phone">
        {gone && <>
          <h3>Remove {gone.name}?</h3>
          <p>It can't connect to this computer any more. The copy of your jobs stays on the phone until you choose Forget this computer there, or remove the app.</p>
          <div className="actions"><button className="btn" onClick={() => setGone(null)}>Keep it</button><button className="btn primary" onClick={() => remove(gone)}>Remove</button></div>
        </>}
      </Dialog>
    </div>
  );
}

function AddPhone({ open, status, onClose }: { open: boolean; status: Status | null; onClose: () => void }) {
  const [code, setCode] = useState("");
  const [err, setErr] = useState("");
  const [had, setHad] = useState(0);
  const [old, setOld] = useState(false);
  const phones = status?.phones ?? [];

  const show = useCallback(async () => {
    setErr(""); setOld(false);
    try { setCode(await invoke<string>("phones_pair")); } catch (e) { setCode(""); setErr(String(e)); }
  }, []);
  useEffect(() => {
    if (!open) return;
    setHad(phones.length);
    show();
    return () => { setCode(""); invoke("phones_pair_stop").catch(() => {}); };
  }, [open]); // eslint-disable-line react-hooks/exhaustive-deps
  // The code stops working after five minutes.
  useEffect(() => {
    if (!code) return;
    const t = setTimeout(() => setOld(true), 295_000);
    return () => clearTimeout(t);
  }, [code]);

  const added = open && phones.length > had ? phones.at(-1) : undefined;
  return (
    <Dialog open={open} onClose={onClose} label="Add a phone">
      {added ? <>
        <div className="badge b-ok"><Icon name="check" size="lg" /></div>
        <h3>{added.name} is connected</h3>
        <p>It saves a copy of your jobs, so you can read them away from home too.</p>
        <div className="actions"><button className="btn primary" onClick={onClose}>Done</button></div>
      </> : <>
        <h3>Scan this with Job Desk on your phone</h3>
        <p>Open Job Desk on the phone, choose Scan the code and point it here. Both need to be on the same Wi-Fi.</p>
        <div className="qr-box">
          {err ? <p className="small" role="alert" style={{ color: "var(--bad)" }}>{err}</p> : old ? <button className="btn" onClick={show}><Icon name="refresh" size="sm" />Show a new code</button> : code ? <Qr text={code} /> : <Icon name="loader" className="spin" />}
        </div>
        <p className="small" style={{ margin: "12px 0 0" }}>The code works once, for five minutes. {FIREWALL} Some college and guest Wi-Fi networks keep devices apart. If the phone can't connect there, connect this computer to the phone's hotspot.</p>
        <div className="actions">
          <button className="btn ghost" disabled={!code || old} onClick={() => navigator.clipboard.writeText(code).then(() => ok("Code copied", "Paste it in Job Desk on the phone. Don't share it with anyone else."), (e) => fail("Could not copy the code", e))}><Icon name="copy" size="sm" />Copy the code</button>
          <button className="btn" onClick={onClose}>Close</button>
        </div>
      </>}
    </Dialog>
  );
}

/** Black on white in every theme: that is what cameras read best. */
function Qr({ text }: { text: string }) {
  const { n, d } = useMemo(() => {
    const q = qrcode(0, "M");
    q.addData(text);
    q.make();
    const n = q.getModuleCount();
    let d = "";
    for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) if (q.isDark(y, x)) d += `M${x + 4} ${y + 4}h1v1h-1z`;
    return { n: n + 8, d };
  }, [text]);
  return <svg className="qr" viewBox={`0 0 ${n} ${n}`} role="img" aria-label="Pairing code"><rect width={n} height={n} fill="#fff" /><path d={d} fill="#000" shapeRendering="crispEdges" /></svg>;
}
