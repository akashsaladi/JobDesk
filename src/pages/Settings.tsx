import { useEffect, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { getVersion } from "@tauri-apps/api/app";
import { open } from "@tauri-apps/plugin-dialog";
import { openUrl } from "@tauri-apps/plugin-opener";
import { Icon } from "../icons";
import { call } from "../engine";
import { useApp, store } from "../state";
import { isPhone, latexApp, latexUrl } from "../os";
import { Appearance, REPO } from "../App";
import { notify, fail } from "../ui/notify";
import { HavelocAdvanced } from "../haveloc";
import { PhoneCard } from "../ui/PhoneCard";
import { AiAccount } from "../ui/AiAccount";
import { TemplateDialog } from "../ui/TemplateDialog";
import { readTemplates, saveDefault } from "../resume-work";
import type { Templates } from "../resumes";
import { PhoneSettings } from "./Phone";

type Cli = { id: string; name: string; installed: boolean; path?: string };

export default function Settings() {
  return isPhone ? <PhoneSettings /> : <ComputerSettings />;
}

function ComputerSettings() {
  const { root, setRoot, person } = useApp();
  const [clis, setClis] = useState<Cli[] | null>(null);
  const [cli, setCli] = useState<string>(() => store.get("cli", "claude"));
  const [tex, setTex] = useState<string | null | undefined>(undefined);
  const [ver, setVer] = useState("");
  const [engineVer, setEngineVer] = useState("");
  const [templates, setTemplates] = useState<Templates | null>(null);
  const [choosing, setChoosing] = useState(false);

  useEffect(() => {
    // The AI tools check takes a few seconds, so it runs only on this screen.
    call<{ clis: Cli[] }>(person, "clis").then((r) => setClis(r.clis)).catch(() => setClis([]));
    call<{ version: string; coreVersion: string }>(person, "version").then((r) => setEngineVer(r.coreVersion)).catch(() => {});
    invoke<{ pdflatex: string | null }>("find_tools").then((t) => setTex(t.pdflatex));
    getVersion().then(setVer);
    readTemplates(person).then(setTemplates, () => {});
  }, [person]);
  const template = templates?.templates.find((t) => t.id === templates.default);

  const changeRoot = async () => {
    const dir = await open({ directory: true, title: "Choose your career-ops folder" });
    if (typeof dir !== "string") return;
    if (await setRoot(dir)) notify({ type: "ok", title: "Engine folder changed", desc: dir });
    else fail("That folder isn't career-ops", "Choose the folder that has modes and web inside it.");
  };

  return (
    <div className="page on">
      <h1>Settings</h1>
      <p className="lead">Everything here is saved on this computer.</p>

      <div className="card" style={{ marginBottom: 16 }}>
        <h2>Look</h2>
        <div className="setting"><div><b>Appearance</b><span className="small">Light, dark, or the same as your computer.</span></div><Appearance /></div>
      </div>

      <div className="card" style={{ marginBottom: 16 }}>
        <h2>The AI that does the work</h2>
        <div className="setting"><div><b>AI assistant</b><span className="small">It reads postings and writes reports and resumes. It runs on your own account.</span></div>
          <select className="input" style={{ width: 220 }} value={cli} onChange={(e) => { setCli(e.target.value); store.set("cli", e.target.value); }}>
            {(clis ?? [{ id: "claude", name: "Claude Code", installed: true }]).filter((c) => c.installed).map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
          </select></div>
        <AiAccount cli={cli} name={clis?.find((c) => c.id === cli)?.name ?? "this assistant"} />
        <div className="setting"><div><b>Installed on this computer</b><span className="small">{clis === null ? "Checking…" : clis.filter((c) => c.installed).map((c) => c.name).join(", ") || "None found. Install Claude Code to check jobs."}</span></div></div>
      </div>

      <div className="card" style={{ marginBottom: 16 }}>
        <h2>Resumes</h2>
        <div className="setting"><div><b>Resume template</b><span className="small">{template ? `${template.name} (${template.type}). ` : ""}New resumes start with it. You can pick another each time you make one.</span></div>
          <button className="btn" onClick={() => setChoosing(true)}>Change</button></div>
        <div className="setting"><div><b>LaTeX engine</b><span className="small">{tex === undefined ? "Checking…" : tex ? `pdfLaTeX, the same engine Overleaf uses, with no time limit · ${tex}` : `Not installed. Install ${latexApp} (free) to make LaTeX resumes.`}</span></div>
          {tex === null && <button className="btn" onClick={() => openUrl(latexUrl)}>Get {latexApp}</button>}</div>
        <div className="setting"><div><b>PDF file names</b><span className="small">Main resume: <code>Full Name.pdf</code> · For a job: <code>Full_Name_Company_Role_Resume.pdf</code></span></div></div>
      </div>

      <div className="card" style={{ marginBottom: 16 }}>
        <h2>Engine</h2>
        <div className="setting"><div><b>career-ops folder</b><span className="small" style={{ overflowWrap: "anywhere" }}>{root}{engineVer ? ` · version ${engineVer}` : ""}</span></div><button className="btn" onClick={changeRoot}>Change</button></div>
      </div>

      <TemplateDialog open={choosing} onClose={() => setChoosing(false)} mode="default" onTemplate={async (t) => {
        setChoosing(false);
        try { setTemplates(await saveDefault(person, t.id)); notify({ type: "ok", title: `New resumes use ${t.name}` }); }
        catch (e) { fail("Could not change the template", e); }
      }} />

      <PhoneCard />

      <HavelocAdvanced />

      <div className="card">
        <h2>About</h2>
        <div className="row" style={{ gap: 14, alignItems: "flex-start" }}>
          <div className="logo" style={{ width: 44, height: 44, borderRadius: 12 }}><Icon name="jobs" style={{ strokeWidth: 2.2 }} /></div>
          <div style={{ flex: 1 }}>
            <b>Job Desk {ver}</b>
            <div className="small">An app by Akash Saladi. Open source under the MIT licence. Built on the career-ops engine (MIT licence).</div>
            <div className="row" style={{ marginTop: 12, flexWrap: "wrap", gap: 8 }}>
              <button className="btn star" onClick={() => openUrl(REPO)}><Icon name="star" size="sm" />Star on GitHub</button>
              <button className="btn" onClick={() => openUrl(REPO)}><Icon name="github" size="sm" />Source code</button>
              <button className="btn" onClick={() => openUrl(REPO + "/issues/new")}><Icon name="flag" size="sm" />Report a problem</button>
              <button className="btn" onClick={() => openUrl(REPO + "/releases")}><Icon name="download" size="sm" />Check for updates</button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
