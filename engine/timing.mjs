// Dev helper: how long each route takes to import, and to answer, one at a time.
import { register } from "node:module";
import path from "node:path";
import { pathToFileURL } from "node:url";
const root = process.argv[2];
process.env.CAREER_OPS_CODE_ROOT = root;
process.env.CAREER_OPS_ROOT = path.join(root, "people", process.argv[3]);
process.chdir(path.join(root, "web"));
register("./loader.mjs", import.meta.url, { data: { webSrc: path.join(root, "web", "src") } });
for (const r of process.argv.slice(4)) {
  let t = performance.now();
  const m = await import(pathToFileURL(path.join(root, "web/src/app/api", r, "route.ts")).href);
  const imp = performance.now() - t; t = performance.now();
  const res = await m.GET(new Request("http://x/api/" + r), { params: Promise.resolve({}) });
  const body = await res.text();
  console.error(`${r.padEnd(10)} import ${imp.toFixed(0).padStart(6)} ms   answer ${(performance.now() - t).toFixed(0).padStart(6)} ms   ${res.status} ${body.slice(0, 120)}`);
}
