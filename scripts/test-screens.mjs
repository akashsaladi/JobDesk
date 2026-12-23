#!/usr/bin/env node
// Opens the real screens in a hidden Chrome or Edge, with a pretend engine and a made-up
// person, and checks finding jobs and the AI account the way someone would use them.
//   node scripts/test-screens.mjs [only the cases whose name has this text]
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createServer } from "vite";

const only = process.argv[2] ?? "";
const BROWSER = [process.env.CHROME_PATH, "/usr/bin/google-chrome", "/usr/bin/chromium", "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
  "C:/Program Files/Google/Chrome/Application/chrome.exe", "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe"].find((p) => p && fs.existsSync(p));
assert.ok(BROWSER, "Chrome or Edge is needed for this test (or set CHROME_PATH)");
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/* ===== The pretend engine. Runs inside the page, before the app does. ===== */
function pretend(due) {
  if (location.protocol !== "http:") return;
  const set = (k, v) => localStorage.setItem(`jd.${k}`, JSON.stringify(v));
  const job = (n) => ({ url: `https://example.com/${n}`, company: `Firm ${n}`, role: "Analyst", done: false });
  const t = (window.t = { calls: [], scans: [], inbox: [job(1)], account: { signedIn: true, email: "asha@example.com", plan: "max" } });
  t.job = job;
  localStorage.clear();
  set("root", "/r"); set("person", "asha"); set("people", [{ id: "asha", name: "Asha Rao", ready: true }]);
  t.due = () => set("scanSchedule./r.asha", { hours: 1, next: 1 });
  if (due) t.due();
  // The schedule is looked at once a minute; here, five times a second.
  const every = window.setInterval.bind(window);
  window.setInterval = (f, ms, ...a) => every(f, ms === 60000 ? 200 : ms, ...a);

  const words = { positive: ["Saved Title"], negative: [], allow: [], block: [], blockHard: [], alwaysAllow: [], sinceDays: 7, ats: ["lever"], limitPerAts: 5 };
  const follow = { mapOn: false, file: "", missing: false, companies: [{ index: 0, name: "Acme", url: "https://acme.test", provider: "", on: true }], boards: [], india: {} };
  const callbacks = new Map();
  let nextId = 1, heard = 0;
  const say = (m) => callbacks.get(heard)?.({ event: "engine", id: 0, payload: { person: "asha", gen: 1, line: JSON.stringify(m) } });
  /** End a company scan with what it found. */
  t.finish = (s, r = {}) => { t.scans = t.scans.filter((x) => x !== s); say({ id: s.id, status: 200, json: { scanned: 1, found: 5, filtered: 0, duplicates: 0, added: 0, addedUrls: [], failed: [], skipped: 0, ...r } }); };
  const answer = (m) => {
    const ok = (json) => setTimeout(() => say({ id: m.id, status: 200, json }), 5);
    const a = m.latex;
    if (m.cancel) { const s = t.scans.find((x) => x.id === m.id); if (s) t.finish(s, { stopped: true }); return; }
    if (m.route === "pipeline") return ok({ applications: [], inbox: t.inbox });
    if (m.route === "clis") return ok({ clis: [{ id: "claude", name: "Claude Code", installed: true }, { id: "codex", name: "Codex", installed: true }, { id: "kimi", name: "Kimi", installed: true }] });
    if (m.route === "explore") return setTimeout(() => { say({ id: m.id, status: 200, event: { kind: "done", offers: [] } }); say({ id: m.id, status: 200, end: true }); }, 20);
    if (a?.action === "find-search") return ok({ filters: words, seededFrom: [] });
    if (a?.action === "find-list") return ok(follow);
    if (a?.action === "find-directory") return ok({ total: 90, hits: Array.from({ length: 30 }, (_, i) => ({ name: `Board ${a.offset + i + 1}`, url: `https://b${a.offset + i}.test`, ats: "lever", jobs: null })) });
    if (a?.action === "find-scan") {
      // The engine's own rule: one company scan at a time.
      if (t.scans.length) return setTimeout(() => say({ id: m.id, error: "A company scan is already running for this profile, maybe from another device. Its new jobs will appear in your inbox." }), 5);
      t.scans.push({ id: m.id, since: a.since });
      return setTimeout(() => { say({ id: m.id, status: 200, event: { kind: "start", total: 10 } }); say({ id: m.id, status: 200, event: { kind: "progress", done: 3, total: 10 } }); }, 5);
    }
    // Anything else: nothing there yet.
    ok({ scores: {}, roles: 0, error: null, items: [], jobs: [], files: [] });
  };
  window.__TAURI_EVENT_PLUGIN_INTERNALS__ = { unregisterListener() {} };
  window.__TAURI_INTERNALS__ = {
    metadata: { currentWindow: { label: "main" }, currentWebview: { label: "main", windowLabel: "main" } },
    transformCallback: (f) => { callbacks.set(nextId, f); return nextId++; },
    unregisterCallback: (id) => callbacks.delete(id),
    convertFileSrc: (p) => p,
    invoke: async (cmd, args) => {
      if (cmd === "plugin:event|listen") { if (args.event === "engine") heard = args.handler; return 1; }
      if (cmd === "engine_send") { const m = JSON.parse(args.line); t.calls.push(m); answer(m); return 1; }
      if (cmd === "list_people") return [{ id: "asha", name: "Asha Rao", ready: true }];
      if (cmd === "check_root") return true;
      if (cmd === "find_tools") return { claude: "/bin/claude" };
      if (cmd === "ai_account") { t.asked = args.cli; return args.cli === "kimi" ? null : t.account; }
      if (cmd === "open_setup_terminal") { t.opened = args.kind; return null; }
      if (cmd === "plugin:app|version") return "0.0.0";
      return null;
    },
  };
}

/* ===== The browser ===== */
const vite = await createServer({ logLevel: "error", server: { port: 0, strictPort: false, hmr: false } });
await vite.listen();
const url = `http://localhost:${vite.httpServer.address().port}/`;
const profile = fs.mkdtempSync(path.join(os.tmpdir(), "job desk screens-"));
const chrome = spawn(BROWSER, ["--headless=new", "--remote-debugging-port=0", `--user-data-dir=${profile}`, "--no-first-run", "--disable-gpu", "--window-size=1300,900", ...(process.env.CI ? ["--no-sandbox"] : []), "about:blank"], { stdio: ["ignore", "ignore", "pipe"] });
const devtools = await new Promise((resolve, reject) => {
  let s = "";
  chrome.stderr.on("data", (d) => { const m = /DevTools listening on (ws:\S+)/.exec(s += d); if (m) resolve(m[1]); });
  chrome.on("exit", () => reject(new Error(`The browser closed.\n${s}`)));
});

async function open(due) {
  const { host } = new URL(devtools);
  const tab = await (await fetch(`http://${host}/json/new?about:blank`, { method: "PUT" })).json();
  const ws = new WebSocket(tab.webSocketDebuggerUrl);
  await new Promise((r) => { ws.onopen = r; });
  const waiting = new Map();
  const errors = [];
  let id = 0;
  ws.onmessage = ({ data }) => {
    const m = JSON.parse(data);
    if (m.method === "Runtime.exceptionThrown") errors.push(m.params.exceptionDetails.exception?.description ?? m.params.exceptionDetails.text);
    waiting.get(m.id)?.(m); waiting.delete(m.id);
  };
  const cdp = (method, params = {}) => new Promise((r) => { waiting.set(++id, r); ws.send(JSON.stringify({ id, method, params })); });
  const js = async (f, ...args) => {
    const { result } = await cdp("Runtime.evaluate", { expression: `(${f})(...${JSON.stringify(args)})`, awaitPromise: true, returnByValue: true });
    if (result.exceptionDetails) throw new Error(result.exceptionDetails.exception?.description ?? result.exceptionDetails.text);
    return result.result.value;
  };
  const until = async (what, f, ...args) => {
    for (const end = Date.now() + 15_000; Date.now() < end; await sleep(40)) if (await js(f, ...args).catch(() => false)) return;
    throw new Error(`Never happened: ${what}. The screen says:\n${(await js(() => document.body.innerText)).slice(0, 1500)}\n${errors.join("\n").slice(0, 1500)}`);
  };
  await cdp("Page.enable");
  await cdp("Runtime.enable");
  await cdp("Page.addScriptToEvaluateOnNewDocument", { source: `(${pretend})(${due})` });
  await cdp("Page.navigate", { url });
  const page = {
    js, until,
    click: (text) => until(`a "${text}" button`, (x) => { const b = [...document.querySelectorAll("button")].find((e) => e.textContent.trim().startsWith(x) && !e.disabled && e.offsetParent); b?.click(); return !!b; }, text),
    says: (text) => until(`"${text}" on the screen`, (x) => document.body.innerText.includes(x), text),
    has: (text) => js((x) => document.body.innerText.includes(x), text),
    type: (label, text) => js((l, v) => { const e = [...document.querySelectorAll("[role=dialog] textarea")][l]; Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value").set.call(e, v); e.dispatchEvent(new Event("input", { bubbles: true })); }, label, text),
    close: () => cdp("Page.close"),
  };
  await page.click("Find jobs");
  return page;
}

/* ===== What someone does ===== */
const cases = {
  "scan: a scheduled scan shows on the page and can be stopped": async () => {
    const p = await open(true);
    await p.says("3 of 10 done");
    assert.equal(await p.has("Search job sites"), true, "job sites can still be searched meanwhile");
    await p.click("Stop");
    await p.until("the scan to stop", () => !window.t.scans.length);
    await p.click("Scan my companies");
    await p.says("Scanning the companies you follow");
    assert.equal(await p.has("already running"), false);
    return p;
  },
  "scan: an old result isn't lost when a scheduled scan starts, and Retry takes over": async () => {
    const p = await open(false);
    await p.click("Scan my companies");
    await p.until("the scan", () => window.t.scans.length === 1);
    await p.js(() => window.t.finish(window.t.scans[0], { filtered: 5, breakdown: { title: 0, location: 0, date: 5 } }));
    await p.says("No new jobs this time");
    await p.js(() => window.t.due());
    await p.until("the scheduled scan", () => window.t.scans[0]?.since === 7);
    assert.equal(await p.has("No new jobs this time"), true);
    await p.click("Retry all dates");
    await p.until("a scan of all dates", () => window.t.scans[0]?.since === 0);
    await p.says("3 of 10 done");
    assert.equal(await p.has("already running"), false);
    return p;
  },
  "words: ones that weren't saved are still there on Edit search": async () => {
    const p = await open(false);
    await p.click("Change what to look for");
    await p.until("the saved words", () => document.querySelector("[role=dialog] textarea")?.value === "Saved Title");
    await p.type(0, "Only This Once");
    await p.js(() => document.querySelector("[role=dialog] input[type=checkbox]").click());
    await p.click("Search now");
    await p.click("Edit search");
    await p.until("the words box", () => !!document.querySelector("[role=dialog] textarea"));
    await sleep(150);
    assert.equal(await p.js(() => document.querySelector("[role=dialog] textarea").value), "Only This Once");
    assert.equal(await p.js(() => window.t.calls.some((c) => c.route === "portals")), false, "nothing was saved");
    return p;
  },
  "companies: the directory keeps its place when new jobs arrive": async () => {
    const p = await open(false);
    await p.click("Follow companies");
    await p.click("Discover companies");
    await p.says("Board 1");
    await p.click("Next");
    await p.says("Board 31");
    const asked = () => p.js(() => window.t.calls.filter((c) => c.latex?.action === "find-directory").length);
    const before = await asked();
    await p.js(() => { const l = document.querySelector("[role=dialog] .co-list"); l.dataset.same = "yes"; l.scrollTop = 200; window.t.at = l.scrollTop; window.t.due(); });
    await p.until("the scheduled scan", () => window.t.scans.length === 1);
    await p.js(() => { window.t.inbox = [window.t.job(1), window.t.job(2)]; window.t.finish(window.t.scans[0], { added: 1 }); });
    await p.until("the new job", () => JSON.parse(localStorage.getItem("jd.data.asha")).inbox.length === 2);
    await sleep(500);
    assert.equal(await asked(), before, "the directory was read again");
    assert.deepEqual(await p.js(() => { const l = document.querySelector("[role=dialog] .co-list"); return [l?.dataset.same, l?.scrollTop === window.t.at && window.t.at > 0]; }), ["yes", true]);
    return p;
  },
  "account: Settings says who is signed in to the AI": async () => {
    const p = await open(false);
    await p.click("Settings");
    await p.says("asha@example.com");
    await p.says("Max plan");
    await p.js(() => { window.t.account = { signedIn: false }; });
    await p.click("Home");
    await p.click("Settings");
    await p.says("Not signed in");
    await p.click("Sign in");
    await p.until("the sign-in window", () => window.t.opened === "login-claude");
    await p.js(() => { window.t.account = { signedIn: true, email: "new@example.com" }; window.dispatchEvent(new Event("focus")); });
    await p.says("new@example.com");
    const pick = (id) => p.js((v) => { const s = [...document.querySelectorAll("select")].find((e) => [...e.options].some((o) => o.value === "codex")); s.value = v; s.dispatchEvent(new Event("change", { bubbles: true })); }, id);
    await p.js(() => { window.t.account = { signedIn: true, email: "other@example.com" }; });
    await pick("codex");
    await p.says("other@example.com");
    await pick("kimi");
    await p.says("can't see which account");
    assert.equal(await p.has("other@example.com"), false, "the last assistant's account is gone");
    return p;
  },
};

let failed = 0;
try {
  for (const [name, f] of Object.entries(cases)) {
    if (!name.includes(only)) continue;
    const at = Date.now();
    try { const p = await f(); console.log(`ok    ${name} (${Date.now() - at} ms)`); await p.close(); }
    catch (e) { failed++; console.log(`FAIL  ${name}\n      ${e.message.split("\n").slice(0, 30).join("\n      ")}`); }
  }
} finally {
  chrome.removeAllListeners("exit");
  chrome.kill();
  await vite.close();
  await sleep(500);
  try { fs.rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }); } catch { /* the browser still holds a file */ }
}
process.exit(failed ? 1 : 0);
