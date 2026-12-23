// Runs one of Setup's Windows installs the way the app starts it (src-tauri/src/terminal.rs),
// in this window. For the build check on a computer that has nothing installed yet.
//   node scripts/run-setup.mjs claude | latex | antigravity | codex
import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";

const at = path.join(import.meta.dirname, "..", "src-tauri", "src");
const which = process.argv[2];
let script;
if (["claude", "latex"].includes(which)) script = fs.readFileSync(path.join(at, "setup", `${which}-windows.ps1`), "utf8");
else {
  // The name, address and program come from terminal.rs, so this runs what the app runs.
  const m = new RegExp(`"install-${which}" => agent\\("([^"]+)", "([^"]+)", r"([^"]+)"\\)`).exec(fs.readFileSync(path.join(at, "terminal.rs"), "utf8"));
  script = fs.readFileSync(path.join(at, "setup", "agent-windows.ps1"), "utf8").replaceAll("{NAME}", m[1]).replaceAll("{URL}", m[2]).replaceAll("{EXE}", m[3]);
}
const ps = path.join(process.env.SystemRoot, "System32", "WindowsPowerShell", "v1.0", "powershell.exe");
process.exit(spawnSync(ps, ["-NoProfile", "-ExecutionPolicy", "Bypass", "-Command", script], { stdio: "inherit" }).status ?? 1);
