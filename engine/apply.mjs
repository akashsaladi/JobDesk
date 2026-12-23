// Job Desk's side of assisted apply.
// career-ops' apply/* routes open the real form, draft answers, fill it and close it.
// This module adds what Job Desk needs around them: a check that this engine can be
// used for it, showing the form window again, whether that window is still open, and
// reading the form again after the person moved to it or to its next page (no AI).
// Nothing here clicks, types or submits anything on the employer's page.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";

const codeRoot = () => process.env.CAREER_OPS_CODE_ROOT || "";
const applyDir = () => path.join(codeRoot(), "web", "src", "lib", "apply");
// The engine's own session module (the same instance the routes use).
const engineSession = () => import(pathToFileURL(path.join(applyDir(), "session.ts")).href);
const sessions = () => globalThis.__coApplySessions ?? new Map();

const env = (k, d) => process.env[k] || d;
const home = (p) => path.join(os.homedir(), p);
// Where Playwright's "chrome" and "msedge" channels look on each system.
const BROWSERS = {
  win32: {
    chrome: [
      path.join(env("PROGRAMFILES", "C:\\Program Files"), "Google\\Chrome\\Application\\chrome.exe"),
      path.join(env("PROGRAMFILES(X86)", "C:\\Program Files (x86)"), "Google\\Chrome\\Application\\chrome.exe"),
      path.join(env("LOCALAPPDATA", ""), "Google\\Chrome\\Application\\chrome.exe"),
    ],
    edge: [
      path.join(env("PROGRAMFILES(X86)", "C:\\Program Files (x86)"), "Microsoft\\Edge\\Application\\msedge.exe"),
      path.join(env("PROGRAMFILES", "C:\\Program Files"), "Microsoft\\Edge\\Application\\msedge.exe"),
      path.join(env("LOCALAPPDATA", ""), "Microsoft\\Edge\\Application\\msedge.exe"),
    ],
  },
  darwin: {
    chrome: ["/Applications/Google Chrome.app/Contents/MacOS/Google Chrome", home("Applications/Google Chrome.app/Contents/MacOS/Google Chrome")],
    edge: ["/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge", home("Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge")],
  },
  linux: { chrome: ["/opt/google/chrome/chrome"], edge: ["/opt/microsoft/msedge/msedge"] },
};
const { chrome: CHROME, edge: EDGE } = BROWSERS[process.platform] ?? BROWSERS.linux;
const exists = (f) => { try { return fs.statSync(f).isFile(); } catch { return false; } };
const read = (f) => { try { return fs.readFileSync(f, "utf8"); } catch { return ""; } };

export async function act(a) {
  if (a.step === "check") return check();
  if (a.step === "state") return state(a.id);
  if (a.step === "front") return front(a.id);
  if (a.step === "rescan") return rescan(a.id);
  throw new Error("unknown apply step");
}

/** Can this engine run assisted apply here, and with which browser? */
function check() {
  const diagnose = read(path.join(applyDir(), "diagnose.ts"));
  // An engine from before docs/engine-patches/apply.patch clicks "Accept all" on
  // cookie banners by itself. That choice belongs to the person, so it is not used.
  if (!diagnose || diagnose.includes("consent-dismissed") || !diagnose.includes("noteConsentBanner")) return { ready: false, why: "engine" };
  const edgeKnown = read(path.join(codeRoot(), "apply-scope.mjs")).includes("EDGE_HEADED_LAUNCH");
  if (CHROME.some(exists)) return { ready: true, browser: "Google Chrome" };
  if (edgeKnown && EDGE.some(exists)) return { ready: true, browser: "Microsoft Edge" };
  return { ready: false, why: "browser" };
}

/** Is the form window still open? */
function state(id) {
  const s = sessions().get(id);
  if (!s) return { open: false, gone: true };
  let closed = true;
  try { closed = s.page.isClosed(); } catch { /* treat as closed */ }
  return { open: !closed };
}

/** Bring the form window on screen and to the front again. */
async function front(id) {
  if (!state(id).open) return { open: false };
  const { handoffSession } = await engineSession();
  await handoffSession(id);
  return { open: true };
}

/** Read the form on the window's current page again (the person went to it, or on to its next page). */
async function rescan(id) {
  const s = sessions().get(id);
  if (!s || !state(id).open) return { found: false, gone: true };
  for (const frame of s.page.frames()) {
    // A sign-in page: Job Desk never types there. The person signs in, then reads again.
    if (await frame.locator('input[type="password"]').count().catch(() => 0)) return { found: false, signIn: true };
  }
  const { finalizeDrivenSession } = await engineSession();
  const r = await finalizeDrivenSession(id); // no CLI: reads the page, never asks AI
  if (!r) return { found: false };
  if ("unsupported" in r) return { found: false, unsupported: r.unsupported };
  // Values typed on an earlier page say nothing about this one.
  s.written = undefined;
  return { found: true, title: r.title, fields: r.fields, issues: r.issues.filter((i) => i.code !== "ai-navigated") };
}
