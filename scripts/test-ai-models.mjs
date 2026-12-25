#!/usr/bin/env node
// The model and effort chosen for an assistant, Antigravity's output, and why a run failed.
// A pretend assistant takes the place of the real ones and writes down how it was started.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import readline from "node:readline";

const app = path.resolve(import.meta.dirname, "..");
const home = fs.mkdtempSync(path.join(os.tmpdir(), "job desk models-")), person = path.join(home, "people", "asha"), bin = path.join(home, "bin");
fs.mkdirSync(person, { recursive: true }); fs.mkdirSync(bin);
process.env.CAREER_OPS_ROOT = person;
const M = await import("../engine/ai-models.mjs");
const { parseAgy, noFileLinks } = await import("../engine/ai-antigravity.mjs");
const { explain, read } = await import("../engine/ai-errors.mjs");
let failed = 0;
const test = async (name, f) => { try { await f(); console.log(`ok    ${name}`); } catch (e) { failed++; console.log(`FAIL  ${name}\n      ${e.message}`); } };

await test("nothing chosen leaves the command as it is", () => { for (const c of ["claude", "codex", "antigravity", "kimi"]) assert.deepEqual(M.withChoice(c, ["exec", "hi"]), ["exec", "hi"]); });
await test("a choice is kept for the computer, and only a safe one", async () => {
  await M.choose({ cli: "claude", model: "opus", effort: "high" });
  assert.ok(fs.existsSync(path.join(home, "ai-models.json")));
  assert.deepEqual(M.withChoice("claude", ["-p", "hi"]), ["--model", "opus", "--effort", "high", "-p", "hi"]);
  for (const model of ["--yolo", "a b", "x&calc", "a\"b", "", "x".repeat(200)]) await assert.rejects(M.choose({ cli: "claude", model, effort: null }), model);
  await assert.rejects(M.choose({ cli: "claude", model: null, effort: "huge" }));
  await M.choose({ cli: "codex", model: "gpt-x", effort: "low" });
  assert.deepEqual(M.withChoice("codex", ["exec", "--json", "hi"]), ["exec", "-m", "gpt-x", "-c", "model_reasoning_effort=low", "--json", "hi"]);
});
await test("Antigravity's list becomes one model with its levels", () => {
  const l = M.readAgy("Fetching available models...\ngemini-x-high\tGemini X (High)\ngemini-x-low\tGemini X (Low)\nother\tOther\n", "Gemini X (Low)");
  assert.deepEqual(l, [{ id: "gemini-x", name: "Gemini X", efforts: ["low", "high"], effort: "low" }, { id: "other", name: "Other", efforts: [], effort: null }]);
  fs.writeFileSync(path.join(home, "ai-models.json"), JSON.stringify({ lists: { antigravity: { at: Date.now(), models: l } } }));
  assert.deepEqual(M.withChoice("antigravity", ["-p", "hi"], { model: "gemini-x", effort: null }), ["--model", "gemini-x-low", "-p", "hi"]);
  assert.deepEqual(M.withChoice("antigravity", ["-p", "hi"], { model: "gemini-x", effort: "high" }), ["--model", "gemini-x-high", "-p", "hi"]);
  assert.deepEqual(M.withChoice("antigravity", ["-p", "hi"], { model: "other", effort: "high" }), ["--model", "other", "-p", "hi"]);
});
await test("Antigravity's answer has no links to files on this computer", () => {
  assert.equal(noFileLinks("See [cv.md](file:///C:/a/cv.md) and [site](https://x.test)."), "See cv.md and [site](https://x.test).");
  assert.deepEqual(parseAgy('{"event":"result","result":{"status":"SUCCESS","response":"Hi [a](file:///C:/a)","usage":{"total_tokens":5}}}'), { text: "Hi a", tokens: 5, tokensAreTotal: true });
  assert.deepEqual(parseAgy('{"event":"step_update","step_update":{"step_type":"tool","state":"ACTIVE","tool_name":"read_file"}}'), { tool: "read_file" });
  assert.deepEqual(parseAgy('{"event":"result","result":{"status":"ERROR","error":"quota exceeded"}}'), { error: "quota exceeded" });
  assert.equal(parseAgy("plain words"), null);
});
await test("a failure says why", () => {
  const why = (err, o = {}) => explain({ cli: "claude", name: "Claude Code", code: 1, err, ...o })?.kind;
  assert.equal(why("You've hit your limit \u00b7 resets 5:30pm"), "limit");
  assert.equal(why("Not logged in \u00b7 Please run /login"), "signin");
  assert.equal(why("There's an issue with the selected model (x). It may not exist or you may not have access to it."), "model");
  assert.equal(why("getaddrinfo ENOTFOUND api.example.com"), "offline");
  assert.equal(why("", { minutes: 5 }), "timeout");
  assert.equal(explain({ cli: "claude", name: "Claude Code", code: 0, text: "All good, here is the long answer." }), null);
  const m = explain({ cli: "claude", name: "Claude Code", code: 1, err: "boom at C:\\Users\\someone\\x.js for a@b.com" });
  assert.ok(!/someone|a@b/.test(m.message)); assert.equal(read(m.message).kind, "other");
});

// Through the real engine, with a pretend Claude Code.
const fake = path.join(bin, "claude.js"), log = path.join(home, "args.json");
fs.writeFileSync(fake, `require("fs").writeFileSync(${JSON.stringify(log)}, JSON.stringify(process.argv.slice(2)));
if (process.argv.includes("haiku")) { console.error("You've hit your limit \u00b7 resets 5:30pm (Asia/Kolkata)"); process.exit(1); }
console.log(JSON.stringify({ type: "stream_event", event: { type: "content_block_delta", delta: { type: "text_delta", text: "READY" } } }));\n`);
if (process.platform === "win32") fs.writeFileSync(path.join(bin, "claude.cmd"), `@ECHO off\r\n"${process.execPath}" "%~dp0\\claude.js" %*\r\n`), fs.writeFileSync(path.join(bin, "claude.ps1"), `& "node" "$basedir/claude.js" $args\n`);
else { fs.writeFileSync(path.join(bin, "claude"), `#!/bin/sh\nexec "${process.execPath}" "${fake}" "$@"\n`, { mode: 0o755 }); }
fs.writeFileSync(path.join(home, "ai-models.json"), "{}");
const key = Object.keys(process.env).find((k) => k.toUpperCase() === "PATH") ?? "PATH";
const child = spawn(process.execPath, ["--no-warnings", path.join(app, "engine", "bridge.mjs")], { env: { ...process.env, [key]: bin + path.delimiter + process.env[key], CAREER_OPS_CODE_ROOT: path.join(app, "career-ops") }, stdio: ["pipe", "pipe", "inherit"] });
const waiting = new Map(); let id = 0;
readline.createInterface({ input: child.stdout }).on("line", (l) => { const m = JSON.parse(l); if (!m.event) { waiting.get(m.id)?.(m); waiting.delete(m.id); } });
const ask = (latex) => new Promise((r, no) => { waiting.set(++id, r); setTimeout(() => no(new Error("no answer")), 40_000).unref(); child.stdin.write(`${JSON.stringify({ id, latex })}\n`); });
await test("the engine starts the assistant with the choice, and says why it failed", async () => {
  assert.equal((await ask({ action: "ai-models", cli: "claude" })).json.models.length, 4);
  await ask({ action: "ai-choose", cli: "claude", model: "opus", effort: "max" });
  const good = await ask({ action: "ai-check", cli: "claude" });
  assert.ok(fs.existsSync(log), `the pretend assistant was not started: ${JSON.stringify(good)}`);
  const args = JSON.parse(fs.readFileSync(log, "utf8"));
  assert.deepEqual(args.slice(0, 4), ["--model", "opus", "--effort", "max"]);
  assert.ok(args.includes("--disallowedTools"), "its limits are still there");
  assert.equal(good.json?.ok, true, JSON.stringify(good));
  await ask({ action: "ai-choose", cli: "claude", model: "haiku", effort: null });
  assert.match((await ask({ action: "ai-check", cli: "claude" })).error, /used up Claude Code's limit.*5:30pm/);
});
child.stdin.end(); child.kill();
await new Promise((r) => { child.exitCode != null || child.signalCode ? r() : child.once("exit", r); });
fs.rmSync(home, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
process.exit(failed ? 1 : 0);
