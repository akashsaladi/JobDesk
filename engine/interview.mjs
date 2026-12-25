// Interview kit: the story bank, practice interviews, the online-test log and the
// prep plan's calendar file. Files go where career-ops keeps them, in career-ops'
// own formats, so its scripts and modes read what Job Desk writes:
//   interview-prep/story-bank.md      STAR stories (templates/story-bank.template.md)
//   interview-prep/sessions/*.md      practice transcripts (interview-prep/sessions/README.md)
//   data/assessments.tsv              online tests (assessment-log.mjs)
//   interview-prep/{company}-{role}-plan.ics   the plan's calendar (plan-ics.mjs)
import path from "node:path";
import { pathToFileURL } from "node:url";

export const dataRoot = () => process.env.CAREER_OPS_ROOT;
export const codeRoot = () => process.env.CAREER_OPS_CODE_ROOT;
export const inData = (...p) => path.join(dataRoot(), ...p);
export const slug = (s) => String(s ?? "").normalize("NFKD").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 60) || "x";
/** Today as YYYY-MM-DD on this computer's clock (not UTC). */
export const today = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`; };
/** One of career-ops' own modules, loaded from the engine folder. */
export const core = (rel) => import(pathToFileURL(path.join(codeRoot(), rel)).href);
/** Where a mode file is: the engine folder when code and data live apart. */
export const modePath = (rel) => (path.resolve(codeRoot()) !== path.resolve(dataRoot()) ? path.join(codeRoot(), "modes", rel) : path.join("modes", rel));
/** A report path the tracker links to, or null when it isn't one. */
export const safeReport = (r) => (r && /^reports\/[\w.-]+\.md$/.test(r) ? r : null);

export async function handle(a, send, signal) {
  const act = String(a.action);
  if (/^kit-(stories|story-save|story-delete|story-draft|match)$/.test(act)) return (await import("./interview-stories.mjs")).handle(a, send, signal);
  if (/^kit-practice/.test(act)) return (await import("./interview-practice.mjs")).handle(a, send, signal);
  if (/^kit-test/.test(act)) return (await import("./interview-tests.mjs")).handle(a);
  if (/^kit-plan/.test(act)) return (await import("./interview-plan.mjs")).handle(a, send, signal);
  if (/^kit-pack/.test(act)) return (await import("./interview-pack.mjs")).handle(a, send, signal);
  if (/^kit-ready/.test(act)) return (await import("./interview-ready.mjs")).handle(a, send, signal);
  if (/^kit-question/.test(act)) return (await import("./interview-questions.mjs")).handle(a, send, signal);
  if (/^kit-mock/.test(act)) return (await import("./interview-mock.mjs")).handle(a, send, signal);
  if (/^kit-(debrief|progress)/.test(act)) return (await import("./interview-debrief.mjs")).handle(a, send, signal);
  throw new Error("unknown interview action");
}
