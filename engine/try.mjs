// Dev helper: node try.mjs <careerOpsRoot> <person> route[:METHOD] ...
// Sends each route to a bridge and prints a short summary of every reply.
import { spawn } from "node:child_process";
import path from "node:path";
const [root, person, ...routes] = process.argv.slice(2);
const child = spawn(process.execPath, ["--no-warnings", path.join(import.meta.dirname, "bridge.mjs")], {
  env: { ...process.env, CAREER_OPS_CODE_ROOT: root, CAREER_OPS_ROOT: path.join(root, "people", person) },
  stdio: ["pipe", "pipe", "inherit"],
});
const t0 = Date.now(); let left = routes.length; let buf = "";
child.stdout.on("data", (d) => {
  buf += d; let nl;
  while ((nl = buf.indexOf("\n")) !== -1) {
    const line = buf.slice(0, nl); buf = buf.slice(nl + 1);
    const m = JSON.parse(line);
    if (m.ready) { console.log(`ready in ${Date.now() - t0} ms`); routes.forEach((r, i) => { const [route, method = "GET"] = r.split(":"); child.stdin.write(JSON.stringify({ id: i + 1, route, method }) + "\n"); }); continue; }
    const s = JSON.stringify(m.json ?? m.event ?? m.error ?? m.text ?? m.end);
    console.log(`#${m.id} ${routes[m.id - 1]} ${m.status ?? "ERR"} +${Date.now() - t0}ms ${s.slice(0, 300)}${s.length > 300 ? ` …(${s.length})` : ""}`);
    if (m.json !== undefined || m.error || m.end || m.text !== undefined || m.base64) { if (--left === 0) child.stdin.end(); }
  }
});
