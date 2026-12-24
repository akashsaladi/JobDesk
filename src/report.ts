// "Report a bug": opens the form on GitHub with the version and the system filled in.
// Nothing is sent from here. The person reads the form in the browser and sends it.
import { getVersion } from "@tauri-apps/api/app";
import { openUrl } from "@tauri-apps/plugin-opener";
import { os } from "./os";

const FORM = "https://github.com/akashsaladi/JobDesk/issues/new?template=bug.yml";
type Hints = { getHighEntropyValues?: (what: string[]) => Promise<{ platformVersion?: string }> };

async function system() {
  if (os === "android") return `Android ${/Android (\d+)/.exec(navigator.userAgent)?.[1] ?? ""}`.trim();
  if (os !== "win") return os === "mac" ? "macOS" : "Linux";
  // The browser calls Windows 10 and 11 the same. Only this number tells them apart: 13 and up is 11.
  const hints = (navigator as Navigator & { userAgentData?: Hints }).userAgentData;
  const n = parseInt((await hints?.getHighEntropyValues?.(["platformVersion"]).catch(() => null))?.platformVersion ?? "", 10);
  return n >= 13 ? "Windows 11" : n > 0 ? "Windows 10" : "Windows";
}

export async function reportBug() {
  const [version, on] = await Promise.all([getVersion().catch(() => ""), system()]);
  await openUrl(`${FORM}&${new URLSearchParams({ version, system: on })}`);
}
