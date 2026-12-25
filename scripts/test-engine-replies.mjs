#!/usr/bin/env node
// Starts the engine with a made-up person and checks that a file asked for comes back whole.
//   node scripts/test-engine-replies.mjs
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import readline from "node:readline";

const app = path.resolve(import.meta.dirname, "..");
const person = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "job desk replies-")), "people", "asha");
const GUIDE = "# Interview Intel: Example Labs\n\n## Process Overview\n- **Rounds:** two\n\n{\"type\":\"done\"}\n\n## Likely Questions\n1. Tell me about the route planner.\n";
fs.mkdirSync(path.join(person, "interview-prep"), { recursive: true });
fs.writeFileSync(path.join(person, "interview-prep", "example-labs-analyst.md"), GUIDE);

const child = spawn(process.execPath, ["--no-warnings", path.join(app, "engine", "bridge.mjs")], {
  env: { ...process.env, CAREER_OPS_CODE_ROOT: path.join(app, "career-ops"), CAREER_OPS_ROOT: person }, stdio: ["pipe", "pipe", "inherit"],
});
const waiting = new Map();
let next = 1;
readline.createInterface({ input: child.stdout }).on("line", (l) => {
  const m = JSON.parse(l), w = waiting.get(m.id);
  if (!w) return;
  if (m.event) return w.events.push(m.event);
  waiting.delete(m.id); clearTimeout(w.timer);
  w.done({ ...m, events: w.events });
});
const ask = (msg) => new Promise((done, no) => {
  const id = next++;
  waiting.set(id, { done, events: [], timer: setTimeout(() => no(new Error("The engine gave no answer.")), 50_000) });
  child.stdin.write(JSON.stringify({ id, ...msg }) + "\n");
});

try {
  // The installer has a list of the engine files. One that is not on it is missing in the installed app.
  const listed = JSON.parse(fs.readFileSync(path.join(app, "src-tauri", "tauri.conf.json"), "utf8")).bundle.resources;
  const engine = fs.readdirSync(path.join(app, "engine"), { recursive: true }).map((x) => String(x).replaceAll("\\", "/")).filter((x) => /\.(mjs|json|tex)$/.test(x));
  assert.deepEqual(engine.filter((x) => !listed[`../engine/${x}`] && !["probe.mjs", "show.mjs", "timing.mjs", "try.mjs"].includes(x)), [], "engine files the installer leaves out");
  console.log("ok    the installer takes every engine file");
  const list = await ask({ route: "output" });
  assert.deepEqual(list.json.files.map((f) => f.path), ["interview-prep/example-labs-analyst.md"]);
  console.log("ok    the guides are listed");
  const one = await ask({ route: "output", query: { file: "interview-prep/example-labs-analyst.md" } });
  assert.equal(one.text, GUIDE, "a guide comes back as it is on disk");
  console.log("ok    a guide opens with its words");
  const none = await ask({ route: "output", query: { file: "interview-prep/nothing.md" } });
  assert.equal(none.status, 404);
  console.log("ok    one that is not there says so");
} catch (e) { console.log(`FAIL  ${e.message}`); process.exitCode = 1; }
finally {
  child.stdin.end(); child.kill();
  await new Promise((r) => { child.exitCode != null || child.signalCode ? r() : child.once("exit", r); });
  fs.rmSync(path.resolve(person, "..", ".."), { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
}
