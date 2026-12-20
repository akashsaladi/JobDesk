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

// JobDesk keeps a copy of each tailored resume's content before career-ops deletes it
// (cv-draft-keep.mjs), so career-ops' imports of the draft store go through it.
const DRAFT_STORE = "lib/cv-draft-store.mjs";
const KEEP = new URL("./cv-draft-keep.mjs", import.meta.url).href;
const realDraftStore = () => path.join(webSrc, ...DRAFT_STORE.split("/"));
const isDraftStore = (file) => webSrc && path.resolve(file).toLowerCase() === realDraftStore().toLowerCase();

export async function resolve(spec, ctx, next) {
  if (spec === "jobdesk-real:cv-draft-store") return { url: pathToFileURL(realDraftStore()).href, shortCircuit: true };
  if (STUBS.has(spec)) return { url: "data:text/javascript,export{}", shortCircuit: true };
  if (spec === "next/server") return { url: new URL("./next-server-shim.mjs", import.meta.url).href, shortCircuit: true };
  if (spec.startsWith("@/") && webSrc) {
    const hit = find(path.join(webSrc, spec.slice(2)));
    if (hit && isDraftStore(hit)) return { url: KEEP, shortCircuit: true };
    if (hit) return { url: pathToFileURL(hit).href, shortCircuit: true };
  }
  if ((spec.startsWith("./") || spec.startsWith("../")) && ctx.parentURL?.startsWith("file:")) {
    const base = path.resolve(path.dirname(fileURLToPath(ctx.parentURL)), spec);
    if (isDraftStore(base) || isDraftStore(base + ".mjs")) return { url: KEEP, shortCircuit: true };
    if (!existsSync(base) || !statSync(base).isFile()) {
      const hit = find(base);
      if (hit) return { url: pathToFileURL(hit).href, shortCircuit: true };
    }
  }
  return next(spec, ctx);
}
