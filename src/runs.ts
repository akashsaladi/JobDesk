// AI runs (check a job, tailor a resume, write a cover letter, research a company).
// They go on in the background while you use the rest of the app. Progress shows
// in a side notification; the whole log is kept so a failure can be explained.
import { useSyncExternalStore } from "react";
import { run as engineRun, type RunEvent } from "./engine";
import { notify, plainError, type NoteAction } from "./ui/notify";
import { store, type InboxJob } from "./state";
import { isOffline } from "./phone";
import { hidePaths } from "./os";
import { aiActions, whyRunFailed } from "./ui/ai-errors";

export type RunKind = "evaluate" | "pdf" | "cover" | "research";
export type Run = {
  id: number; person: string; kind: RunKind; input: string; label: string;
  state: "running" | "done" | "failed" | "stopped"; step: string; log: string; error?: string;
  /** Why the check ended on purpose before a score. Its state is "stopped", as nothing was made. */
  gate?: string;
  reportN?: number; started: number; ended?: number; cancel?: () => void;
};

let runs: Run[] = [];
let seq = 1;
const subs = new Set<() => void>();
const emit = () => { runs = [...runs]; subs.forEach((f) => f()); };
export const useRuns = () => useSyncExternalStore((f) => { subs.add(f); return () => subs.delete(f); }, () => runs);
const patch = (id: number, p: Partial<Run>) => { runs = runs.map((r) => (r.id === id ? { ...r, ...p } : r)); emit(); };

const VERB: Record<RunKind, string> = { evaluate: "Checking", pdf: "Making your resume for", cover: "Writing a cover letter for", research: "Researching" };
// Typical length of each kind, used only to move the progress bar sensibly.
const TYPICAL_S: Record<RunKind, number> = { evaluate: 180, pdf: 150, cover: 90, research: 150 };

export function cliId() { return store.get("cli", "claude"); }

/** The link to the computer dropped (phone only). What was started goes on there, so
 *  "Try again" would pay for the same work twice. */
const goesOn = (what: string) => notify({ type: "info", title: "The connection dropped", desc: `${what}: if it had started, it carries on on your computer and shows up here when it's done.`, dur: 12000 });

export function startRun(o: {
  person: string; kind: RunKind; input: string; label: string; extra?: Record<string, unknown>;
  onDone?: (r: Run) => void; actions?: (r: Run) => NoteAction[];
  /** Asked when the run failed: a way to go on without paying for the AI's part again. */
  rescue?: () => Promise<NoteAction | null>;
}) {
  const id = seq++;
  const r: Run = { id, person: o.person, kind: o.kind, input: o.input, label: o.label, state: "running", step: "Starting…", log: "", started: Date.now() };
  runs = [r, ...runs].slice(0, 40); emit();
  const note = notify({ type: "work", title: `${VERB[o.kind]} ${o.label}`, desc: "Starting…", pct: 3 });

  // The bar creeps towards 95% over the typical time, and jumps when real steps arrive.
  let pct = 3;
  const tick = setInterval(() => {
    const t = (Date.now() - r.started) / 1000;
    pct = Math.max(pct, Math.min(95, 100 * (1 - Math.exp(-t / (TYPICAL_S[o.kind] / 2.2)))));
    note.update({ pct });
  }, 1000);

  const cli = cliId(), errors: string[] = [];
  const onEvent = (e: RunEvent) => {
    const cur = runs.find((x) => x.id === id);
    if (!cur) return;
    if (e.type === "text") patch(id, { log: (cur.log + e.text).slice(-60_000) });
    else if (e.type === "status") { patch(id, { step: e.label, log: cur.log + `\n• ${e.label}\n` }); note.update({ desc: e.label }); }
    else if (e.type === "tool") { const step = toolStep(e.name); if (step) { patch(id, { step }); note.update({ desc: step }); } }
    else if (e.type === "error") { errors.push(e.msg); patch(id, { error: e.msg }); }
    else if (e.type === "gated") { const gate = gateReason(e.reason, e.message); patch(id, { gate, log: cur.log + `\n• Stopped before scoring: ${gate}\n` }); }
    else if (e.type === "done") patch(id, { reportN: e.reportN, state: cur.error ? "failed" : "done" });
  };

  engineRun(o.person, "run", { kind: o.kind, input: o.input, cliId: cliId(), ...o.extra }, onEvent)
    .then(({ done, cancel }) => {
      patch(id, { cancel: () => { cancel(); patch(id, { state: "stopped", ended: Date.now() }); } });
      return done;
    })
    .catch((e) => patch(id, { error: e instanceof Error ? e.message : String(e) }))
    .finally(async () => {
      clearInterval(tick);
      note.close();
      if (errors.length) patch(id, { error: whyRunFailed(errors, cli, runs.find((x) => x.id === id)?.log ?? "") });
      const fin = runs.find((x) => x.id === id)!;
      const state = fin.state === "stopped" ? "stopped" : fin.error ? "failed" : fin.gate ? "stopped" : "done";
      patch(id, { state, ended: Date.now(), cancel: undefined });
      const done = runs.find((x) => x.id === id)!;
      if (state === "done") {
        notify({ type: "ok", title: doneTitle(o.kind, o.label), desc: secs(done), dur: 9000, actions: o.actions?.(done) });
        o.onDone?.(done);
      } else if (state === "failed" && isOffline(done.error ?? "")) {
        goesOn(`${VERB[o.kind]} ${o.label}`);
      } else if (state === "failed") {
        const saved = await o.rescue?.().catch(() => null);
        notify({
          type: "error", title: `${failTitle(o.kind)} ${o.label}`, desc: plain(done.error),
          actions: [...(saved ? [saved] : []), ...aiActions(done.error), { label: "Try again", primary: !saved, run: () => startRun(o) }, ...(o.actions?.(done).filter((a) => a.label === "Show the log") ?? [])],
        });
      } else if (done.gate) {
        notify({
          type: "info", title: `Not scored: ${o.label}`, dur: 15000,
          desc: `Stopped before scoring: ${done.gate} No score was made, and ${inInbox(o) ? "the job is still in your inbox" : "the job was not added to My jobs"}.`,
          actions: o.actions?.(done).filter((a) => a.label === "Show the log"),
        });
      } else {
        notify({ type: "info", title: "Stopped", desc: `${VERB[o.kind]} ${o.label} was stopped.` });
      }
    });
  return id;
}

const tasks = new Set<string>();
/** What the AI or the engine is busy with, in words, or null. An update waits for it. */
export const working = () => {
  const r = runs.find((x) => x.state === "running");
  return r ? `${VERB[r.kind]} ${r.label}` : [...tasks][0] ?? null;
};

/** Resolves once a run has fully ended (done, failed or stopped). */
export function runEnded(id: number) {
  return new Promise<Run | undefined>((resolve) => {
    const check = () => {
      const r = runs.find((x) => x.id === id);
      if (!r || (r.ended && !r.cancel)) { subs.delete(check); resolve(r); }
    };
    subs.add(check);
    check();
  });
}

function toolStep(name: string) {
  if (/fetch|browser|navigate/i.test(name)) return "Reading the posting…";
  if (/search/i.test(name)) return "Looking up the company…";
  if (/read/i.test(name)) return "Reading your resume and profile…";
  if (/bash|write|edit/i.test(name)) return "Working…";
  return null;
}
const doneTitle = (k: RunKind, l: string) => ({ evaluate: `Checked: ${l}`, pdf: `Your resume for ${l} is ready`, cover: `Cover letter for ${l} is ready`, research: `Research on ${l} is ready` }[k]);
const failTitle = (k: RunKind) => ({ evaluate: "Could not check", pdf: "Could not make the resume for", cover: "Could not write the cover letter for", research: "Could not research" }[k]);
const GATE: Record<string, string> = {
  dealbreaker: "The job goes against one of your dealbreakers.",
  agency_confirmation: "The job comes from an agency, so the real employer has to be confirmed first.",
};
/** Why a check ended on purpose: the kind of stop, then what the AI said, cut between two words. */
function gateReason(reason: string, message?: string) {
  const all = hidePaths(message ?? "").replace(/\s+/g, " ").trim();
  const said = all.length > 300 ? `${all.slice(0, 300).replace(/\s+\S*$/, "")}…` : all;
  return [GATE[reason] ?? (said ? "" : "The AI needs more from you first."), said && !/[.!?…]$/.test(said) ? `${said}.` : said].filter(Boolean).join(" ");
}
/** A Haveloc job is checked from its saved posting, so its inbox link is in sourceUrl. */
const inInbox = (o: { person: string; input: string; extra?: Record<string, unknown> }) =>
  store.get<{ inbox?: InboxJob[] }>(`data.${o.person}`, {}).inbox?.some((j) => !j.done && (j.url === o.input || j.url === o.extra?.sourceUrl)) ?? false;
const secs = (r: Run) => `Took ${Math.round(((r.ended ?? Date.now()) - r.started) / 1000)} s.`;
const plain = (msg?: string) => plainError(msg) ?? "Something went wrong.";

/**
 * A background job that is not a career-ops run (write LaTeX, make a prep guide).
 * Same side notification as a run: a creeping bar, live steps, then done or failed.
 */
export function task<T>(o: {
  title: string; typical?: number;
  work: (step: (label: string) => void, onCancel: (f: () => void) => void) => Promise<T>;
  done: (r: T) => { title: string; desc?: string; actions?: NoteAction[] } | null;
  failTitle: string; retry?: boolean;
  /** What "Try again" does, when it is more than the same work once more. */
  again?: () => void;
}): Promise<T | null> {
  const note = notify({ type: "work", title: o.title, desc: "Starting…", pct: 3 });
  tasks.add(o.title);
  const t0 = Date.now();
  let pct = 3, cancel: (() => void) | null = null, stopped = false;
  const tick = setInterval(() => {
    pct = Math.max(pct, Math.min(95, 100 * (1 - Math.exp(-(Date.now() - t0) / 1000 / ((o.typical ?? 90) / 2.2)))));
    note.update({ pct });
  }, 1000);
  note.update({ actions: [{ label: "Stop", run: () => { stopped = true; cancel?.(); } }] });
  return o.work((label) => note.update({ desc: label }), (f) => { cancel = f; })
    .then((r) => {
      const d = o.done(r);
      if (d) notify({ type: "ok", dur: 9000, ...d });
      return r;
    })
    .catch((e) => {
      if (stopped) notify({ type: "info", title: "Stopped", desc: o.title });
      else if (isOffline(e)) goesOn(o.title);
      else notify({ type: "error", title: o.failTitle, desc: plain(e instanceof Error ? e.message : String(e)), actions: o.retry === false ? undefined : [...aiActions(e), { label: "Try again", primary: true, run: () => { if (o.again) o.again(); else task(o); } }] });
      return null;
    })
    .finally(() => { clearInterval(tick); note.close(); tasks.delete(o.title); });
}
