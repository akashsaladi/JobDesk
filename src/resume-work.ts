// What the screens ask the engine to do with resumes: read them, lay one out in a template,
// make the main one, and choose the default template.
import { useEffect, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { latex, latexNow, type TexResult } from "./engine";
import { cliId, task } from "./runs";
import { isPhone } from "./os";
import { openPdf } from "./ui/PdfReader";
import type { NoteAction } from "./ui/notify";
import type { Resumes, Templates } from "./resumes";

/** A phone can be newer than Job Desk on its computer, which then doesn't know these requests. */
const ask = <T,>(person: string, args: Record<string, unknown>) => latexNow<T>(person, args).catch((e) => {
  if (isPhone && /unknown latex action/.test(String(e?.message ?? e))) throw new Error("Update Job Desk on your computer to see your resumes here.");
  throw e;
});

export const readResumes = (person: string) => ask<Resumes>(person, { action: "resumes" });

/** Put resumes in the archive, or take them back out. */
export const archiveResumes = (person: string, resumes: string[], archived: boolean) => ask<{ ok: true }>(person, { action: "resume-archive", resumes, archived });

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

/** Lay out the words kept for a job in a template. No AI. */
export const layOut = (o: Made & { report: string; company: string }) => task<TexResult>({
  title: `Resume for ${o.company}`, typical: 15, failTitle: `Could not lay out the resume for ${o.company}`,
  work: async (step, onCancel) => {
    const h = await latex<TexResult>(o.person, { action: "tailored", report: o.report, name: o.name, template: o.template }, (e) => { if (e.type === "status") step(e.label); });
    onCancel(h.cancel);
    return checked(await h.done);
  },
  done: (r) => ready(o, r),
});

/** The main resume, from the profile. The AI is only asked when the profile changed. */
export const makeMain = (o: Made) => task<TexResult>({
  title: "Making your main resume", typical: 120, failTitle: "Could not make your main resume",
  work: async (step, onCancel) => {
    const h = await latex<TexResult>(o.person, { action: "write", source: { kind: "cv", cli: cliId() }, name: o.name, template: o.template }, (e) => { if (e.type === "status") step(e.label); });
    onCancel(h.cancel);
    return checked(await h.done);
  },
  done: (r) => ready(o, r),
});
