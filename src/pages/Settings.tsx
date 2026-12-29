import { useEffect, useState } from "react";
import { getVersion } from "@tauri-apps/api/app";
import { open } from "@tauri-apps/plugin-dialog";
import { openUrl } from "@tauri-apps/plugin-opener";
import { Icon } from "../icons";
import { call } from "../engine";
import { useApp, store } from "../state";
import { isPhone, latexApp } from "../os";
import { Appearance } from "../App";
import { notify, fail } from "../ui/notify";
import { HavelocAdvanced } from "../haveloc";
import { PhoneCard } from "../ui/PhoneCard";
import { ByHand, openSetup, useTools } from "../ui/Installs";
import { AiAccount } from "../ui/AiAccount";
import { AiModels } from "../ui/AiModel";
import { UpdateButton, UpdateSwitch } from "../ui/UpdateDialog";
import { REPO } from "../update";
import { TemplateDialog } from "../ui/TemplateDialog";
import { readTemplates, saveDefault } from "../resume-work";
import type { Templates } from "../resumes";
import { PhoneSettings } from "./Phone";

type Cli = { id: string; name: string; installed: boolean; path?: string };

export default function Settings() {
  return isPhone ? <PhoneSettings /> : <ComputerSettings />;
}

function ComputerSettings() {
  const { root, setRoot, person, go } = useApp();
  const [clis, setClis] = useState<Cli[] | null>(null);
  const [cli, setCli] = useState<string>(() => store.get("cli", "claude"));
  const { tools } = useTools(true);
  const [ver, setVer] = useState("");
  const [engineVer, setEngineVer] = useState("");
  const [templates, setTemplates] = useState<Templates | null>(null);
  const [choosing, setChoosing] = useState(false);

  useEffect(() => {
    // The AI tools check takes a few seconds, so it runs only on this screen.
    call<{ clis: Cli[] }>(person, "clis").then((r) => setClis(r.clis ?? [])).catch(() => setClis([]));
    call<{ version: string; coreVersion: string }>(person, "version").then((r) => setEngineVer(r.coreVersion)).catch(() => {});
    getVersion().then(setVer);
    readTemplates(person).then(setTemplates, () => {});
  }, [person, tools?.claude, tools?.antigravity, tools?.codex]);
  const found = clis?.filter((c) => c.installed) ?? [];
  const tex = tools ? tools.pdflatex : undefined;
  const template = templates?.templates.find((t) => t.id === templates.default);

  const changeRoot = async () => {
    const dir = await open({ directory: true, title: "Choose your data folder" });
    if (typeof dir !== "string") return;
    if (await setRoot(dir)) notify({ type: "ok", title: "Data folder changed", desc: dir });
    else fail("That folder can't be used", "Choose the folder Job Desk keeps your data in, the one with a people folder inside.");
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
          <select className="input" aria-label="AI assistant" style={{ width: 220 }} value={cli} onChange={(e) => { setCli(e.target.value); store.set("cli", e.target.value); }}>
            {(clis ?? [{ id: "claude", name: "Claude Code", installed: true }]).filter((c) => c.installed).map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
            {clis && !found.some((c) => c.id === cli) && <option value={cli}>{found.length ? "Choose one" : "None installed yet"}</option>}
          </select></div>
        {(clis === null || found.some((c) => c.id === cli)) && <AiAccount cli={cli} name={clis?.find((c) => c.id === cli)?.name ?? "this assistant"} />}
        {found.length > 0 && <AiModels key={person} person={person} clis={found} inUse={cli} />}
        <div className="setting"><div><b>Installed on this computer</b><span className="small">{clis === null ? "Checking…" : found.map((c) => c.name).join(", ") || "None found. Choose one to check jobs and write resumes. Antigravity works with a free Google account."}</span></div>
          {clis && !found.length && <button className="btn" onClick={() => go({ name: "help" })}>Choose and install</button>}</div>
      </div>

      <div className="card" style={{ marginBottom: 16 }}>
        <h2>Resumes</h2>
        <div className="setting"><div><b>Resume template</b><span className="small">{template ? `${template.name} (${template.type}). ` : ""}New resumes start with it. You can pick another each time you make one.</span></div>
          <button className="btn" onClick={() => setChoosing(true)}>Change</button></div>
        <div className="setting"><div><b>LaTeX engine</b><span className="small">{tex === undefined ? "Checking…" : tex ? `pdfLaTeX, the same engine Overleaf uses · ${tex}` : `Not installed. Install ${latexApp} (free) to make LaTeX resumes.`}</span>{tex === null && <ByHand kind="install-latex" />}</div>
          {tex === null && <button className="btn" onClick={() => openSetup("install-latex")}>Install {latexApp}</button>}</div>
        <div className="setting"><div><b>PDF file names</b><span className="small">Main resume: <code>Full Name.pdf</code> · For a job: <code>Full_Name_Company_Role_Resume.pdf</code></span></div></div>
      </div>

      <div className="card" style={{ marginBottom: 16 }}>
        <h2>Your data</h2>
        <div className="setting"><div><b>Data folder</b><span className="small" style={{ overflowWrap: "anywhere" }}>{root}</span></div><button className="btn" onClick={changeRoot}>Change</button></div>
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
            <b>Job Desk {ver}</b>{engineVer && <span className="small"> · engine {engineVer}</span>}
            <div className="small">An app by Akash Saladi. Open source under the MIT licence. Built on an open source engine (MIT licence).</div>
            <div className="row" style={{ marginTop: 12, flexWrap: "wrap", gap: 8 }}>
              <button className="btn star" onClick={() => openUrl(REPO)}><Icon name="star" size="sm" />Star on GitHub</button>
              <button className="btn" onClick={() => openUrl(REPO)}><Icon name="github" size="sm" />Source code</button>
              <button className="btn" onClick={() => openUrl(REPO + "/issues/new")}><Icon name="flag" size="sm" />Report a problem</button>
              <UpdateButton />
            </div>
          </div>
        </div>
        <div style={{ marginTop: 16, borderTop: "1px solid var(--hair)", paddingTop: 14 }}><UpdateSwitch /></div>
      </div>
    </div>
  );
}
