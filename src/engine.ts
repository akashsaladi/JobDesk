// Talks to the career-ops engine. Each person has their own engine process
// (started by the native side on first use); a reply comes back as an "engine" event.
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { isPhone } from "./os";
import { keep, kept } from "./kept";
import { isOffline, setStatus } from "./phone";
import type { ResumeType } from "./resumes";

export type Reply = { status: number; json?: any; text?: string; base64?: string; type?: string };
export type RunEvent =
  | { type: "text"; text: string }
  | { type: "tool"; name: string }
  | { type: "status"; label: string }
  | { type: "error"; msg: string }
  /** A check that ended on purpose before a score (a dealbreaker, an agency, a closed posting). */
  | { type: "gated"; reason: string; message: string; confirmationRequired?: boolean; tokens?: number; costUsd?: number | null }
  | { type: "done"; tokens?: number; costUsd?: number | null; reportN?: number };

type Pending = {
  resolve: (r: Reply) => void;
  reject: (e: Error) => void;
  onEvent?: (e: RunEvent) => void;
  person: string;
  lastStatus: number;
  line: string;
  heard: boolean;
  /** Which start of the person's engine got the line (known once engine_send returns). */
  gen?: number;
  sent?: Promise<number | undefined>;
};
const idleExit = new Set<string>();

let nextId = 1;
const pending = new Map<number, Pending>();
let root = "";
let started: Promise<unknown> | null = null;

export function setRoot(r: string) { root = r; }
export function getRoot() { return root; }

// Hand a request's line to the person's engine and note which bridge took it.
function deliver(p: Pending) {
  p.gen = undefined;
  p.sent = invoke<number>("engine_send", { person: p.person, root, line: p.line }).then((g) => (p.gen = g));
  return p.sent;
}

// A bridge left. Requests it had either go to a fresh one (it left for being idle and
// never read them) or fail. Requests that went to a newer bridge are left alone.
function bridgeGone(id: number, p: Pending, gen: number | undefined, idle: boolean, why?: string) {
  const act = () => {
    if (!pending.has(id)) return;
    if (idle && !p.heard) { deliver(p).catch((e) => { pending.delete(id); p.reject(new Error(String(e))); }); return; }
    pending.delete(id);
    p.reject(new Error(why || "The engine stopped. Try again."));
  };
  if (gen == null || p.gen === gen) act();
  else if (p.gen == null) p.sent?.then((g) => { if (g === gen) act(); }, () => {});
}

function start() {
  if (!started) {
    started = listen<{ person: string; line: string; gen?: number }>("engine", ({ payload }) => {
      let m: any;
      try { m = JSON.parse(payload.line); } catch { return; }
      const bridge = `${payload.person}#${payload.gen ?? ""}`;
      if (m.idle) { idleExit.add(bridge); return; }
      if (m.fatal || m.exited) {
        const idle = idleExit.delete(bridge) && !m.fatal;
        for (const [id, p] of pending) if (p.person === payload.person) bridgeGone(id, p, payload.gen, idle, m.fatal);
        return;
      }
      if (typeof m.id !== "number") return;
      const p = pending.get(m.id);
      if (!p) return;
      p.heard = true;
      if (m.error) { pending.delete(m.id); p.reject(new Error(m.error)); return; }
      if (m.event) { p.lastStatus = m.status; p.onEvent?.(m.event); return; }
      if (m.end) { pending.delete(m.id); p.resolve({ status: m.status ?? p.lastStatus }); return; }
      pending.delete(m.id);
      p.resolve({ status: m.status, json: m.json, text: m.text, base64: m.base64, type: m.type });
    });
  }
  return started;
}

/** The link to the computer dropped (phone only): nothing sent before will be answered. */
export function dropPending(why: string) {
  const all = [...pending.values()];
  pending.clear();
  all.forEach((p) => p.reject(new Error(why)));
}

async function send(person: string, msg: object, onEvent?: (e: RunEvent) => void) {
  await start();
  const id = nextId++;
  const line = JSON.stringify({ id, ...msg });
  let p!: Pending;
  const done = new Promise<Reply>((resolve, reject) => { p = { resolve, reject, onEvent, person, lastStatus: 200, line, heard: false }; pending.set(id, p); });
  try {
    await deliver(p);
  } catch (e) {
    pending.delete(id);
    throw new Error(String(e));
  }
  return { id, done };
}

// Requests that only read. A phone keeps their answers for when the computer is away.
const READS = new Set(["read", "resumes", "resume-templates", "files", "versions", "kit-stories", "kit-tests", "kit-plan", "kit-ready", "kit-pack", "kit-questions", "kit-mock-list", "kit-progress", "ai-models", "find-list", "find-search"]);
function onlyReads(m: any) {
  if (m.route) return m.method === "GET";
  if (m.lib) return true;
  const a = m.latex;
  return !!a && (READS.has(a.action) || (a.action === "mode" && (a.op === "list" || a.op === "read")));
}

/** Send a request and wait for its one answer. `live`: from the computer itself, never a kept copy. */
async function ask(person: string, msg: object, live = false): Promise<Reply> {
  const now = async () => (await send(person, msg)).done;
  if (!isPhone || !onlyReads(msg)) return now();
  const key = `${person}\n${JSON.stringify(msg)}`;
  try {
    const r = await now();
    if ((r.status ?? 200) < 400) await keep(key, r);
    return r;
  } catch (e) {
    const old = isOffline(e) && !live ? await kept<Reply>(key) : undefined;
    if (old) return old;
    throw e;
  }
}

type CallOpts = { method?: "GET" | "POST" | "PUT" | "DELETE"; query?: Record<string, string | number | undefined>; body?: unknown; params?: Record<string, string>; live?: boolean };

/** Call a career-ops API route for a person and get its JSON. */
export async function call<T = any>(person: string, route: string, opts: CallOpts = {}): Promise<T> {
  // On a phone a status can change without the computer; it is sent when it's back.
  if (isPhone && route === "status" && opts.method === "POST") return (await setStatus(person, opts.body as never)) as T;
  return callNow<T>(person, route, opts);
}
export async function callNow<T = any>(person: string, route: string, opts: CallOpts = {}): Promise<T> {
  const r = await ask(person, { route, method: opts.method ?? "GET", query: opts.query ?? {}, body: opts.body ?? null, params: opts.params ?? {} }, opts.live);
  if (r.status >= 400) {
    const msg = r.json?.error ?? r.json?.message ?? r.text ?? `The engine said no (${r.status}).`;
    throw Object.assign(new Error(typeof msg === "string" ? msg : JSON.stringify(msg)), { status: r.status });
  }
  return (r.json ?? r.text) as T;
}

/** Call one of career-ops' read-only library functions. */
export async function lib<T = any>(person: string, libName: string, fn: string, ...args: unknown[]): Promise<T> {
  return (await ask(person, { lib: libName, fn, args })).json as T;
}

/** Start a long AI run (evaluate, tailor a resume, research...). Events arrive as they happen. */
export async function run(person: string, route: string, body: unknown, onEvent: (e: RunEvent) => void) {
  const { id, done } = await send(person, { route, method: "POST", body }, onEvent);
  return {
    done: done.then(async (r) => {
      if (r.status >= 400 && r.json) onEvent({ type: "error", msg: r.json.error ?? "The run could not start." });
      return r;
    }),
    cancel: () => invoke("engine_send", { person, root, line: JSON.stringify({ id, cancel: true }) }).catch(() => {}),
  };
}

/** context: TeX's "l.<n>" text; token: the command it was running when it stopped. */
export type TexProblem = { line: number | null; msg: string; context?: string; token?: string };
export type TexResult = {
  ok: boolean; name: string; pdf: string | null; ms: number; log: string;
  errors: TexProblem[]; warnings?: TexProblem[]; pages?: number | null;
  tex?: string; factBlocked?: boolean; factWarning?: string;
  /** SyncTeX data was kept, so the PDF and the source can be linked. */
  synctex?: boolean;
  type?: ResumeType; template?: string;
  /** Said to the person: a section with no place in the template, a page too many. */
  notes?: string[];
};
export type TexVersion = {
  /** Given by the person. Such a version is kept for good. */
  name?: string; id: string; time: number; bytes: number; lines: number };
export type SyncSpot = { page: number; line: number; x: number; y: number; w: number; h: number };

/** Resumes: list, read, lay out, compile, or have the AI write one (see engine/latex.mjs). */
export async function latex<T = any>(person: string, args: Record<string, unknown>, onEvent?: (e: RunEvent) => void) {
  const { id, done } = await send(person, { latex: args }, onEvent);
  return {
    done: done.then((r) => r.json as T),
    cancel: () => invoke("engine_send", { person, root, line: JSON.stringify({ id, cancel: true }) }).catch(() => {}),
  };
}
export const latexNow = async <T = any,>(person: string, args: Record<string, unknown>) => (await ask(person, { latex: args })).json as T;

/** Run one of career-ops' allowlisted scripts with checked input (see engine/scripts.mjs). */
export async function script<T = any>(person: string, name: string, input: Record<string, unknown> = {}) {
  return (await ask(person, { script: { name, input } })).json as T;
}

export const stopEngine = (person: string) => invoke("engine_stop", { person }).catch(() => {});
