#!/usr/bin/env node
// Puts the career-ops engine and Node.js inside the Job Desk installer.
//
//   node scripts/bundle-engine.mjs --source <career-ops checkout> [--ref <git ref>]
//
// Engine: the committed files at --ref (default: the checkout's current branch), so
// nothing uncommitted and no personal data (people/, cv.md, data/, reports/...) can
// slip in: those are not tracked. Tests, docs, CI and the parts Job Desk never runs
// are left out. Packages come from the checkout's installed root node_modules; the
// engine needs only a few (js-yaml, playwright-core, pdfjs-dist and the scripts' own).
// Node.js: the node.exe running this script, with its licence.
//
// Output (git-ignored): src-tauri/engine-core/ and src-tauri/node/
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

const arg = (k, d) => { const i = process.argv.indexOf(k); return i > 0 ? process.argv[i + 1] : d; };
const source = path.resolve(arg("--source", ""));
if (!fs.existsSync(path.join(source, "web", "src", "app", "api"))) { console.error("--source must be a career-ops checkout"); process.exit(1); }
const git = (...a) => execFileSync("git", ["-C", source, ...a], { encoding: "utf8" }).trim();
const ref = arg("--ref", git("rev-parse", "--abbrev-ref", "HEAD"));
const sha = git("rev-parse", "--short", ref);

const app = path.resolve(import.meta.dirname, "..");
const out = path.join(app, "src-tauri", "engine-core");
const nodeOut = path.join(app, "src-tauri", "node");
fs.rmSync(out, { recursive: true, force: true });
fs.rmSync(nodeOut, { recursive: true, force: true });
fs.mkdirSync(out, { recursive: true });
fs.mkdirSync(nodeOut, { recursive: true });

// 1. Committed engine files, minus what never runs inside Job Desk.
const LEAVE_OUT = ["tests", "docs", ".github", "evals", "desktop", "dashboard", ".husky", ".vscode", "test-all.mjs", "upgrade-tests.mjs", "CHANGELOG.md"];
const tar = path.join(app, "src-tauri", "engine-core.tar");
execFileSync("git", ["-C", source, "archive", "--format=tar", "-o", tar, ref, "--", ".", ...LEAVE_OUT.map((p) => `:(exclude)${p}`)]);
// Relative paths: GNU tar (Git Bash) reads "D:" in a path as a network host.
execFileSync("tar", ["-xf", path.basename(tar), "-C", path.basename(out)], { cwd: path.dirname(out) });
fs.rmSync(tar);
// Of web/, only the route handlers and libraries the bridge loads (web/src) are used.
for (const e of fs.readdirSync(path.join(out, "web"))) if (!["src", "package.json"].includes(e)) fs.rmSync(path.join(out, "web", e), { recursive: true, force: true });
for (const e of ["components", "hooks", "styles"]) fs.rmSync(path.join(out, "web", "src", e), { recursive: true, force: true });

// 2. Installed packages. web/ resolves them from the root node_modules.
const SKIP_PKG = new Set([".bin", ".cache", "@napi-rs", ".package-lock.json"]);
const skipFile = (f) => f.endsWith(".map") || f.endsWith(".d.ts") || f.endsWith(".d.mts");
function copyDir(from, to) {
  fs.mkdirSync(to, { recursive: true });
  for (const e of fs.readdirSync(from, { withFileTypes: true })) {
    const a = path.join(from, e.name), b = path.join(to, e.name);
    if (e.isSymbolicLink()) continue;
    if (e.isDirectory()) copyDir(a, b);
    else if (!skipFile(e.name)) fs.copyFileSync(a, b);
  }
}
const nm = path.join(source, "node_modules");
for (const e of fs.readdirSync(nm, { withFileTypes: true })) if (e.isDirectory() && !SKIP_PKG.has(e.name)) copyDir(path.join(nm, e.name), path.join(out, "node_modules", e.name));

fs.writeFileSync(path.join(out, "ENGINE.json"), JSON.stringify({ source: "career-ops", ref, sha, builtAt: new Date().toISOString() }, null, 2) + "\n");

// 3. Node.js itself.
fs.copyFileSync(process.execPath, path.join(nodeOut, path.basename(process.execPath)));
const lic = path.join(path.dirname(process.execPath), "LICENSE");
if (fs.existsSync(lic)) fs.copyFileSync(lic, path.join(nodeOut, "LICENSE"));
// The Windows .msi install has no licence file: ship the notice Node.js is released under.
else fs.writeFileSync(path.join(nodeOut, "LICENSE"), `Node.js ${process.version} is licensed under the MIT License.\nCopyright Node.js contributors. All rights reserved.\nFull licence, including the licences of bundled dependencies:\nhttps://github.com/nodejs/node/blob/${process.version}/LICENSE\n`);

const size = (d) => { let s = 0, n = 0; (function w(p) { for (const e of fs.readdirSync(p, { withFileTypes: true })) { const f = path.join(p, e.name); if (e.isDirectory()) w(f); else { s += fs.statSync(f).size; n++; } } })(d); return `${(s / 1048576).toFixed(1)} MB in ${n} files`; };
console.log(`engine  ${ref} @ ${sha}: ${size(out)}`);
console.log(`node    ${process.version}: ${size(nodeOut)}`);
