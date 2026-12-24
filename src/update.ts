// New versions of Job Desk. It asks GitHub for the newest one when the app opens and once
// a day while it stays open, downloads it in the background, and asks before installing it.
// Then Job Desk closes for a moment and opens again, with no installer window. Android only
// lets people install an app themselves, so a phone gets the download instead.
import { useSyncExternalStore } from "react";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { getVersion } from "@tauri-apps/api/app";
import { openUrl } from "@tauri-apps/plugin-opener";
import { isPhone } from "./os";
import { working } from "./runs";
import { store } from "./state";
import { fail, notify, ok } from "./ui/notify";

export const REPO = "https://github.com/akashsaladi/JobDesk";
const DAY = 24 * 60 * 60_000;

export type Update = {
  have: string;
  /** The newer version, once one was found. */
  version: string; notes: string;
  open: boolean;
  /** ready: downloaded, and waiting for you to say when. */
  step: "none" | "found" | "getting" | "waiting" | "ready" | "installing" | "failed";
  pct: number; waitingFor: string; error: string;
};
let now: Update = { have: "", version: "", notes: "", open: false, step: "none", pct: 0, waitingFor: "", error: "" };
const subs = new Set<() => void>();
const set = (p: Partial<Update>) => { now = { ...now, ...p }; subs.forEach((f) => f()); };
export const useUpdate = () => useSyncExternalStore((f) => { subs.add(f); return () => subs.delete(f); }, () => now);

const downloads = () => openUrl(`${REPO}/releases/latest`);
const newer = (a: string, b: string) => {
  const [x, y] = [a, b].map((v) => v.split(".").map((n) => parseInt(n, 10) || 0));
  for (let i = 0; i < 3; i++) if ((x[i] ?? 0) !== (y[i] ?? 0)) return (x[i] ?? 0) > (y[i] ?? 0);
  return false;
};

/** Things to save before the app closes for an update, such as text typed in the editor. */
const savers = new Set<() => Promise<unknown>>();
export const beforeUpdate = (save: () => Promise<unknown>) => { savers.add(save); return () => { savers.delete(save); }; };

/* ===== Looking ===== */
export const updatesOn = () => store.get("updates", true) as boolean;
export function turnUpdates(on: boolean) { store.set("updates", on); if (on) look(); }

let looked = 0;
/** Look for a newer version. `asked`: someone pressed the button, so always say something. */
export async function look(asked = false) {
  // One is already on its way in.
  if (["getting", "waiting", "ready", "installing"].includes(now.step)) return asked ? set({ open: true }) : undefined;
  looked = Date.now();
  try {
    const have = await getVersion();
    const r = await invoke<{ version: string; notes: string } | null>("update_check");
    if (!r?.version || !newer(r.version, have)) {
      set({ have, version: "", step: "none", open: false });
      if (asked) ok("You have the newest version", `Job Desk ${have}`);
      return;
    }
    set({ have, version: r.version, notes: r.notes ?? "", step: "found", error: "" });
    if (asked) set({ open: true });
    else if (isPhone) tell();
    else await fetchQuietly();
  } catch (e) {
    // Without internet there is nothing to say, unless someone asked.
    if (asked) notify({ type: "error", title: "Could not check for updates", desc: "GitHub didn't answer. Check your internet connection, or look at the download page.", actions: [{ label: "Try again", primary: true, run: () => look(true) }, { label: "Download page", run: downloads }] });
    else console.info("No update check:", e);
  }
}

async function get() {
  const off = await listen<{ done: number; total: number | null }>("update", ({ payload: p }) => { if (p.total) set({ pct: Math.min(100, (100 * p.done) / p.total) }); });
  try { await invoke("update_get"); } finally { off(); }
}

/** Downloaded while you work. If that fails, the note offers to do it again. */
async function fetchQuietly() {
  set({ step: "getting", pct: 0, error: "" });
  try { await get(); set({ step: "ready" }); } catch (e) { console.info("The update was not downloaded:", e); set({ step: "found" }); }
  if (!now.open) tell();
}

/** The note about a new version. The same one comes back once a day at most. */
function tell() {
  const last = store.get("updateTold", null) as { version: string; at: number } | null;
  if (last?.version === now.version && Date.now() - last.at < DAY) return;
  store.set("updateTold", { version: now.version, at: Date.now() });
  notify({
    type: "info", dur: 20000, title: `Job Desk ${now.version} is ${now.step === "ready" ? "ready to install" : "out"}`,
    desc: now.step === "ready" ? "Job Desk closes for a moment and opens again by itself." : `You have ${now.have}.`,
    actions: [{ label: isPhone ? "Download" : now.step === "ready" ? "Restart to update" : "Update now", primary: true, run: () => { updateNow(); } }, { label: "What's new", run: () => set({ open: true }) }],
  });
}

/** Called once, when the app opens. */
export function startUpdates() {
  afterUpdate();
  const first = setTimeout(() => { if (updatesOn()) look(); }, 4000);
  const daily = setInterval(() => { if (updatesOn() && Date.now() - looked > DAY) look(); }, 30 * 60_000);
  return () => { clearTimeout(first); clearInterval(daily); };
}

/** Say how the last update went, now that the app is open again. */
async function afterUpdate() {
  const was = store.get("updating", null) as { to: string; installing?: boolean } | null;
  if (!was) return;
  store.set("updating", null);
  const have = await getVersion();
  if (have === was.to) ok(`Job Desk was updated to ${have}`);
  else if (was.installing) fail("The update didn't finish", `You still have ${have}, and it works as before. You can try again in Settings.`, [{ label: "Download page", run: downloads }]);
}

/* ===== Installing ===== */
export const showUpdate = () => set({ open: true });

/** Out of the way. A download goes on, and says so when it is done. */
export function hideUpdate() {
  if (now.step !== "installing") set({ open: false });
}

export async function updateNow() {
  if (isPhone) { set({ open: false }); return openUrl(`${REPO}/releases/download/v${now.version}/JobDesk_${now.version}_android.apk`); }
  if (now.step === "ready") { set({ open: true }); return install(); }
  if (!["found", "failed"].includes(now.step)) return set({ open: true });
  set({ step: "getting", pct: 0, open: true, error: "" });
  store.set("updating", { to: now.version });
  try { await get(); } catch (e) { return failed(e); }
  await install();
}

/** Work that would be cut off if the app closed now. */
const busyWith = async () => working() ?? ((await invoke<boolean>("update_busy").catch(() => false)) ? "something your phone asked for" : null);

async function install() {
  for (let what = await busyWith(); what && now.open; what = await busyWith()) {
    set({ step: "waiting", waitingFor: what });
    await new Promise((r) => setTimeout(r, 1000));
  }
  // The window was closed to go on working: closing the app now would be a surprise.
  if (!now.open) {
    set({ step: "ready" });
    notify({ type: "info", dur: 20000, title: `Job Desk ${now.version} is ready to install`, desc: "Job Desk closes for a moment and opens again by itself.", actions: [{ label: "Restart to update", primary: true, run: () => { updateNow(); } }] });
    return;
  }
  set({ step: "installing" });
  try {
    const saved = Promise.all([...savers].map((save) => save()));
    await Promise.race([saved, new Promise((_, no) => setTimeout(() => no(new Error("Your text in the LaTeX editor could not be saved. Compile it, then try again.")), 90_000))]);
    store.set("updating", { to: now.version, installing: true });
    await invoke("update_install");
  } catch (e) { failed(e); }
}

function failed(e: unknown) {
  store.set("updating", null);
  const error = e instanceof Error ? e.message : String(e);
  set({ step: "failed", error });
  if (!now.open) fail("Could not update Job Desk", error, [{ label: "Try again", primary: true, run: () => { updateNow(); } }, { label: "Download page", run: downloads }]);
}
export const openDownloads = downloads;
