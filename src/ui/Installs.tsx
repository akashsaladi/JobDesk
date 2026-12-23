// Installing what Job Desk needs besides itself: an AI assistant and, for some templates,
// LaTeX. Used in Setup, Settings and Help. Each has a button that opens a window and does it,
// and the same command to copy for when that window doesn't work.
import { useCallback, useEffect, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { isPhone, os } from "../os";
import { fail, notify } from "./notify";

export type Tools = { node: string | null; pdflatex: string | null; claude: string | null; browser: string | null };
export type SetupKind = "install-claude" | "login-claude" | "install-latex";

export const terminalApp = os === "win" ? "PowerShell" : "Terminal";
export const COMMANDS: Record<SetupKind, string> = {
  "install-claude": os === "win" ? "irm https://claude.ai/install.ps1 | iex" : "curl -fsSL https://claude.ai/install.sh | bash",
  "login-claude": "claude",
  "install-latex": os === "win" ? "winget install --id MiKTeX.MiKTeX -e --source winget --accept-source-agreements --accept-package-agreements"
    : os === "mac" ? "brew install --cask basictex" : "sudo apt install texlive-latex-extra texlive-fonts-extra",
};
export const openSetup = (kind: SetupKind) => invoke("open_setup_terminal", { kind }).catch((e) => fail(`The ${terminalApp} window could not be opened. Copy the command and run it yourself`, e));

/** What is installed, looked at again every few seconds while `watch` is on. */
export function useTools(watch = false) {
  const [tools, setTools] = useState<Tools | null>(null);
  const check = useCallback(() => invoke<Tools>("find_tools").then(setTools, () => setTools((t) => t ?? { node: null, pdflatex: null, claude: null, browser: null })), []);
  useEffect(() => {
    if (isPhone) return;
    check();
    if (!watch) return;
    const t = setInterval(check, 4000);
    return () => clearInterval(t);
  }, [watch, check]);
  return { tools, check };
}

/** The command behind a button, to copy into a terminal. */
export function ByHand({ kind }: { kind: SetupKind }) {
  const copy = () => navigator.clipboard.writeText(COMMANDS[kind]).then(() => notify({ type: "ok", title: "Command copied", desc: `Open ${terminalApp}, paste it and press Enter.` }), (e) => fail("Could not copy it", e));
  return (
    <details className="small" style={{ marginTop: 6 }}>
      <summary style={{ cursor: "pointer" }}>Window didn't open or didn't work?</summary>
      <p style={{ margin: "6px 0" }}>Open {terminalApp}, paste this and press Enter:</p>
      <div className="row" style={{ gap: 8, alignItems: "flex-start" }}>
        <code style={{ flex: 1, minWidth: 0, overflowWrap: "anywhere", userSelect: "text" }}>{COMMANDS[kind]}</code>
        <button type="button" className="btn" onClick={copy}>Copy</button>
      </div>
      {kind === "install-latex" && os === "linux" && <p style={{ margin: "6px 0 0" }}>That is for Ubuntu, Debian and Mint. On others, install TeX Live with your package manager.</p>}
    </details>
  );
}
