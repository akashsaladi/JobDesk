// A made-up person in a temporary folder, with their own engine. Nothing here reads
// or writes anyone's real data.
import { spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import readline from "node:readline";

export const app = path.resolve(import.meta.dirname, "..");
export const code = path.join(app, "career-ops");
export const HAVELOC = "https://placements.haveloc.com";

const pad = (n) => String(n).padStart(2, "0");
/** A date some days from today, as YYYY-MM-DD. */
export function day(offset) {
  const d = new Date();
  d.setDate(d.getDate() + offset);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

export const CV = "# Asha Rao\n\n## Professional Summary\n\nData analyst who builds reports in SQL and Python.\n\n## Education\n\n- B.Tech Computer Science, Example University, 2025\n\n## Projects\n\n- **Sales dashboard** (2024) -- Built a dashboard in Python and SQL.\n\n## Skills\n\n- Python, SQL, Excel\n";

/** A data folder with one empty person in it. */
export function newHome() {
  const home = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "job desk test-")));
  const person = path.join(home, "people", "asha");
  fs.mkdirSync(path.join(person, "data"), { recursive: true });
  const remove = () => fs.rmSync(home, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
  return { home, person, remove };
}

/** Start the engine for a person's folder. onLine gets each line it writes. */
export function startEngine(person, onLine) {
  if (!fs.existsSync(path.join(code, "node_modules", "js-yaml"))) throw new Error("The engine's packages are missing. Run: npm run engine:deps");
  const env = { ...process.env, CAREER_OPS_CODE_ROOT: code, CAREER_OPS_ROOT: person, CAREER_OPS_BROWSER_AUTODETECT: "1" };
  delete env.CAREER_OPS_DATA_DIR;
  const child = spawn(process.execPath, ["--no-warnings", path.join(app, "engine", "bridge.mjs")], { env, stdio: ["pipe", "pipe", "pipe"], windowsHide: true });
  let log = "";
  child.stderr.on("data", (d) => { log = (log + d).slice(-4000); });
  const waiting = new Map();
  let nextId = 1;
  readline.createInterface({ input: child.stdout }).on("line", (line) => {
    onLine?.(line);
    let m;
    try { m = JSON.parse(line); } catch { return; }
    const w = waiting.get(m.id);
    if (!w || m.event) return;
    waiting.delete(m.id);
    if (m.error) w.reject(new Error(m.error)); else w.resolve(m);
  });
  const exited = new Promise((r) => child.on("exit", r));
  exited.then(() => { for (const w of waiting.values()) w.reject(new Error(`The engine stopped.\n${log}`)); });
  const send = (line) => child.stdin.write(line + "\n");
  const ask = (msg) => new Promise((resolve, reject) => {
    const id = nextId++;
    waiting.set(id, { resolve, reject });
    send(JSON.stringify({ id, ...msg }));
  });
  return {
    ask, send,
    action: async (args) => (await ask({ latex: args })).json,
    route: (route, body) => ask({ route, method: body ? "POST" : "GET", body: body ?? null, query: {}, params: {} }),
    async stop() {
      child.stdin.end();
      const t = setTimeout(() => child.kill(), 3000);
      await exited;
      clearTimeout(t);
    },
  };
}

/** One tracker row for each job. */
export const tracker = (rows) => [
  "# Applications Tracker", "",
  "| # | Date | Company | Role | Score | Status | PDF | Report | Notes |",
  "|---|------|---------|------|-------|--------|-----|--------|-------|",
  ...rows.map((r, i) => `| ${i + 1} | ${day(-3)} | ${r.company} | ${r.role} | 4.2/5 | Evaluated | ❌ | | ${r.notes ?? ""} |`), "",
].join("\n");
