// What the screens ask the engine to do with resumes: read them, lay one out in a template,
// make the main one, and choose the default template.
import { useEffect, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { latex, latexNow, type TexResult } from "./engine";
import { cliId, task } from "./runs";
import { isPhone } from "./os";
import { openPdf } from "./ui/PdfReader";
import { info, type NoteAction } from "./ui/notify";
import type { Resumes, Templates } from "./resumes";

/** A phone can be newer than Job Desk on its computer, which then doesn't know these requests. */
const ask = <T,>(person: string, args: Record<string, unknown>) => latexNow<T>(person, args).catch((e) => {
  if (isPhone && /unknown latex action/.test(String(e?.message ?? e))) throw new Error("Update Job Desk on your computer to see your resumes here.");
  throw e;
});

export const readResumes = (person: string) => ask<Resumes>(person, { action: "resumes" });

/** Put resumes in the archive, or take them back out. */
export const archiveResumes = (person: string, resumes: string[], archived: boolean) => ask<{ ok: true }>(person, { action: "resume-archive", resumes, archived });

/** Write a word on the cards of resumes. An empty one brings the shelf's own word back. */
export const labelResumes = (person: string, resumes: string[], label: string) => ask<{ ok: true }>(person, { action: "resume-label", resumes, label });

/* Resumes someone writes themselves. */
export type StartFrom = "one-page" | "classic" | "blank" | "copy" | "code" | "file";
export const createResume = (person: string, a: { name: string; start: string; from?: string; content?: string }) => ask<{ name: string }>(person, { action: "resume-new", ...a });
/** The main resume becomes a LaTeX file someone has already. Compiles it, and says how that went. */
export const mainFromFile = (person: string, content: string) => ask<TexResult & { name: string; /** My profile was empty, and has its words now. */ filled?: boolean }>(person, { action: "resume-main-file", content });
/** A resume on the shelf becomes the main one. `old`: the name the one before has now, when it got a card of its own. */
export const makeItMain = (person: string, name: string) => ask<{ name: string; old: string | null }>(person, { action: "resume-make-main", name });
/** What a LaTeX resume says. */
export const resumeWords = (person: string, name: string) => ask<{ name: string; text: string; words: string }>(person, { action: "resume-words", name });
export const renameResume = (person: string, from: string, to: string) => ask<{ name: string }>(person, { action: "resume-rename", from, to });
/** Keeps a picture with a resume. Returns the name \\includegraphics finds it by. */
export async function addPicture(person: string, name: string, file: File) {
  if (file.size > 10 << 20) throw new Error("The picture has to be smaller than 10 MB.");
  const bytes = new Uint8Array(await file.arrayBuffer());
  let text = "";
  for (let i = 0; i < bytes.length; i += 32768) text += String.fromCharCode(...bytes.subarray(i, i + 32768));
  return (await ask<{ file: string }>(person, { action: "resume-picture", name, file: file.name, data: btoa(text) })).file;
}

const known = new Map<string, Templates>();
const keep = (person: string) => (t: Templates) => { known.set(person, t); return t; };
export const readTemplates = (person: string) => ask<Templates>(person, { action: "resume-templates" }).then(keep(person));
export const saveDefault = (person: string, template: string) => ask<Templates>(person, { action: "resume-default", template }).then(keep(person));
/** The templates, for their names. Read once per person; the dialog reads them fresh. */
export function useTemplates(person: string) {
  const [t, setT] = useState(() => known.get(person));
  useEffect(() => {
    let on = true;
    if (!known.has(person)) readTemplates(person).then((x) => on && setT(x), () => {});
    return () => { on = false; };
  }, [person]);
  return t;
}

/** Opens the window that installs LaTeX, the one Setup uses. */
export const installLatex = () => invoke("open_setup_terminal", { kind: "install-latex" });

const checked = (r: TexResult) => { if (!r.ok) throw new Error(r.errors?.[0]?.msg ?? "The PDF could not be made."); return r; };
type Made = { person: string; name: string; template?: string; onDone?: (r: TexResult) => void; edit?: () => void };
const ready = (o: Made, r: TexResult) => {
  o.onDone?.(r);
  const actions: NoteAction[] = [{ label: "Open", primary: true, run: () => r.pdf && openPdf(r.pdf, undefined, o.person) }];
  if (o.edit && r.type !== "Web page" && !isPhone) actions.push({ label: "Edit", run: o.edit });
  const said = [...(r.notes ?? []), ...(r.factWarning ? [r.factWarning] : [])];
  // The engine gives it another name when this one belongs to a resume in the archive.
  return { title: `${r.name || o.name}.pdf is ready`, desc: said.join(" ") || `Made in ${(r.ms / 1000).toFixed(1)} s.`, actions };
};

// The resumes being made right now, by person and by job (or the main one's name).
const making = new Set<string>();
/** Nothing is made twice at once, whichever screen it was started from: a second press only says so. */
export async function once<T>(person: string, what: string, work: () => Promise<T | null>): Promise<T | null> {
  const key = `${person}\n${what}`;
  if (making.has(key)) { info("This resume is being made already", "A note tells you when it's ready."); return null; }
  making.add(key);
  try { return await work(); } finally { making.delete(key); }
}

/** Lay out the words kept for a job in a template. No AI. The name is asked for when it starts:
 *  the resume the job had may have been sent since. */
export const layOut = (o: Omit<Made, "name"> & { report: string; company: string; name: () => Promise<string> }): Promise<TexResult | null> => once(o.person, o.report, () => {
  let name = "";
  return task<TexResult>({
    title: `Resume for ${o.company}`, typical: 15, failTitle: `Could not lay out the resume for ${o.company}`, again: () => layOut(o),
    work: async (step, onCancel) => {
      name = await o.name();
      const h = await latex<TexResult>(o.person, { action: "tailored", report: o.report, name, template: o.template }, (e) => { if (e.type === "status") step(e.label); });
      onCancel(h.cancel);
      return checked(await h.done);
    },
    done: (r) => ready({ ...o, name }, r),
  });
});

/** The main resume, from the profile. The AI is only asked when the profile changed. */
export const makeMain = (o: Made): Promise<TexResult | null> => once(o.person, o.name, () => task<TexResult>({
  again: () => makeMain(o),
  title: "Making your main resume", typical: 120, failTitle: "Could not make your main resume",
  work: async (step, onCancel) => {
    const h = await latex<TexResult>(o.person, { action: "write", source: { kind: "cv", cli: cliId() }, name: o.name, template: o.template }, (e) => { if (e.type === "status") step(e.label); });
    onCancel(h.cancel);
    return checked(await h.done);
  },
  done: (r) => ready(o, r),
}));
