#!/usr/bin/env node
// Puts the career-ops engine and Node.js inside the Job Desk installer.
//
//   node scripts/bundle-engine.mjs [--ref <git ref>]
//     The engine in this repo's career-ops/ folder, as committed at --ref (default HEAD).
//   node scripts/bundle-engine.mjs --source <career-ops checkout> [--ref <git ref>]
//     The engine from a separate checkout, as committed at --ref (default: its branch).
//
// Engine: committed files only, so nothing uncommitted and no personal data (people/,
// cv.md, data/, reports/...) can slip in: those are not tracked. Tests, docs, CI and
// the parts Job Desk never runs are left out. The engine needs only a few packages
// (js-yaml, playwright-core, pdfjs-dist and the scripts' own). With --source they are
// copied from the checkout's installed root node_modules; otherwise npm installs them
// fresh from career-ops/package.json (and package-lock.json, if one is committed).
// Node.js: the node.exe running this script, with its licence.
//
// Output (git-ignored): src-tauri/engine-core/ and src-tauri/node/
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { APP as app, PREFIX, lastMerge, short, tryGit } from "./engine-subtree.mjs";

const arg = (k, d) => { const i = process.argv.indexOf(k); return i > 0 ? process.argv[i + 1] : d; };
const stop = (msg) => { console.error(`\n${msg}\n`); process.exit(1); };
const out = path.join(app, "src-tauri", "engine-core");
const nodeOut = path.join(app, "src-tauri", "node");

// Work out where the engine comes from before touching the old bundle, so a mistake
// leaves the last good one in place.
let repo, treeish, ref, sha, upstream, nm, deps;
if (process.argv.includes("--source")) {
  const source = path.resolve(arg("--source", "") || "");
  if (!fs.existsSync(path.join(source, "web", "src", "app", "api"))) stop("--source must be a career-ops checkout");
  const git = (...a) => execFileSync("git", ["-C", source, ...a], { encoding: "utf8" }).trim();
  repo = source;
  ref = arg("--ref", git("rev-parse", "--abbrev-ref", "HEAD"));
  treeish = ref;
  sha = git("rev-parse", "--short", ref);
  nm = path.join(source, "node_modules");
} else {
  const given = arg("--ref", "HEAD");
  if (tryGit(["rev-parse", "--verify", "--quiet", `${given}^{commit}`]) === null) stop(`"${given}" is not a commit in this repo.`);
  if (tryGit(["rev-parse", "--verify", "--quiet", `${given}:${PREFIX}/web/src/app/api`]) === null) {
    stop(fs.existsSync(path.join(app, PREFIX))
      ? `career-ops/ is here but not committed at ${given}. The bundle only uses committed files: commit it first.`
      : "career-ops/ is not in this repo yet, so there is no engine to bundle.\n" +
        "Add it first (see docs/ENGINE.md), or bundle from a separate checkout:\n" +
        "  node scripts/bundle-engine.mjs --source <path to a career-ops checkout>");
  }
  repo = app;
  treeish = `${given}:${PREFIX}`;
  ref = given === "HEAD" ? (tryGit(["rev-parse", "--abbrev-ref", "HEAD"]) || "HEAD") : given;
  sha = short(given);
  const last = lastMerge(given);
  upstream = last ? short(last.split) : undefined;
  if (given === "HEAD" && tryGit(["status", "--porcelain", "--", PREFIX])) {
    console.warn("Note: career-ops/ has changes that are not committed. They are left out of the bundle.");
  }
  deps = installDeps(given);
  nm = path.join(deps, "node_modules");
}

fs.rmSync(out, { recursive: true, force: true });
fs.rmSync(nodeOut, { recursive: true, force: true });
fs.mkdirSync(out, { recursive: true });
fs.mkdirSync(nodeOut, { recursive: true });

try {
  // 1. Committed engine files, minus what never runs inside Job Desk.
  const LEAVE_OUT = ["tests", "docs", ".github", "evals", "desktop", "dashboard", ".husky", ".vscode", "test-all.mjs", "upgrade-tests.mjs", "CHANGELOG.md"];
  const tar = path.join(app, "src-tauri", "engine-core.tar");
  execFileSync("git", ["-C", repo, "archive", "--format=tar", "-o", tar, treeish, "--", ".", ...LEAVE_OUT.map((p) => `:(exclude)${p}`)]);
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
  for (const e of fs.readdirSync(nm, { withFileTypes: true })) if (e.isDirectory() && !SKIP_PKG.has(e.name)) copyDir(path.join(nm, e.name), path.join(out, "node_modules", e.name));
} finally {
  if (deps) fs.rmSync(deps, { recursive: true, force: true });
}

const info = { source: "career-ops", ref, sha, ...(upstream && { upstream }), builtAt: new Date().toISOString() };
fs.writeFileSync(path.join(out, "ENGINE.json"), JSON.stringify(info, null, 2) + "\n");

// 3. Node.js itself.
fs.copyFileSync(process.execPath, path.join(nodeOut, path.basename(process.execPath)));
const lic = path.join(path.dirname(process.execPath), "LICENSE");
if (fs.existsSync(lic)) fs.copyFileSync(lic, path.join(nodeOut, "LICENSE"));
// The Windows .msi install has no licence file: ship the notice Node.js is released under.
else fs.writeFileSync(path.join(nodeOut, "LICENSE"), `Node.js ${process.version} is licensed under the MIT License.\nCopyright Node.js contributors. All rights reserved.\nFull licence, including the licences of bundled dependencies:\nhttps://github.com/nodejs/node/blob/${process.version}/LICENSE\n`);

// Each file's date follows from what is in it. The Windows installer leaves a file alone when
// the one that is there has the same date, so an update only writes the few files that changed.
function date(dir) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const f = path.join(dir, e.name);
    if (e.isDirectory()) { date(f); continue; }
    const at = 1_000_000_000 + (createHash("sha256").update(fs.readFileSync(f)).digest().readUInt32BE(0) % 300_000_000) * 2;
    fs.utimesSync(f, at, at);
  }
}
date(out);
date(nodeOut);

const size = (d) => { let s = 0, n = 0; (function w(p) { for (const e of fs.readdirSync(p, { withFileTypes: true })) { const f = path.join(p, e.name); if (e.isDirectory()) w(f); else { s += fs.statSync(f).size; n++; } } })(d); return `${(s / 1048576).toFixed(1)} MB in ${n} files`; };
console.log(`engine  ${ref} @ ${sha}${upstream ? ` (upstream career-ops ${upstream})` : ""}: ${size(out)}`);
console.log(`node    ${process.version}: ${size(nodeOut)}`);

// The engine's packages, installed with npm into a temp folder from career-ops/package.json
// as committed at ref. Upstream does not commit a package-lock.json; if this repo has one
// at career-ops/package-lock.json, npm sticks to the versions in it.
function installDeps(at) {
  const npm = npmCli();
  if (!npm) stop("Could not find npm next to this Node.js. Run this with the Node.js that has npm (npm run engine:bundle).");
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "jobdesk-engine-deps-"));
  let lock = null;
  try {
    fs.writeFileSync(path.join(dir, "package.json"), tryGit(["show", `${at}:${PREFIX}/package.json`]) + "\n");
    lock = tryGit(["show", `${at}:${PREFIX}/package-lock.json`]);
    if (lock) fs.writeFileSync(path.join(dir, "package-lock.json"), lock + "\n");
    console.log(`Installing the engine's packages${lock ? " (from career-ops/package-lock.json)" : ""}...`);
    // --ignore-scripts: skip career-ops's postinstall, which downloads a browser Job Desk doesn't use.
    execFileSync(process.execPath, [npm, "install", "--omit=dev", "--ignore-scripts", "--no-audit", "--no-fund", "--prefer-offline", "--loglevel=error"], { cwd: dir, stdio: "inherit" });
  } catch {
    fs.rmSync(dir, { recursive: true, force: true });
    stop("npm could not install the engine's packages (see the message above). Check the internet connection and try again.\nThe previous bundle in src-tauri/ was left as it was.");
  }
  if (lock && changedLock(lock, path.join(dir, "package-lock.json"))) {
    console.warn("Note: career-ops/package-lock.json no longer matches career-ops/package.json (upstream changed its packages).\n" +
      "      This bundle used fresh versions. To pin them again: npm run engine:deps, then commit career-ops/package-lock.json.");
  }
  return dir;
}

function changedLock(before, afterFile) {
  try {
    const pkgs = (t) => JSON.stringify(JSON.parse(t).packages);
    return pkgs(before) !== pkgs(fs.readFileSync(afterFile, "utf8"));
  } catch { return true; }
}

// npm's own script, run with this Node.js (spawning npm.cmd needs a shell on Windows).
function npmCli() {
  const bin = path.dirname(process.execPath);
  return [process.env.npm_execpath, path.join(bin, "node_modules", "npm", "bin", "npm-cli.js"), path.join(bin, "..", "lib", "node_modules", "npm", "bin", "npm-cli.js")]
    .find((p) => p && p.endsWith("npm-cli.js") && fs.existsSync(p));
}
