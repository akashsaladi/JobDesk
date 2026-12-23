// Runs one of Setup's Windows installs the way the app starts it (src-tauri/src/terminal.rs),
// in this window. For the build check on a computer that has nothing installed yet.
//   node scripts/run-setup.mjs claude | latex
import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";

const script = fs.readFileSync(path.join(import.meta.dirname, "..", "src-tauri", "src", "setup", `${process.argv[2]}-windows.ps1`), "utf8");
const ps = path.join(process.env.SystemRoot, "System32", "WindowsPowerShell", "v1.0", "powershell.exe");
process.exit(spawnSync(ps, ["-NoProfile", "-ExecutionPolicy", "Bypass", "-Command", script], { stdio: "inherit" }).status ?? 1);
