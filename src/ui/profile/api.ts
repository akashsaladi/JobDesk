// Calls to engine/profile.mjs, and saving cv.md through career-ops' cv route (with a backup).
import { call, latex, type RunEvent } from "../../engine";

export type Prefs = {
  roles: string[]; titleWords: string[]; places: string[];
  workplace: string[]; jobTypes: string[];
  currency: string; payMin: number | null; payMax: number | null; payMonth: boolean; payText: string;
  minimum: number | null; minimumText: string; skipLowPay: boolean;
  flexibility: string; noticeDays: number | null;
  markets: string[]; india: boolean; indiaAvailable: boolean;
};
export type EntryInput = {
  kind: "project" | "role"; section?: string; place?: "first" | "last";
  name?: string; tagline?: string; dates?: string; link?: string;
  org?: string; location?: string; title?: string; start?: string; end?: string; current?: boolean;
  points: string; tech?: string;
};
export type EntryPreview = { kind: string; section: string; title: string; markdown: string; duplicate: boolean; before: string; after: string; exists: boolean; hash: string; sections: string[] };
export type PickedFile = { name: string; kind: "pdf" | "docx" | "latex" | "markdown" | "text"; text?: string; base64?: string;
  /** The words of a LaTeX file, without its commands. */
  words?: string };
export type Converted = { markdown: string; seed: { title?: string; roles?: string[]; location?: string } | null; notices: string[] };

const step = async <T,>(person: string, args: Record<string, unknown>, onEvent?: (e: RunEvent) => void) => latex<T>(person, { action: "profile", ...args }, onEvent);
export const readPrefs = async (person: string) => (await step<Prefs>(person, { op: "prefs" })).done;
export const savePrefs = async (person: string, prefs: Partial<Prefs>) => (await step<{ written: string[]; prefs: Prefs }>(person, { op: "save-prefs", prefs })).done;
export const previewEntry = async (person: string, entry: EntryInput) => (await step<EntryPreview>(person, { op: "entry", entry })).done;
export const readResumeFile = async (person: string, path: string) => (await step<PickedFile>(person, { op: "file", path })).done;
export const convertResume = (person: string, text: string, cli: string, onEvent: (e: RunEvent) => void) => step<Converted>(person, { op: "convert", text, cli }, onEvent);

/** Which cv.md the person was shown: `hash` is the engine's fingerprint of its text, "" when there was none. */
export type CvBase = { exists: boolean; hash: string };
export const readCv = async (person: string) => {
  const r = await call<{ content?: string; exists?: boolean; hash?: string }>(person, "cv");
  return { content: r.content ?? "", base: { exists: r.exists !== false, hash: r.hash ?? "" } as CvBase };
};
/** Save cv.md only if it still is the one the person was shown; the old one is backed up. Gives the new fingerprint. */
export const saveCv = async (person: string, content: string, base: CvBase): Promise<CvBase> => {
  try {
    const r = await call<{ hash?: string }>(person, "cv", { method: "POST", body: { content, backup: true, expected: { hash: base.hash, exists: base.exists } } });
    return { exists: true, hash: r.hash ?? "" };
  } catch (e) {
    if (/changed somewhere else/.test(String((e as Error)?.message ?? e))) throw new Error("Your resume was changed somewhere else since you opened it, so nothing was saved. Copy what you wrote, open My profile again and add it there.");
    throw e;
  }
};

export const sectionsOf = (md: string) => [...md.matchAll(/^##\s+(.+?)\s*$/gm)].map((m) => m[1].replace(/\*\*/g, "").trim());
