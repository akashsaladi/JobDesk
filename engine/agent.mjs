// Runs the user's AI assistant headless through career-ops' own launcher, with the
// same tool limits career-ops gives that kind of worker (no file writes, no shell).
// The agent replies with text; Job Desk's backend decides what, if anything, to save.
import path from "node:path";
import { pathToFileURL } from "node:url";
import { explain } from "./ai-errors.mjs";

const codeRoot = () => process.env.CAREER_OPS_CODE_ROOT;
const dataRoot = () => process.env.CAREER_OPS_ROOT;

/** kind: a career-ops worker kind ("pdf" = local read-only, "research" = read-only plus web).
 *  onEvent: optional, gets each parsed event ({ tool } when it uses a tool, { text } as it writes). */
export async function runAgent({ kind, prompt, cli = "claude", timeoutMs = 300_000, onEvent }, signal) {
  const web = path.join(codeRoot(), "web", "src", "lib");
  const imp = (f) => import(pathToFileURL(path.join(web, f)).href);
  const [{ resolveCliOrFallback }, { spawnHeadlessCli }, { claudeCliArgs }, { capabilitiesFor }, support, shared] = await Promise.all([
    import("./ai-clis.mjs"), import("./ai-launch.mjs"), imp("claude-invocation.mjs"), imp("worker-capabilities.mjs"), imp("run-cli-support.mjs"), imp("cli-failure-patterns.mjs"),
  ]);
  const resolved = resolveCliOrFallback(cli);
  if (!resolved) throw new Error("No AI assistant is installed. Install Claude Code, then try again.");
  const { spec, binPath } = resolved;
  const capabilities = capabilitiesFor(kind);
  const split = path.resolve(codeRoot()) !== path.resolve(dataRoot());
  const args = spec.id === "claude"
    ? claudeCliArgs({ kind, prompt, codeRoot: split ? codeRoot() : undefined })
    : (spec.streamArgs ?? spec.args)(prompt);

  const child = spawnHeadlessCli(binPath, args, { cwd: dataRoot(), env: process.env }, { cliId: spec.id, capabilities });
  let late = false, started = null, err = "", odd = "";
  const errors = [];
  const kill = () => { try { child.kill("SIGTERM"); } catch { /* gone */ } };
  signal?.addEventListener("abort", kill, { once: true });
  const timer = setTimeout(() => { late = true; kill(); }, timeoutMs);
  child.stdout.setEncoding("utf8");
  // Its last words, to say why when it fails.
  child.stderr?.setEncoding("utf8").on("data", (d) => { err = (err + d).slice(-8000); });
  const join = support.createAgentTextJoiner();
  let buf = "", text = "";
  const take = (line) => { const ev = spec.parseEvent(line); if (ev) onEvent?.(ev); if (ev?.error) errors.push(String(ev.error)); if (!ev && !line.startsWith("{")) odd = `${odd}${line}\n`.slice(-4000); const t = join(ev); if (t) text += t; };
  child.stdout.on("data", (chunk) => {
    if (!spec.parseEvent) { text += chunk; return; }
    buf += chunk; let nl;
    while ((nl = buf.indexOf("\n")) !== -1) {
      const line = buf.slice(0, nl).trim(); buf = buf.slice(nl + 1);
      if (line) take(line);
    }
  });
  const code = await new Promise((res) => { child.on("close", res); child.on("error", (e) => { started = e; res(-1); }); });
  clearTimeout(timer);
  if (signal?.aborted) throw new Error("Stopped.");
  if (buf.trim() && spec.parseEvent) take(buf.trim());
  const why = explain({ cli: spec.id, name: spec.name, code, errors, err, out: odd, text, started, minutes: late ? Math.round(timeoutMs / 60_000) : undefined, shared });
  // An answer that came whole is used, even when the program ended badly after it.
  if (why && !/<<\/|\{/.test(text)) throw new Error(why.message);
  return { text, code };
}

/** Whether the chosen assistant answers: installed, signed in and with some use left. Uses very little of it. */
export async function check({ cli }, signal) {
  const { text, code } = await runAgent({ kind: "pdf", prompt: "This is a connection test. Reply with the single word READY and nothing else. Do not read any files.", cli, timeoutMs: 90_000 }, signal);
  const said = text.replace(/\s+/g, " ").trim();
  return { ok: /\bready\b/i.test(said) && said.length < 200, code, said: said.slice(0, 220) };
}

/** The body between a line `<<tag>>` and a line `<</tag>>`, or null. The first closer wins. */
export function envelope(text, tag) {
  const m = new RegExp(`^<<${tag}>>\\s*$([\\s\\S]*?)^<</${tag}>>\\s*$`, "m").exec(text);
  return m ? m[1].trim() : null;
}
