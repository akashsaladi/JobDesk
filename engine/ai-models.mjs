// The models and effort levels each AI assistant offers, and the ones that are chosen.
// The choice is for this computer and not for one person, so it is kept in ai-models.json
// in the folder that holds people/. ai-launch.mjs adds it to every run.
import { spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const LEVELS = ["none", "low", "medium", "high", "xhigh", "max", "ultra"];
const CLAUDE_LEVELS = ["low", "medium", "high", "xhigh", "max"];
const DAY = 86_400_000;
// It goes on a command line, on Windows sometimes through a .cmd file.
const MODEL = /^[A-Za-z0-9][A-Za-z0-9._:/@[\]-]{0,119}$/;

function file() {
  const root = path.resolve(process.env.CAREER_OPS_ROOT), up = path.dirname(root);
  return path.join(path.basename(up) === "people" ? path.dirname(up) : root, "ai-models.json");
}
function readFile() {
  try { const d = JSON.parse(fs.readFileSync(file(), "utf8")); return d && typeof d === "object" && !Array.isArray(d) ? d : {}; } catch { return {}; }
}
function writeFile(change) {
  const data = { ...readFile() };
  change(data);
  fs.writeFileSync(`${file()}.${process.pid}.tmp`, JSON.stringify(data, null, 1) + "\n", "utf8");
  fs.renameSync(`${file()}.${process.pid}.tmp`, file());
}

/** What was chosen for an assistant. Null is its own setting. A value that isn't safe counts as null. */
export function chosen(cli) {
  const c = readFile().chosen?.[cli] ?? {};
  return { model: typeof c.model === "string" && MODEL.test(c.model) ? c.model : null, effort: LEVELS.includes(c.effort) ? c.effort : null };
}

/* ===== What to add to the command ===== */
const home = (...p) => path.join(os.homedir(), ...p);
const text = (f) => { try { return fs.readFileSync(f, "utf8"); } catch { return ""; } };
const AGY = /^(.+)-(none|low|medium|high|xhigh|max)$/;
/** Antigravity's own model, such as "Gemini Helium (High)". */
const agyOwn = () => { try { return String(JSON.parse(text(home(".gemini", "antigravity-cli", "settings.json"))).model ?? ""); } catch { return ""; } };

/** The command with the chosen model and effort in it. With nothing chosen it stays as it is. */
export function withChoice(cli, args, pick = chosen(cli)) {
  const { model, effort } = pick;
  if (!model && !effort) return args;
  if (cli === "claude") return [...(model ? ["--model", model] : []), ...(effort ? ["--effort", effort] : []), ...args];
  if (cli === "codex") {
    const at = args.indexOf("exec");
    if (at < 0) return args;
    // "-c" and not "--effort": older versions know it too.
    return [...args.slice(0, at + 1), ...(model ? ["-m", model] : []), ...(effort ? ["-c", `model_reasoning_effort=${effort}`] : []), ...args.slice(at + 1)];
  }
  if (cli === "antigravity") {
    if (!model) return ["--effort", effort, ...args];
    // Its model names end with the effort: gemini-x-high.
    const known = readFile().lists?.antigravity?.models?.find((m) => m.id === model);
    const level = effort ?? known?.effort;
    return ["--model", known?.efforts?.length && level ? `${model}-${level}` : model, ...args];
  }
  return args;
}

/* ===== The lists ===== */
const CLAUDE = [
  { id: "sonnet", name: "Sonnet", note: "Good for most work.", efforts: CLAUDE_LEVELS, effort: null },
  { id: "opus", name: "Opus", note: "Stronger. Uses more of your plan.", efforts: CLAUDE_LEVELS, effort: null },
  { id: "haiku", name: "Haiku", note: "Fastest, and uses the least. Weaker on long reports.", efforts: [], effort: null },
  { id: "fable", name: "Fable", note: "Not on every plan.", efforts: CLAUDE_LEVELS, effort: null },
];

/** Runs a program that only prints a list, and gives what it printed. */
function printed(bin, args, ms, signal) {
  return new Promise((resolve, reject) => {
    const child = spawn(bin, args, { windowsHide: true, stdio: ["ignore", "pipe", "ignore"] });
    let out = "";
    const stop = () => { try { child.kill(); } catch { /* gone */ } };
    const t = setTimeout(stop, ms);
    signal?.addEventListener("abort", stop, { once: true });
    child.stdout.on("data", (d) => { out += d; });
    child.on("error", (e) => { clearTimeout(t); reject(e); });
    child.on("close", () => { clearTimeout(t); resolve(out); });
  });
}
/** "gemini-x-high<TAB>Gemini X (High)" lines, as one model with its levels. */
export function readAgy(out, own = "") {
  const by = new Map();
  for (const line of String(out).split(/\r?\n/)) {
    const m = /^([a-z0-9][\w.-]+)\t+(.+?)\s*$/i.exec(line);
    if (!m) continue;
    const e = AGY.exec(m[1]), id = e?.[1] ?? m[1];
    const row = by.get(id) ?? { id, name: m[2].replace(/\s*\([^)]*\)$/, ""), efforts: [], effort: null };
    if (e) { row.efforts.push(e[2]); if (m[2] === own) row.effort = e[2]; }
    by.set(id, row);
  }
  for (const r of by.values()) {
    r.efforts.sort((a, b) => LEVELS.indexOf(a) - LEVELS.indexOf(b));
    if (r.efforts.length) r.effort ??= r.efforts.includes("medium") ? "medium" : r.efforts[0];
  }
  return [...by.values()];
}
export function readCodex(cache) {
  let models;
  try { models = JSON.parse(cache).models; } catch { return []; }
  return (Array.isArray(models) ? models : []).filter((m) => m?.visibility === "list" && MODEL.test(m.slug)).map((m) => ({
    id: m.slug, name: m.display_name || m.slug,
    efforts: (m.supported_reasoning_levels ?? []).map((l) => l?.effort ?? l).filter((l) => LEVELS.includes(l)), effort: LEVELS.includes(m.default_reasoning_level) ? m.default_reasoning_level : null,
  }));
}
const effortWords = (e) => (e ? `, ${e === "xhigh" ? "extra high" : e} effort` : "");

const HOW = {
  claude: {
    name: "Claude Code", canType: true, efforts: CLAUDE_LEVELS,
    models: async () => CLAUDE,
    auto() {
      const tier = /^spend_tier:\s*["']?(\w+)/m.exec(text(path.join(process.env.CAREER_OPS_ROOT, "config", "profile.yml")))?.[1]?.toLowerCase();
      return process.env.ANTHROPIC_MODEL?.trim() || `Claude ${{ economy: "Haiku", premium: "Opus" }[tier] ?? "Sonnet"}`;
    },
  },
  codex: {
    name: "Codex", canType: true, efforts: ["low", "medium", "high"],
    models: async () => readCodex(text(path.join(process.env.CODEX_HOME || home(".codex"), "models_cache.json"))),
    auto(models) {
      const own = text(path.join(process.env.CODEX_HOME || home(".codex"), "config.toml")).split(/^\s*\[/m)[0];
      const get = (k) => new RegExp(`^${k}\\s*=\\s*["']([^"']+)["']`, "m").exec(own)?.[1];
      const id = get("model");
      return id ? `${models.find((m) => m.id === id)?.name ?? id}${effortWords(get("model_reasoning_effort"))}, from Codex's own settings` : "the model Codex picks";
    },
    none: "Codex hasn't saved its list of models yet. Use it once, then look again.",
  },
  antigravity: {
    name: "Antigravity", canType: false, efforts: ["low", "medium", "high", "xhigh", "max"],
    async models(signal) {
      const { resolveCli } = await import("./ai-clis.mjs");
      const bin = resolveCli("antigravity")?.binPath;
      if (!bin) return [];
      return readAgy(await printed(bin, ["models"], 25_000, signal), agyOwn());
    },
    slow: true,
    auto: () => (agyOwn() ? `${agyOwn()}, from Antigravity's own settings` : "the model Antigravity picks"),
    none: "Antigravity didn't give its list of models. It may need you to sign in.",
  },
};

export async function list({ cli, refresh }, signal) {
  const how = HOW[cli];
  if (!how) return { cli, name: cli, models: [], efforts: [], chosen: { model: null, effort: null }, auto: "the model set in the assistant itself", canType: false, problem: "Job Desk can't choose the model of this assistant. Choose it in the assistant itself." };
  const kept = readFile().lists?.[cli];
  let models = how.slow && !refresh && kept?.models?.length && Date.now() - kept.at < DAY ? kept.models : null;
  let problem;
  if (!models) {
    try { models = await how.models(signal); } catch { models = []; }
    if (models.length && how.slow) writeFile((d) => { d.lists = { ...d.lists, [cli]: { at: Date.now(), models } }; });
    if (!models.length) { models = kept?.models ?? []; problem = how.none; }
  }
  return { cli, name: how.name, models, efforts: how.efforts, chosen: chosen(cli), auto: how.auto(models), canType: how.canType, ...(problem ? { problem } : {}) };
}

export async function choose({ cli, model, effort }) {
  if (!HOW[cli]) throw new Error("Job Desk can't choose the model of this assistant.");
  if (model != null && (typeof model !== "string" || !MODEL.test(model))) throw new Error("That is not a model name. Use letters, numbers, dots and dashes.");
  if (effort != null && !LEVELS.includes(effort)) throw new Error("That is not an effort level.");
  writeFile((d) => { d.chosen = { ...d.chosen, [cli]: { model: model ?? null, effort: effort ?? null } }; });
  return { chosen: chosen(cli) };
}
