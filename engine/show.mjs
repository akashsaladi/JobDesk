// Dev helper: print one route's full JSON for a person. node show.mjs <root> <person> <route> [query-json]
import { spawn } from "node:child_process";
import path from "node:path";
const [root, person, route, q] = process.argv.slice(2);
const child = spawn(process.execPath, ["--no-warnings", path.join(import.meta.dirname, "bridge.mjs")], {
  env: { ...process.env, CAREER_OPS_CODE_ROOT: root, CAREER_OPS_ROOT: path.join(root, "people", person) }, stdio: ["pipe", "pipe", "inherit"],
});
let buf = "";
child.stdout.on("data", (d) => {
  buf += d; let nl;
  while ((nl = buf.indexOf("\n")) !== -1) {
    const m = JSON.parse(buf.slice(0, nl)); buf = buf.slice(nl + 1);
    if (m.ready) { child.stdin.write(JSON.stringify({ id: 1, route, query: q ? JSON.parse(q) : {} }) + "\n"); continue; }
    console.log(JSON.stringify(m.json ?? m, null, 1).slice(0, 4000)); child.stdin.end();
  }
});
