// How long the parts of an AI run take, and what it used, so speed can be measured.
// One line per run in data/run-times.jsonl, on this computer only. Nothing in the app reads it.
//
// A line has times, counts and fixed words. It never has a link, a company, a title, the
// posting, the resume or the words of an error. What can't be told from those is "other".
//
// Times are milliseconds from the start of the request. A part that never came is null.
// "tokens" is what the AI's program reports. For Claude it includes input read from its
// cache, which costs far less, so it can't be turned into a price. "costUsd" is its own figure.
import fs from "node:fs/promises";
import path from "node:path";

export const KEEP = 500;
export const PHASES = ["handler", "firstEvent", "firstText", "saving", "done", "afterCheck", "end"];
const KINDS = new Set(["evaluate", "pdf", "cover", "research", "fix-portal"]);
const CLI = /^[a-z][a-z0-9-]{0,29}$/;
const TOOL = /^[A-Za-z][\w-]{0,59}$/;
const number = (v) => (typeof v === "number" && Number.isFinite(v) ? v : null);

/** Lines are written one after the other, so two runs that end together both stay. */
let writing = Promise.resolve();
function keep(root, row) {
  writing = writing.then(async () => {
    const dir = path.join(root, "data"), file = path.join(dir, "run-times.jsonl");
    // Only data/ itself: a missing root is a problem the engine has to see.
    await fs.mkdir(dir).catch(() => {});
    await fs.appendFile(file, JSON.stringify(row) + "\n");
    const lines = (await fs.readFile(file, "utf8")).split("\n").filter(Boolean);
    if (lines.length <= KEEP) return;
    const next = `${file}.${process.pid}.tmp`;
    await fs.writeFile(next, lines.slice(-KEEP).join("\n") + "\n");
    await fs.rename(next, file).catch(() => fs.rm(next, { force: true }));
  }).catch(() => {});
  return writing;
}

/** Starts the clock of one run. Nothing here throws, and the run never waits for it. */
export function timeRun(root, body, now = () => performance.now()) {
  const t0 = now(), at = new Date().toISOString();
  const ms = Object.fromEntries(PHASES.map((p) => [p, null])), tools = new Map();
  const mark = (phase) => { ms[phase] ??= Math.round(now() - t0); };
  let outcome = null, tokens = null, costUsd = null, ended = null;
  return {
    mark,
    /** One event of the stream, as it arrives from the engine. */
    event(ev) {
      if (!ev || ev.type === "keepalive") return;
      mark("firstEvent");
      if (ev.type === "text") mark("firstText");
      else if (ev.type === "tool") { const name = TOOL.test(ev.name) ? ev.name : "other"; tools.set(name, (tools.get(name) ?? 0) + 1); }
      // "Saving report…" in a check, "Rendering PDF…" for a resume: the AI's part is over.
      else if (ev.type === "status" && /^(Saving report|Rendering PDF)/.test(ev.label)) mark("saving");
      else if (ev.type === "error") { if (outcome !== "timeout") outcome = /passed the \d+s time limit/.test(ev.msg) ? "timeout" : "error"; }
      else if (ev.type === "done" || ev.type === "gated") {
        mark("done");
        tokens = number(ev.tokens); costUsd = number(ev.costUsd);
        outcome ??= ev.type; // an error before it counts, as it does in the app
      }
    },
    /** The run is over. One that ended without a word was stopped by someone, or broke. */
    end(cancelled = false) {
      if (ended) return ended;
      mark("end");
      return ended = keep(root, {
        at, kind: KINDS.has(body?.kind ?? "evaluate") ? body?.kind ?? "evaluate" : "other",
        cli: CLI.test(body?.cliId ?? "") ? body.cliId : null,
        outcome: outcome ?? (cancelled ? "cancelled" : "error"),
        ms, tools: Object.fromEntries(tools), tokens, costUsd,
      });
    },
  };
}

const median = (l) => { const m = l.length >> 1; return l.length % 2 ? l[m] : Math.round((l[m - 1] + l[m]) / 2); };

/**
 * The lines of the file (text or already read), by kind:
 * { evaluate: { runs, outcomes: { done: 3 }, phases: { done: { n, median, max } } } }.
 * A line that can't be read is left out, and so is a part no run got to.
 */
export function summarise(lines) {
  const kinds = {};
  for (const line of lines) {
    let r = line;
    if (typeof line === "string") try { r = JSON.parse(line); } catch { continue; }
    if (!r?.kind || !r.ms) continue;
    const k = (kinds[r.kind] ??= { runs: 0, outcomes: {}, phases: {} });
    k.runs++;
    k.outcomes[r.outcome] = (k.outcomes[r.outcome] ?? 0) + 1;
    for (const p of PHASES) if (number(r.ms[p]) != null) (k.phases[p] ??= []).push(r.ms[p]);
  }
  for (const k of Object.values(kinds)) for (const [p, all] of Object.entries(k.phases)) {
    all.sort((a, b) => a - b);
    k.phases[p] = { n: all.length, median: median(all), max: all.at(-1) };
  }
  return kinds;
}
