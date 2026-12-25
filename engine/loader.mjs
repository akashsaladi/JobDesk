// Lets the bridge import career-ops' own web route handlers and libraries as they are.
// Node strips TypeScript types itself; this hook only resolves the "@/..." alias to
// web/src and finds the extension Next.js lets imports leave out.
import { existsSync, statSync } from "node:fs";
import path from "node:path";
import { pathToFileURL, fileURLToPath } from "node:url";

let webSrc = null;
const EXT = ["", ".ts", ".tsx", ".mjs", ".js", "/index.ts", "/index.mjs", "/index.js"];
// Next-only modules the handlers import for build-time hints; plain Node has no use for them.
const STUBS = new Set(["server-only", "client-only"]);

export function initialize(data) { webSrc = data.webSrc; }

function find(base) {
  for (const e of EXT) {
    const p = base + e;
    if (existsSync(p) && statSync(p).isFile()) return p;
  }
  return null;
}

// career-ops modules that JobDesk stands in front of. Its imports of them get JobDesk's
// file, which reaches the real one as "jobdesk-real:<name>".
//  cv-draft-store   keeps a copy of each tailored resume's content before career-ops deletes it
//  tailored-cv-run  makes the resume in the template that was picked, LaTeX ones too
//  spawn-cli        starts an AI assistant with the model and effort chosen in Settings
//  clis             the AI assistants, with what JobDesk knows about running each one
const SWAPS = [
  { name: "cv-draft-store", file: "lib/cv-draft-store.mjs", ours: "./cv-draft-keep.mjs" },
  { name: "tailored-cv-run", file: "lib/tailored-cv-run.ts", ours: "./tailored-run.mjs" },
  { name: "spawn-cli", file: "lib/spawn-cli.mjs", ours: "./ai-launch.mjs" },
  { name: "clis", file: "lib/clis.ts", ours: "./ai-clis.mjs" },
];
const real = (file) => path.join(webSrc, ...file.split("/"));
/** JobDesk's file for a module path, with or without its extension, or null. */
function ours(file) {
  if (!webSrc) return null;
  const at = path.resolve(file);
  const hit = SWAPS.find((s) => [at, at + path.extname(s.file)].some((f) => path.relative(real(s.file), f) === ""));
  return hit ? new URL(hit.ours, import.meta.url).href : null;
}

// The checks career-ops runs on a tailored resume live in this file, not all of them
// exported. "jobdesk-real:cv-checks" is the same file with those opened up.
const CHECKS_FILE = "lib/cv-from-json.mjs";
const CHECKS = ["titleWarnings", "structureWarnings", "restoreDriftedBullets", "keywordWarnings"];
const OPENED = "?jobdesk-checks";

export async function resolve(spec, ctx, next) {
  const swap = SWAPS.find((s) => spec === `jobdesk-real:${s.name}`);
  if (swap) return { url: pathToFileURL(real(swap.file)).href, shortCircuit: true };
  if (spec === "jobdesk-real:cv-checks") return { url: pathToFileURL(real(CHECKS_FILE)).href + OPENED, shortCircuit: true };
  if (STUBS.has(spec)) return { url: "data:text/javascript,export{}", shortCircuit: true };
  if (spec === "next/server") return { url: new URL("./next-server-shim.mjs", import.meta.url).href, shortCircuit: true };
  if (spec.startsWith("@/") && webSrc) {
    const hit = find(path.join(webSrc, spec.slice(2)));
    if (hit) return { url: ours(hit) ?? pathToFileURL(hit).href, shortCircuit: true };
  }
  if ((spec.startsWith("./") || spec.startsWith("../")) && ctx.parentURL?.startsWith("file:")) {
    const base = path.resolve(path.dirname(fileURLToPath(ctx.parentURL)), spec);
    const own = ours(base);
    if (own) return { url: own, shortCircuit: true };
    if (!existsSync(base) || !statSync(base).isFile()) {
      const hit = find(base);
      if (hit) return { url: pathToFileURL(hit).href, shortCircuit: true };
    }
  }
  return next(spec, ctx);
}

export async function load(url, ctx, next) {
  const mod = await next(url, ctx);
  if (!url.endsWith(OPENED)) return mod;
  const source = typeof mod.source === "string" ? mod.source : new TextDecoder().decode(mod.source);
  // Only what is there and not exported yet, so an engine update can't break the import.
  const open = CHECKS.filter((f) => new RegExp(`^(async )?function ${f}\\b`, "m").test(source));
  return { ...mod, source: open.length ? `${source}\nexport { ${open.join(", ")} };\n` : source };
}
