// Assisted apply: Job Desk opens the real application form in a browser window, drafts
// answers with AI, lets you check them, types them into the form and shows you the window.
// Signing in, cookie and consent choices, CAPTCHAs and Submit always stay with you.
// One apply per job is kept here, so it carries on while you use the rest of the app.
import { useSyncExternalStore } from "react";
import { call, run, latexNow } from "./engine";
import { hidePaths } from "./os";
import { cliId } from "./runs";
import { notify } from "./ui/notify";

export type ApplyField = { id: string; type: string; label: string; required?: boolean; options?: string[]; combobox?: boolean };
export type ApplyIssue = { level: "block" | "warn" | "info"; code: string; message: string; labels?: string[] };
export type FillStep = { fieldId: string; label: string; ok: boolean; thumb?: string };
export type Stage =
  | "opening"   // the form is being opened and read
  | "find"      // no form on that page yet: the person (or AI, if they ask) gets to it
  | "driving"   // AI is clicking through to the form, because the person asked
  | "drafting"  // AI is drafting answers
  | "review"    // the person checks the answers
  | "filling"   // typing them into the form
  | "handed"    // the form is filled and in front of the person
  | "done"      // they said they submitted it
  | "blocked"   // the site can't be filled here (sign-in wall, Workday, closed posting)
  | "error";
export type Apply = {
  key: string; person: string; n: string; company: string; role: string; url: string;
  stage: Stage; id?: string; title?: string;
  fields: ApplyField[]; answers: Record<string, string>; flagged: string[]; edited: string[];
  issues: ApplyIssue[]; steps: FillStep[]; shot?: string; cvAttached: boolean;
  log: string[]; error?: string; note?: string; windowOpen: boolean; busy?: string; page: number;
};

let all: Record<string, Apply> = {};
const cancels = new Map<string, () => void>(); // a running draft or AI search, per apply
const subs = new Set<() => void>();
const emit = () => { all = { ...all }; subs.forEach((f) => f()); };
const set = (key: string, p: Partial<Apply>) => { if (all[key]) { all[key] = { ...all[key], ...p }; emit(); } };
const get = (key: string) => all[key];
const useAll = () => useSyncExternalStore((f) => { subs.add(f); return () => subs.delete(f); }, () => all);
export const applyKey = (person: string, n: string) => `${person}#${n}`;
export const useApply = (person: string, n: string): Apply | undefined => useAll()[applyKey(person, n)];
/** An apply still open for this job (its form window may be waiting for the person). */
export const isActive = (a?: Apply) => !!a && !["done", "error", "blocked"].includes(a.stage);

// The page is showing, so finished steps need no side notification.
let watching = "";
export const watch = (key: string) => { watching = key; return () => { if (watching === key) watching = ""; }; };
const tell = (key: string, title: string, desc: string, go?: () => void) => {
  if (watching === key) return;
  notify({ type: "info", title, desc, dur: 12000, actions: go ? [{ label: "Open", primary: true, run: go }] : undefined });
};
let goTo: ((key: string) => void) | undefined;
/** How a notification takes the person back to an apply (set by the page). */
export const setOpener = (f: (key: string) => void) => { goTo = f; };

/* What Job Desk never fills itself */

// The same words career-ops treats as consent, plus attestations and mailing-list opt-ins.
const CONSENT = /\b(i (?:have )?read|i agree|i consent|i accept|i acknowledge|i certify|i confirm|i understand|consent|privacy (?:notice|policy|statement)|terms|gdpr|data protection|acknowledg|certif|attest|newsletter|marketing|emails? (?:me|about)|send me|subscribe)\b/i;
/** A tick box Job Desk leaves for the person: every single box, and any consent option. */
export const leftForYou = (f: ApplyField) => f.type === "checkbox" && (!f.options?.length || CONSENT.test(f.label));
export const isConsent = (f: ApplyField) => f.type === "checkbox" && CONSENT.test(f.label);
/** Answers Job Desk may type: no files, no tick boxes it leaves for you, no consent options. */
function fillable(a: Apply) {
  const out: Record<string, string> = {};
  for (const f of a.fields) {
    const v = (a.answers[f.id] ?? "").trim();
    if (!v || f.type === "file" || f.type === "password" || leftForYou(f)) continue;
    out[f.id] = f.type === "checkbox" ? v.split(/\s*[,;\n]\s*/).filter((o) => !CONSENT.test(o)).join(", ") : v;
  }
  return out;
}

/* Steps */

export async function startApply(o: { person: string; n: string; company: string; role: string; url: string }) {
  const key = applyKey(o.person, o.n);
  if (isActive(all[key])) return key;
  all[key] = { key, ...o, stage: "opening", fields: [], answers: {}, flagged: [], edited: [], issues: [], steps: [], cvAttached: false, log: [], windowOpen: false, page: 1 };
  emit();
  open(key);
  return key;
}

async function open(key: string) {
  const a = get(key);
  set(key, { stage: "opening", error: undefined, note: undefined, id: undefined, fields: [], answers: {}, flagged: [], edited: [], issues: [], steps: [], page: 1 });
  try {
    const r = await call<any>(a.person, "apply/session", { method: "POST", body: { url: a.url, cliId: cliId(), n: a.n, company: a.company } });
    if (!get(key) || get(key).stage !== "opening") { if (r?.id) closeQuietly(a.person, r.id); return; }
    if (r?.unsupported) return set(key, { stage: "blocked", error: plain(r.message) });
    set(key, { id: r.id, title: r.title, shot: r.shots?.at(-1), cvAttached: !!r.cvAttached, windowOpen: true });
    if (r.needsDrive) return set(key, { stage: "find" });
    formFound(key, r.fields ?? [], r.issues ?? []);
    draft(key);
  } catch (e) {
    const msg = String((e as Error).message || e);
    // A sign-in wall, a closed posting or a bot check: nothing to fill here.
    set(key, { stage: /sign in|log in|closed|expired|verify you're human|bot check|not allowed|careers listing/i.test(msg) ? "blocked" : "error", error: plain(msg) });
  }
}

function formFound(key: string, fields: ApplyField[], issues: ApplyIssue[]) {
  set(key, { fields, issues, answers: {}, flagged: [], edited: [], steps: [], stage: "review" });
}

/** Ask AI to draft an answer for every field (career-ops' apply/prefill). */
export async function draft(key: string) {
  const a = get(key);
  if (!a?.id) return;
  set(key, { stage: "drafting", log: [], error: undefined, busy: "Drafting your answers" });
  let answers: Record<string, string> | null = null;
  let flagged: string[] = [];
  let err = "";
  try {
    const h = await run(a.person, "apply/prefill", { sessionId: a.id, cliId: cliId(), company: a.company, application: a.n }, (e: any) => {
      if (e.t === "log") set(key, { log: [...(get(key)?.log ?? []), String(e.m)].slice(-200) });
      else if (e.t === "error") err = String(e.m || "The answers could not be drafted.");
      else if (e.t === "done") {
        answers = {}; flagged = [];
        for (const [id, v] of Object.entries((e.answers ?? {}) as Record<string, { value?: string; needs_confirmation?: boolean }>)) {
          answers[id] = v?.value ?? "";
          if (v?.needs_confirmation) flagged.push(id);
        }
      }
    });
    cancels.set(key, h.cancel);
    await h.done;
  } catch (e) {
    err = String((e as Error).message || e);
  }
  cancels.delete(key);
  if (!get(key) || get(key).stage !== "drafting") return;
  set(key, { stage: "review", busy: undefined, answers: answers ?? {}, flagged, edited: [], error: answers ? undefined : plain(err || "The answers could not be drafted.") });
  tell(key, answers ? `Answers drafted for ${a.company}` : `Could not draft answers for ${a.company}`, answers ? "Check them, then fill the form." : "You can still type them yourself.", () => goTo?.(key));
}

/** Stop drafting; the person types the answers instead. */
export function stopDraft(key: string) {
  cancels.get(key)?.();
  set(key, { stage: "review", busy: undefined, note: "Drafting was stopped. Type the answers yourself, or draft again." });
}

export function setAnswer(key: string, id: string, value: string) {
  const a = get(key);
  if (!a) return;
  set(key, { answers: { ...a.answers, [id]: value }, edited: a.edited.includes(id) ? a.edited : [...a.edited, id] });
}

/** Type the answers into the real form and bring its window to the front. Never submits. */
export async function fill(key: string) {
  const a = get(key);
  if (!a?.id) return;
  set(key, { stage: "filling", error: undefined, note: undefined, busy: "Filling the form" });
  const answers = fillable(a);
  try {
    const r = await call<any>(a.person, "apply/fill", { method: "POST", body: { sessionId: a.id, answers, fields: a.fields, edited: a.edited.filter((id) => id in answers), handoff: true, company: a.company, application: a.n } });
    if (r?.unsupported) return set(key, { stage: "blocked", busy: undefined, error: plain(r.message) });
    const issues = [...a.issues.filter((i) => !READBACK.has(i.code)), ...((r.issues ?? []) as ApplyIssue[])];
    set(key, { steps: r.steps ?? [], issues, cvAttached: !!r.cvAttached, busy: undefined,
      note: r.navigated ? "The form's page changed while it was being filled. Check it carefully before you submit." : undefined });
    // Not handed off: a required answer or the resume is missing. Show what, and let them decide.
    if (!r.handedOff) return set(key, { stage: "review", error: "Some required answers are still missing (listed below). Add them, or open the window and fill them there." });
    set(key, { stage: "handed", windowOpen: true });
    tell(key, `The ${a.company} form is filled`, "Check it in the browser window and press Submit yourself.", () => goTo?.(key));
  } catch (e) {
    const msg = String((e as Error).message || e);
    if (/not found|expired/i.test(msg)) return set(key, { stage: "error", busy: undefined, windowOpen: false, error: "The form window was closed. Open the form again to carry on." });
    set(key, { stage: "review", busy: undefined, error: plain(msg) });
  }
}
// Read-back notes from a previous fill, replaced by the next one.
const READBACK = new Set(["fill-mismatch", "required-empty", "fill-unverified", "validation", "screening-empty", "resume-missing"]);

/** Show the form window again. */
export async function front(key: string) {
  const a = get(key);
  if (!a?.id) return;
  const r = await latexNow<{ open: boolean }>(a.person, { action: "apply", step: "front", id: a.id }).catch(() => ({ open: false }));
  set(key, { windowOpen: r.open });
  if (!r.open) set(key, { note: "The form window was closed." });
}

/** Read the window's current page again: the person went to the form, or on to its next page. */
export async function rescan(key: string) {
  const a = get(key);
  if (!a?.id) return;
  set(key, { busy: "Reading the page", error: undefined, note: undefined });
  const r = await latexNow<any>(a.person, { action: "apply", step: "rescan", id: a.id }).catch((e) => ({ found: false, failed: String(e.message || e) }));
  set(key, { busy: undefined });
  if (r.gone) return set(key, { windowOpen: false, note: "The form window was closed." });
  if (r.unsupported) return set(key, { stage: "blocked", error: `This form is on ${r.unsupported.label}, which Job Desk can't fill. The window was closed. Apply on their site yourself.` });
  if (r.signIn) return set(key, { note: "This page asks you to sign in. Sign in yourself in the window (Job Desk never types passwords), then read the page again." });
  if (!r.found) return set(key, { note: r.failed ? plain(r.failed) : "Job Desk can't see an application form on that page yet. Go to the form in the window, then read the page again." });
  set(key, { page: a.stage === "handed" ? a.page + 1 : a.page });
  formFound(key, r.fields ?? [], r.issues ?? []);
}

/** Let AI click through to the form. Only when the person asks, and it stops at the form. */
export async function reach(key: string) {
  const a = get(key);
  if (!a?.id) return;
  set(key, { stage: "driving", log: [], error: undefined, busy: "AI is looking for the form" });
  let done: any = null, err = "";
  try {
    const h = await run(a.person, "apply/drive", { sessionId: a.id, cliId: cliId(), goal: "reach", application: a.n, company: a.company }, (e: any) => {
      if (e.t === "step") set(key, { log: [...(get(key)?.log ?? []), String(e.detail || e.action || "")].slice(-100) });
      else if (e.t === "done") done = e;
      else if (e.t === "unsupported") done = { unsupported: e };
      else if (e.t === "error") err = String(e.message || "AI could not reach the form.");
    });
    await h.done;
  } catch (e) {
    err = String((e as Error).message || e);
  }
  if (!get(key) || get(key).stage !== "driving") return;
  set(key, { busy: undefined });
  if (done?.unsupported) return set(key, { stage: "blocked", error: plain(done.unsupported.message) });
  if (done?.reached) { formFound(key, done.fields ?? [], done.issues ?? []); return draft(key); }
  set(key, { stage: "find", error: plain(err || "AI could not reach the form. Go to it yourself in the window, then read the page.") });
}

/** Is the window still open? (The person may have closed it after submitting.) */
export async function poll(key: string) {
  const a = get(key);
  if (!a?.id || a.busy) return;
  const r = await latexNow<{ open: boolean }>(a.person, { action: "apply", step: "state", id: a.id }).catch(() => null);
  if (r && get(key) && r.open !== get(key).windowOpen) set(key, { windowOpen: r.open });
}

/** End the apply and close its window. */
export async function finish(key: string, submitted: boolean) {
  const a = get(key);
  if (!a) return;
  cancels.get(key)?.();
  if (a.id) closeQuietly(a.person, a.id);
  if (submitted) set(key, { stage: "done", id: undefined, windowOpen: false });
  else { delete all[key]; emit(); }
}

/** Start again from the top (the window was closed, or something failed). */
export function retry(key: string) {
  const a = get(key);
  if (!a) return;
  if (a.id) closeQuietly(a.person, a.id);
  open(key);
}

const closeQuietly = (person: string, id: string) => { call(person, "apply/close", { method: "POST", body: { sessionId: id } }).catch(() => {}); };

/** Engine messages are written for developers: first sentence, no paths, no "career-ops". */
function plain(msg?: string) {
  if (!msg) return "Something went wrong.";
  return hidePaths(msg.split(/(?<=\.)\s/)[0]).replace(/career-ops/gi, "Job Desk").replace(/\(config\/profile\.yml\)/g, "").slice(0, 260);
}

/** Can assisted apply run on this computer with this engine? */
export const checkApply = (person: string) => latexNow<{ ready: boolean; why?: "engine" | "browser"; browser?: string }>(person, { action: "apply", step: "check" });
