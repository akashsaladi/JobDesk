// Why an AI run failed, and the buttons that help. The words come from engine/ai-errors.mjs.
import { explainRoute, read, type AiProblem } from "../../engine/ai-errors.mjs";
import type { NoteAction } from "./notify";

let openSettings = () => {};
/** App.tsx says how Settings is opened: a note is not on a page. */
export const setOpenSettings = (f: () => void) => { openSettings = f; };

export const aiProblem = (message: unknown): AiProblem | null => read(message instanceof Error ? message.message : message);

const LOGIN: Record<string, "login-claude" | "login-antigravity" | "login-codex"> = { "Claude Code": "login-claude", Antigravity: "login-antigravity", Codex: "login-codex" };
/** Buttons that fix it. Trying again is up to whoever shows the note. */
export function aiActions(message: unknown): NoteAction[] {
  const p = aiProblem(message);
  if (!p) return [];
  const login = LOGIN[p.name];
  // Loaded when it is pressed: Installs.tsx itself shows notes.
  if (p.kind === "signin" && login) return [{ label: "Sign in", primary: true, run: () => { import("./Installs").then((m) => m.openSetup(login)); } }];
  if (p.kind === "model" || p.kind === "update" || p.model) return [{ label: "Change the model", primary: true, run: () => openSettings() }];
  if (p.kind === "limit" || p.kind === "missing" || p.kind === "barred") return [{ label: "Use another assistant", run: () => openSettings() }];
  return [];
}

const NAMES: Record<string, string> = { claude: "Claude Code", antigravity: "Antigravity", codex: "Codex", gemini: "Gemini CLI", kimi: "Kimi", opencode: "OpenCode", copilot: "GitHub Copilot CLI", qwen: "Qwen", grok: "Grok" };
/** The reason for a run that failed, from all the errors it sent. */
export const whyRunFailed = (errors: string[], cli: string, log: string) => explainRoute(errors, { name: NAMES[cli], said: log.slice(-2000) })?.message ?? errors.at(-1);
