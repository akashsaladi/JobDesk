// The screens only a phone has: pairing with a computer, the strip that says whether the
// computer is there, changes that clash, and the phone's own Settings.
import { useEffect, useRef, useState, type ReactNode } from "react";
import { getVersion } from "@tauri-apps/api/app";
import { openUrl } from "@tauri-apps/plugin-opener";
import { BrandMark, Icon } from "../icons";
import { call } from "../engine";
import { store, useApp } from "../state";
import { connect, forgetComputer, pair, settle, startPhone, usePhone, type Waiting } from "../phone";
import { Dialog, statusLabel } from "../ui/bits";
import { ago, fail, plainError } from "../ui/notify";
import { Appearance } from "../App";
import { AiModels } from "../ui/AiModel";
import { UpdateButton, UpdateSwitch } from "../ui/UpdateDialog";
import { REPO } from "../update";

/** Shows the app once this phone is paired, and the pairing screen until then. */
export function PhoneGate({ children }: { children: ReactNode }) {
  const { ready, paired } = usePhone();
  useEffect(startPhone, []);
  // Appearance sets the light or dark look, so it is always there, seen or not.
  return <>
    <div hidden><Appearance /></div>
    {!ready ? null : paired ? children : <PairScreen />}
  </>;
}

/* ===== Pairing ===== */
function PairScreen() {
  const [how, setHow] = useState<"" | "scan" | "type">("");
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const [denied, setDenied] = useState(false);
  const scanning = useRef(false);

  const use = async (text: string) => {
    setBusy(true); setErr("");
    try { await pair(text); } catch (e) { setErr(String((e as Error)?.message ?? e)); setBusy(false); }
  };

  const stop = async () => {
    if (!scanning.current) return;
    scanning.current = false;
    document.documentElement.classList.remove("scanning");
    setHow("");
    await (await import("@tauri-apps/plugin-barcode-scanner")).cancel().catch(() => {});
  };

  const scanCode = async () => {
    setErr(""); setDenied(false);
    const { scan, Format, checkPermissions, requestPermissions } = await import("@tauri-apps/plugin-barcode-scanner");
    try {
      let ok = await checkPermissions();
      if (ok !== "granted") ok = await requestPermissions();
      if (ok !== "granted") { setDenied(true); return; }
      scanning.current = true;
      setHow("scan");
      // The camera shows behind the page, which turns see-through meanwhile.
      document.documentElement.classList.add("scanning");
      const r = await scan({ windowed: true, formats: [Format.QRCode] });
      scanning.current = false;
      document.documentElement.classList.remove("scanning");
      setHow("");
      use(r.content);
    } catch (e) {
      document.documentElement.classList.remove("scanning");
      setHow("");
      if (scanning.current) setErr(plainError(e) ?? "The camera could not start. Type the code instead.");
      scanning.current = false;
    }
  };

  // The back button closes the camera, not the app.
  useEffect(() => {
    if (how !== "scan") return;
    history.pushState({ scan: true }, "");
    const back = () => { stop(); };
    window.addEventListener("popstate", back);
    return () => { window.removeEventListener("popstate", back); if (history.state?.scan) history.back(); };
  }, [how]);

  if (how === "scan") {
    return (
      <div className="ph-scan">
        <p>Point the camera at the code on your computer</p>
        <div className="ph-frame" />
        <button className="btn big" onClick={stop}><Icon name="x" size="sm" />Cancel</button>
      </div>
    );
  }
  return (
    <div className="window ph-pair" data-os="android">
      <div className="page on">
        <div className="logo brand-logo" style={{ width: 56, height: 56, borderRadius: 16, marginBottom: 18 }}><BrandMark size={34} /></div>
        <h1>Connect to your computer</h1>
        <p className="lead">Job Desk on this phone shows the jobs, reports and resumes on your computer, and can start work there. Everything goes over your own Wi-Fi. There is no account.</p>
        <ol className="ph-steps">
          <li>Open Job Desk on your computer. It needs version 0.3.0 or newer.</li>
          <li>Open <b>Settings</b>, turn on <b>Phone</b> and choose <b>Add a phone</b>.</li>
          <li>Keep this phone on the same Wi-Fi and scan the code it shows.</li>
        </ol>
        {err && <div className="ph-err" role="alert"><Icon name="alert" size="sm" /><span>{err}</span></div>}
        {denied && <div className="ph-err" role="alert"><Icon name="alert" size="sm" /><span>Job Desk may not use the camera. <button className="link-btn" onClick={async () => (await import("@tauri-apps/plugin-barcode-scanner")).openAppSettings()}>Allow it in Android's settings</button>, or type the code.</span></div>}
        <button className="btn primary big full" disabled={busy} onClick={scanCode}><Icon name={busy ? "loader" : "scan"} size="sm" className={busy ? "spin" : ""} />{busy ? "Connecting…" : "Scan the code"}</button>
        {how !== "type" ? <button className="btn ghost full" style={{ marginTop: 8 }} disabled={busy} onClick={() => setHow("type")}>Type the code instead</button> : (
          <form style={{ marginTop: 14 }} onSubmit={(e) => { e.preventDefault(); if (code.trim()) use(code); }}>
            <label className="small" htmlFor="ph-code">Choose <b>Copy the code</b> under the picture on your computer, send it to yourself and paste it here. It works once, for five minutes.</label>
            <textarea id="ph-code" className="input" rows={3} style={{ margin: "8px 0" }} autoCapitalize="off" autoCorrect="off" spellCheck={false} placeholder="jobdesk://pair?…" value={code} onChange={(e) => setCode(e.target.value)} />
            <button className="btn full" disabled={busy || !code.trim()}>Connect</button>
          </form>
        )}
      </div>
    </div>
  );
}

/* ===== The strip under the title bar: only there when something needs saying ===== */
export function PhoneBar() {
  const { connected, trying, name, seen, waiting } = usePhone();
  const { person, people } = useApp();
  const [open, setOpen] = useState(false);
  const clash = waiting.filter((w) => w.clash);
  const later = waiting.length - clash.length;
  if (connected && !waiting.length) return null;
  const changes = later === 1 ? "1 change waits" : `${later} changes wait`;
  return (
    <>
      <div className="ph-bar" role="status">
        <Icon name={trying ? "loader" : clash.length ? "alert" : connected ? "refresh" : "history"} size="sm" className={trying ? "spin" : ""} />
        <span>
          {clash.length ? `${clash.length === 1 ? "One change needs" : `${clash.length} changes need`} your decision.`
            : connected ? `${changes} for ${name}.`
            : <>{trying ? `Looking for ${name ?? "your computer"}…` : `${name ?? "Your computer"} isn't reachable.`} {later ? `${changes} for it.` : `You see the copy from ${seen ? ago(new Date(seen * 1000)) : "before"}.`}</>}
        </span>
        {clash.length ? <button className="link-btn" onClick={() => setOpen(true)}>Decide</button> : !connected && !trying && <button className="link-btn" onClick={() => connect()}>Try again</button>}
      </div>
      <Clash w={open ? clash[0] : undefined} name={name ?? "your computer"} who={clash[0] && clash[0].person !== person ? people.find((p) => p.id === clash[0].person)?.name ?? clash[0].person : undefined} onClose={() => setOpen(false)} />
    </>
  );
}

/** `who`: whose job it is, when that isn't the person on screen. */
function Clash({ w, name, who, onClose }: { w?: Waiting; name: string; who?: string; onClose: () => void }) {
  const { refresh } = useApp();
  const { connected } = usePhone();
  const [busy, setBusy] = useState(false);
  const pick = async (phone: boolean) => {
    setBusy(true);
    try { await settle(w!, phone); await refresh().catch(() => {}); } catch (e) { fail("Could not change it", e); }
    setBusy(false);
  };
  const now = w?.clash?.now;
  return (
    <Dialog open={!!w} onClose={onClose} kind="alert" label="Changed in two places">
      {w && <>
        <div className="badge b-warn"><Icon name="alert" size="lg" /></div>
        <h3>{w.company} changed in two places</h3>
        {who && <p className="small">In {who}'s jobs</p>}
        <p>{now ? <>You set <b>{w.role}</b> to <b>{statusLabel(w.to)}</b> on this phone. On {name} it is now <b>{statusLabel(now)}</b>.</>
          : <>You set <b>{w.role}</b> to <b>{statusLabel(w.to)}</b> on this phone, but the job isn't in the list on {name} any more.</>}</p>
        <div className="actions">
          <button className="btn" disabled={busy} onClick={() => pick(false)}>{now ? `Keep ${statusLabel(now)}` : "OK"}</button>
          {now && <button className="btn primary" disabled={busy || !connected} onClick={() => pick(true)}>Use {statusLabel(w.to)}</button>}
        </div>
      </>}
    </Dialog>
  );
}

/* ===== Settings on the phone ===== */
export function PhoneSettings() {
  const { person, personName, data } = useApp();
  const { connected, trying, name, seen, saving, saved } = usePhone();
  const [ver, setVer] = useState("");
  const [ask, setAsk] = useState(false);
  const [busy, setBusy] = useState(false);
  const [clis, setClis] = useState<{ id: string; name: string; installed: boolean }[]>([]);
  const [cli, setCli] = useState<string>(() => store.get("cli", "claude"));
  useEffect(() => { getVersion().then(setVer); }, []);
  useEffect(() => { if (connected) call(person, "clis").then((r) => setClis((r.clis ?? []).filter((c: { installed: boolean }) => c.installed)), () => {}); }, [connected, person]);
  return (
    <div className="page on">
      <h1>Settings</h1>
      <p className="lead">For this phone. The rest is in Job Desk on your computer.</p>

      <div className="card" style={{ marginBottom: 16 }}>
        <h2>Your computer</h2>
        <div className="setting"><div><b>{name ?? "Your computer"}</b><span className="small">{connected ? "Connected over your Wi-Fi." : `Not reachable now. Last connected ${seen ? ago(new Date(seen * 1000)) : "a while ago"}. It works when both are on the same Wi-Fi and Job Desk is open there.`}</span></div>
          {connected ? <span className="chip c-applied">Connected</span> : <button className="btn" disabled={trying} onClick={() => connect()}>{trying ? "Looking…" : "Try again"}</button>}</div>
        <div className="setting"><div><b>Copy on this phone</b><span className="small">{saving ? "Saving jobs, reports and resumes for when the computer is away…" : saved[person] ? `${personName}'s ${data.applications.length} jobs, with their reports and resumes, saved ${ago(new Date(saved[person]))}.` : "Not saved yet. It is made while the computer is connected."}</span></div></div>
        {clis.length > 0 && <div className="setting"><div><b>AI assistant</b><span className="small">Does the work you start from this phone, on your computer.</span></div>
          <select className="input" aria-label="AI assistant" value={cli} onChange={(e) => { setCli(e.target.value); store.set("cli", e.target.value); }}>
            {!clis.some((c) => c.id === cli) && <option value={cli}>Choose one</option>}
            {clis.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
          </select></div>}
        {clis.length > 0 && <AiModels key={person} person={person} clis={clis} inUse={cli} off={!connected} />}
        <div className="setting"><div><b>Forget this computer</b><span className="small">Deletes the copy on this phone. Nothing changes on the computer.</span></div><button className="btn" onClick={() => setAsk(true)}>Forget</button></div>
      </div>

      <div className="card" style={{ marginBottom: 16 }}>
        <h2>Look</h2>
        <div className="setting"><div><b>Appearance</b><span className="small">Light, dark, or the same as your phone.</span></div><Appearance /></div>
      </div>

      <div className="card">
        <h2>About</h2>
        <b>Job Desk {ver}</b>
        <div className="small">An app by Akash Saladi. Open source under the MIT licence. Built on an open source engine (MIT licence).</div>
        <div className="row" style={{ marginTop: 12, flexWrap: "wrap", gap: 8 }}>
          <UpdateButton />
          <button className="btn" onClick={() => openUrl(REPO + "/issues/new")}><Icon name="flag" size="sm" />Report a problem</button>
          <button className="btn" onClick={() => openUrl(REPO)}><Icon name="github" size="sm" />Source code</button>
        </div>
        <div style={{ marginTop: 16, borderTop: "1px solid var(--hair)", paddingTop: 14 }}><UpdateSwitch /></div>
      </div>

      <Dialog open={ask} onClose={() => setAsk(false)} kind="alert" label="Forget this computer">
        <h3>Forget {name ?? "this computer"}?</h3>
        <p>The jobs, reports and resumes saved on this phone are deleted, and so are changes the computer doesn't have yet. Your computer keeps everything. To connect again, scan a new code.</p>
        <div className="actions"><button className="btn" onClick={() => setAsk(false)}>Cancel</button>
          <button className="btn primary" disabled={busy} onClick={async () => { setBusy(true); try { await forgetComputer(); } catch (e) { setBusy(false); fail("Could not forget the computer", e); } }}>Forget</button></div>
      </Dialog>
    </div>
  );
}
