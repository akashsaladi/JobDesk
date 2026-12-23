#!/usr/bin/env node
// Checks Job Desk before a commit or a release: types, engine tests, and the screens.
//
//   npm run check             everything, side by side
//   npm run check -- engine   one part: types, engine or screens
import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

const app = path.resolve(import.meta.dirname, "..");
const tests = fs.readdirSync(path.join(app, "tests")).filter((f) => f.endsWith(".test.mjs")).map((f) => path.join("tests", f));
const parts = {
  types: [path.join("node_modules", "typescript", "bin", "tsc"), "--noEmit", "--incremental", "--tsBuildInfoFile", path.join("node_modules", ".cache", "job-desk.tsbuildinfo")],
  engine: ["--test", ...tests],
  screens: [path.join("tests", "screens.mjs")],
};

const asked = process.argv.slice(2);
const unknown = asked.filter((a) => !Object.hasOwn(parts, a));
if (unknown.length) { console.error(`No check called ${unknown.join(", ")}. Use: ${Object.keys(parts).join(", ")}`); process.exit(2); }
for (const [need, fix] of [["node_modules/typescript", "npm install"], ["career-ops/node_modules/playwright-core", "npm run engine:deps"]]) {
  if (!fs.existsSync(path.join(app, need))) { console.error(`Some packages are missing. Run: ${fix}`); process.exit(2); }
}

const run = (name) => new Promise((resolve) => {
  const t = Date.now();
  let out = "";
  const child = spawn(process.execPath, parts[name], { cwd: app, windowsHide: true });
  child.stdout.on("data", (d) => { out += d; });
  child.stderr.on("data", (d) => { out += d; });
  child.on("close", (exit) => {
    const ok = exit === 0;
    console.log(`${ok ? "ok     " : "FAILED "} ${name} (${((Date.now() - t) / 1000).toFixed(1)} s)`);
    if (!ok || asked.length) console.log(out.trimEnd());
    resolve(ok);
  });
});

const results = await Promise.all((asked.length ? asked : Object.keys(parts)).map(run));
process.exit(results.every(Boolean) ? 0 : 1);
