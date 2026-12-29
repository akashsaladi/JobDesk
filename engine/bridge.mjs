// Job Desk engine bridge.
//
// One bridge process runs per person. It loads career-ops' own web route handlers
// (web/src/app/api/**/route.ts) in plain Node and calls them directly, so Job Desk
// runs exactly the same engine code as the career-ops web UI, with no web server.
//
// Protocol: one JSON object per line.
//   in : {"id":1,"route":"pipeline","method":"GET","query":{},"body":null,"params":{}}
//   in : {"id":1,"cancel":true}
//   in : {"id":1,"script":{"name":"...","input":{}}} an allowlisted career-ops script (scripts.mjs)
//   out: {"id":1,"status":200,"json":{...}}              a JSON reply
//   out: {"id":1,"status":200,"event":{...}}             one line of a streamed reply
//   out: {"id":1,"status":200,"end":true}                end of a streamed reply
//   out: {"id":1,"status":200,"text":"...","type":"..."} any other text reply
//   out: {"id":1,"status":200,"base64":"...","type":"application/pdf"} a file
//   out: {"id":1,"error":"..."}                           the bridge itself failed
//   out: {"ready":true,"person":"...","dataRoot":"..."}   once, at start
import { register } from "node:module";
import path from "node:path";
import fs from "node:fs";
import readline from "node:readline";
import { pathToFileURL } from "node:url";
import { NextRequest } from "./next-server-shim.mjs";
import { timeRun } from "./run-times.mjs";

const codeRoot = path.resolve(process.env.CAREER_OPS_CODE_ROOT || process.argv[2] || "");
const dataRoot = process.env.CAREER_OPS_ROOT ? path.resolve(process.env.CAREER_OPS_ROOT) : codeRoot;
const webDir = path.join(codeRoot, "web");
const apiDir = path.join(webDir, "src", "app", "api");

const out = (obj) => process.stdout.write(JSON.stringify(obj) + "\n");
// Anything a library prints must not corrupt the protocol on stdout.
console.log = console.info = console.debug = (...a) => process.stderr.write(a.map(String).join(" ") + "\n");

if (!fs.existsSync(apiDir)) {
  out({ fatal: `career-ops was not found at ${codeRoot}. Choose the career-ops folder in Settings.` });
  process.exit(2);
}

process.env.CAREER_OPS_CODE_ROOT = codeRoot;
process.env.CAREER_OPS_ROOT = dataRoot;
// career-ops resolves the checkout from the working folder, which it expects to be web/.
process.chdir(webDir);
register("./loader.mjs", import.meta.url, { data: { webSrc: path.join(webDir, "src") } });

const handlers = new Map();
async function handlerFor(route) {
  if (!/^[a-z0-9\-/[\]]+$/i.test(route) || route.includes("..")) throw new Error("bad route");
  if (!handlers.has(route)) {
    const file = path.join(apiDir, ...route.split("/"), "route.ts");
    if (!fs.existsSync(file)) throw new Error(`no such route: ${route}`);
    handlers.set(route, import(pathToFileURL(file).href));
  }
  return handlers.get(route);
}

const running = new Map(); // id -> { abort, reader }

// A short list of career-ops' read-only library functions the job page needs
// (the web UI reads these in server components, not through an API route).
const LIBS = {
  "career-ops": { file: "lib/career-ops.ts", fns: ["readReport", "findApplication", "pipelineSummary", "pdfPathStatusForReport", "readStatusLog", "readLanguageConfig", "readInbox"] },
  "report-header": { file: "lib/report-header.mjs", fns: ["readReport"] },
};
// Resumes: list, read, lay out in a template, compile, and the AI step that writes them.
async function callLatex(msg) {
  const { id, latex: a } = msg;
  const ac = new AbortController();
  running.set(id, { abort: ac });
  try {
    const L = await import("./latex.mjs");
    let json;
    if (a.action === "list") json = L.list();
    else if (a.action === "read") json = L.read(a.name);
    else if (a.action === "compile") json = await L.compile(a.name, a.content, { auto: !!a.auto });
    else if (a.action === "sync-view") json = L.syncView(a.name, a.line);
    else if (a.action === "sync-edit") json = L.syncEdit(a.name, a.page, a.x, a.y);
    else if (a.action === "versions") json = L.versions(a.name);
    else if (a.action === "version-name") json = L.labelVersion(a.name, a.id, a.label);
    else if (a.action === "version") json = L.version(a.name, a.id);
    else if (a.action === "files") json = await (await import("./files.mjs")).list(a);
    else if (a.action === "trash") json = await (await import("./trash.mjs")).trash(a);
    else if (a.action === "tailored") json = await (await import("./tailored-run.mjs")).tailored(a, (ev) => out({ id, status: 200, event: ev }), ac.signal);
    // The main resume is laid out from cv.md; an HTML one is turned into LaTeX.
    else if (a.action === "write") json = await (a.source?.kind === "cv" ? (await import("./tailored-run.mjs")).main : L.write)(a, (ev) => out({ id, status: 200, event: ev }), ac.signal);
    else if (a.action === "resumes") json = await (await import("./resumes.mjs")).resumes();
    else if (a.action === "resume-templates") json = await (await import("./resumes.mjs")).templates();
    else if (a.action === "resume-default") json = await (await import("./resumes.mjs")).setDefault(a.template);
    else if (a.action === "resume-use") json = await (await import("./resumes.mjs")).use(a);
    else if (a.action === "resume-copy") json = await (await import("./resumes.mjs")).copy(a);
    else if (a.action === "resume-new") json = await (await import("./own-resume.mjs")).create(a);
    else if (a.action === "resume-rename") json = await (await import("./own-resume.mjs")).rename(a);
    else if (a.action === "resume-main-file") json = await (await import("./own-resume.mjs")).mainFile(a);
    else if (a.action === "resume-make-main") json = await (await import("./own-resume.mjs")).makeMain(a);
    else if (a.action === "resume-words") json = (await import("./own-resume.mjs")).words(a);
    else if (a.action === "resume-picture") json = (await import("./own-resume.mjs")).picture(a);
    else if (a.action === "resume-archive") json = await (await import("./resumes.mjs")).archive(a);
    else if (a.action === "resume-label") json = await (await import("./resumes.mjs")).label(a);
    else if (a.action === "ai-check") json = await (await import("./agent.mjs")).check(a, ac.signal);
    else if (a.action === "ai-models") json = await (await import("./ai-models.mjs")).list(a, ac.signal);
    else if (a.action === "ai-choose") json = await (await import("./ai-models.mjs")).choose(a);
    else if (a.action === "new-person") json = await (await import("./setup.mjs")).newPerson(a);
    else if (a.action === "cover") json = await (await import("./cover.mjs")).make(a, (ev) => out({ id, status: 200, event: ev }), ac.signal);
    else if (a.action === "prep") json = await (await import("./prep.mjs")).make(a, (ev) => out({ id, status: 200, event: ev }), ac.signal);
    else if (a.action === "checks") json = await (await import("./checks.mjs")).run(a, ac.signal);
    else if (a.action === "mode") json = await (await import("./modes.mjs")).handle(a, (ev) => out({ id, status: 200, event: ev }), ac.signal);
    else if (a.action === "profile") json = await (await import("./profile.mjs")).run(a, (ev) => out({ id, status: 200, event: ev }), ac.signal);
    else if (a.action === "tracker") json = await (await import("./tracker.mjs")).run(a, (ev) => out({ id, status: 200, event: ev }), ac.signal);
    else if (String(a.action).startsWith("kit-")) json = await (await import("./interview.mjs")).handle(a, (ev) => out({ id, status: 200, event: ev }), ac.signal);
    else if (a.action === "apply") json = await (await import("./apply.mjs")).act(a);
    else if (a.action === "haveloc") json = await (await import("./haveloc.mjs")).run(a);
    else if (a.action?.startsWith("find-")) json = await (await import("./find.mjs")).act(a, (ev) => out({ id, status: 200, event: ev }), ac.signal);
    else throw new Error("unknown latex action");
    out({ id, status: 200, json });
  } catch (e) {
    out({ id, error: e instanceof Error ? e.message : String(e) });
  } finally {
    running.delete(id);
  }
}

async function callLib(msg) {
  const { id, lib, fn, args = [] } = msg;
  try {
    const spec = LIBS[lib];
    if (!spec || !spec.fns.includes(fn)) throw new Error(`not allowed: ${lib}.${fn}`);
    const mod = await import(pathToFileURL(path.join(webDir, "src", spec.file)).href);
    const json = await mod[fn](...args);
    out({ id, status: 200, json: json ?? null });
  } catch (e) {
    out({ id, error: e instanceof Error ? e.message : String(e) });
  }
}

// Two of career-ops' routes do a little more here. A tailoring run ("run", kind "pdf") takes
// the template and the file name that were picked, checked before the AI is asked. A check
// ("run", kind "evaluate") of a job that is in the list already gives it a new report number,
// and its resume goes along. A status change notes which resume the application went out with.
const bodyOf = (body) => { try { return (typeof body === "string" ? JSON.parse(body) : body) ?? {}; } catch { return {}; } };
async function noteStatus(body, json) {
  if (!json?.ok) return;
  try { await (await import("./resumes.mjs")).noteStatus(bodyOf(body)); } catch (e) { console.log("resume use not noted:", e?.message ?? e); }
}

/** Before a check. Gives what to do after it. Neither ever stops the check. */
async function beforeCheck() {
  const quiet = async (go) => { try { return await go(); } catch (e) { console.log("resumes not carried over:", e?.message ?? e); } };
  const R = await quiet(() => import("./resumes.mjs"));
  const was = R && await quiet(R.beforeCheck);
  return was ? () => quiet(() => R.afterCheck(was)) : null;
}

async function handle(msg) {
  const { id, route, method = "GET", query = {}, body = null, params = {} } = msg;
  const ac = new AbortController();
  running.set(id, { abort: ac });
  // How long a run's parts take, kept on this computer (run-times.mjs).
  const times = route === "run" && method === "POST" ? timeRun(dataRoot, bodyOf(body)) : null;
  try {
    let inside = (go) => go(), afterCheck = null;
    // A run reads which jobs the person wants. It never stops because of this.
    if (route === "run" && method === "POST") await import("./targets.mjs").then((T) => T.matchTargets(), () => {});
    if (route === "run" && method === "POST" && (bodyOf(body).kind ?? "evaluate") === "evaluate") afterCheck = await beforeCheck();
    if (route === "run" && method === "POST" && bodyOf(body).kind === "pdf") {
      const R = await import("./resumes.mjs");
      try { const picked = await R.choose(bodyOf(body)); inside = (go) => R.choice.run(picked, go); } catch (e) { return out({ id, status: 400, json: { error: e.message } }); }
    }
    const mod = await handlerFor(route);
    const fn = mod[method];
    if (typeof fn !== "function") throw new Error(`${route} has no ${method}`);
    const url = new URL(`http://job-desk.local/api/${route}`);
    for (const [k, v] of Object.entries(query)) if (v != null) url.searchParams.set(k, String(v));
    const init = { method, signal: ac.signal, headers: { "content-type": "application/json" } };
    if (body != null && method !== "GET") init.body = typeof body === "string" ? body : JSON.stringify(body);
    const res = await inside(() => fn(new NextRequest(url, init), { params: Promise.resolve(params) }));
    times?.mark("handler");
    const type = res.headers.get("content-type") || "";
    const status = res.status;
    if (!res.body) return out({ id, status, json: null });
    if (type.includes("application/json")) {
      const text = await res.text();
      let json = null; try { json = JSON.parse(text); } catch { json = { raw: text }; }
      if (route === "status" && method === "POST" && res.ok) await noteStatus(body, json);
      if (route === "pipeline" && method === "GET" && res.ok) await import("./tracker.mjs").then((T) => T.fillLinks(json?.applications), () => {});
      return out({ id, status, json });
    }
    // A file that was asked for (GET) comes back whole. Only runs (POST) are streamed.
    if ((type.startsWith("text/plain") && method !== "GET") || type.includes("ndjson") || type.includes("event-stream")) {
      // Streamed runs: pass each line on as it arrives.
      const reader = res.body.getReader();
      running.get(id).reader = reader;
      const dec = new TextDecoder();
      let buf = "";
      for (;;) {
        const { value, done } = await reader.read();
        if (done) break;
        buf += dec.decode(value, { stream: true });
        let nl;
        while ((nl = buf.indexOf("\n")) !== -1) {
          const line = buf.slice(0, nl).trim(); buf = buf.slice(nl + 1);
          if (!line) continue;
          let ev; try { ev = JSON.parse(line); } catch { ev = { type: "text", text: line + "\n" }; }
          times?.event(ev);
          // Before the app hears it is done and reads the list again.
          if (ev.type === "done" && afterCheck) { await afterCheck(); afterCheck = null; times?.mark("afterCheck"); }
          if (ev.type !== "keepalive") out({ id, status, event: ev });
        }
      }
      if (buf.trim()) { let ev; try { ev = JSON.parse(buf); } catch { ev = { type: "text", text: buf }; } times?.event(ev); out({ id, status, event: ev }); }
      if (afterCheck) { await afterCheck(); times?.mark("afterCheck"); }
      return out({ id, status, end: true });
    }
    if (type.startsWith("text/") || type.includes("xml") || type.includes("html")) {
      return out({ id, status, type, text: await res.text() });
    }
    const bytes = Buffer.from(await res.arrayBuffer());
    return out({ id, status, type, base64: bytes.toString("base64") });
  } catch (e) {
    if (ac.signal.aborted) return out({ id, status: 499, end: true });
    out({ id, error: e instanceof Error ? e.message : String(e) });
  } finally {
    running.delete(id);
    times?.end(ac.signal.aborted); // not waited for: the answer has gone out
    if (running.size === 0) process.stdout.write(""); // nothing pending
  }
}

// An engine nobody has used for a while leaves to give its memory back (about 90 MB).
// The app starts a fresh one on the next request. It never leaves while a job runs.
// It says why first, so the app knows a request sent in that moment went unread and resends it.
const IDLE_MS = Number(process.env.JOBDESK_ENGINE_IDLE_MS) || 180_000;
// An open apply form window counts as use too: the person may still be checking it or
// pressing Submit there, and leaving would close it. It holds for 30 minutes at most.
const APPLY_HOLD_MS = Number(process.env.JOBDESK_APPLY_HOLD_MS) || 30 * 60_000;
const applyOpen = () => [...(globalThis.__coApplySessions?.values() ?? [])].some((s) => { try { return !s.page.isClosed(); } catch { return false; } });
let lastUse = Date.now();
setInterval(() => {
  const idle = Date.now() - lastUse;
  if (running.size === 0 && idle > IDLE_MS && !(idle < APPLY_HOLD_MS && applyOpen())) { out({ idle: true }); process.exit(0); }
}, 15_000).unref();

const rl = readline.createInterface({ input: process.stdin, crlfDelay: Infinity });
rl.on("line", (line) => {
  lastUse = Date.now();
  if (!line.trim()) return;
  let msg; try { msg = JSON.parse(line); } catch { return; }
  if (msg.cancel) {
    const r = running.get(msg.id);
    if (r) { r.abort.abort(); r.reader?.cancel().catch(() => {}); }
    return;
  }
  if (msg.ping) return out({ pong: true, busy: running.size });
  if (msg.lib) return callLib(msg);
  if (msg.latex) return callLatex(msg);
  if (msg.script) return void import("./scripts.mjs").then((m) => m.handle(msg, out, running), (e) => out({ id: msg.id, error: e.message }));
  handle(msg);
});
// When the app closes, stdin ends: stop any agent runs, then leave.
rl.on("close", () => {
  for (const r of running.values()) { r.abort.abort(); r.reader?.cancel().catch(() => {}); }
  setTimeout(() => process.exit(0), running.size ? 1500 : 0);
});

out({ ready: true, codeRoot, dataRoot, pid: process.pid });
