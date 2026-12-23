// Checks which career-ops route handlers load in plain Node through the loader.
import { register } from "node:module";
import path from "node:path";
import { pathToFileURL } from "node:url";
const root = process.argv[2];
register("./loader.mjs", import.meta.url, { data: { webSrc: path.join(root, "web", "src") } });
const routes = process.argv.slice(3);
for (const r of routes) {
  const file = path.join(root, "web", "src", "app", "api", r, "route.ts");
  try {
    const m = await import(pathToFileURL(file).href);
    console.log("OK  ", r, Object.keys(m).filter(k => /^(GET|POST|PUT|DELETE|PATCH)$/.test(k)).join(","));
  } catch (e) {
    console.log("FAIL", r, String(e.message).split("\n")[0].slice(0, 220));
  }
}
