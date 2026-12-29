// News about jobs: a note in Job Desk, and the computer's own notification when Job Desk
// isn't in front. A click on either goes to the same place.
import { invoke } from "@tauri-apps/api/core";
import { isPhone } from "../os";
import { notify } from "./notify";

/** What a click on the last notification opens. */
let told: (() => void) | null = null;
export const openTold = () => told?.();

export function announce({ title, desc }: { title: string; desc: string }, open: () => void, label = "See them") {
  told = open;
  notify({ type: "ok", title, desc, dur: 8000, actions: [{ label, primary: true, run: open }] });
  if (!isPhone && !document.hasFocus()) invoke("notice_show", { title, body: desc }).catch((e) => console.info("No notification:", e));
}
