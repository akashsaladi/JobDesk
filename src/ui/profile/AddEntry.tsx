// Add a project, internship or job to the resume with a short form. The engine writes it
// the way cv.md already writes entries and shows where it goes; nothing is saved until
// the person has seen the change.
import { useEffect, useState } from "react";
import { Dialog } from "../bits";
import { Field, FormNote, rules, useForm } from "../form";
import { notify, plainError } from "../notify";
import { Diff } from "./Diff";
import { previewEntry, saveCv, sectionsOf, type CvBase, type EntryPreview } from "./api";

type Kind = "project" | "internship" | "job";
const EMPTY = { name: "", tagline: "", dates: "", link: "", org: "", location: "", title: "", start: "", end: "", points: "", tech: "" };

export function AddEntryDialog({ open, onClose, person, cv, onSaved }: {
  open: boolean; onClose: () => void; person: string; cv: string; onSaved: (text: string, base: CvBase) => void;
}) {
  const [kind, setKind] = useState<Kind>("project");
  const [f, setF] = useState(EMPTY);
  const [current, setCurrent] = useState(false);
  const [section, setSection] = useState("");
  const [place, setPlace] = useState<"first" | "last">("first");
  const [preview, setPreview] = useState<EntryPreview | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const sections = sectionsOf(cv);
  const project = kind === "project";

  // The section it goes under: one the resume already has, when there is one. An internship
  // goes under Internships, never by itself under work experience; the person can choose another.
  useEffect(() => {
    const has = (re: RegExp, not?: RegExp) => sections.find((s) => re.test(s) && !not?.test(s));
    setSection(project ? has(/^projects?$/i) ?? "Projects"
      : kind === "internship" ? has(/\binternships?\b/i) ?? "Internships"
      : has(/experience/i, /\bintern/i) ?? has(/\bwork experience\b/i) ?? "Work Experience");
  }, [kind, open]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (!open) { setF(EMPTY); setPreview(null); setErr(""); setCurrent(false); } }, [open]);

  const set = (k: keyof typeof EMPTY) => (e: { target: { value: string } }) => setF((x) => ({ ...x, [k]: e.target.value }));
  const form = useForm({ ...f, kind }, project ? {
    name: [rules.required("the project's name"), rules.max(120)],
    points: [rules.required("what you did"), rules.min(15, "Write a sentence or two about what you built and what came of it."), rules.max(2000)],
    link: [rules.max(300)],
  } : {
    org: [rules.required("where you worked"), rules.max(120)],
    title: [rules.required("your role"), rules.max(120)],
    start: [rules.required("when you started")],
    points: [rules.required("what you did"), rules.min(15, "Write a sentence or two about what you did there."), rules.max(2000)],
  });

  const look = async () => {
    setBusy(true); setErr("");
    try {
      setPreview(await previewEntry(person, {
        kind: project ? "project" : "role", section, place, ...f, current, end: current ? "" : f.end,
      }));
    } catch (e) { setErr(plainError(e) ?? "Could not prepare the entry."); }
    finally { setBusy(false); }
  };
  const save = async () => {
    if (!preview) return;
    setBusy(true); setErr("");
    try {
      const base = await saveCv(person, preview.after, { exists: preview.exists, hash: preview.hash });
      onSaved(preview.after, base);
      notify({ type: "ok", title: `Added ${preview.title} to your resume`, desc: "A backup of the old one was kept.", dur: 6000 });
      onClose();
    } catch (e) { setErr(plainError(e) ?? "Could not save."); }
    finally { setBusy(false); }
  };

  return (
    <Dialog open={open} onClose={onClose} wide label="Add to your resume">
      {!preview ? <>
        <h3>Add to your resume</h3>
        <p>Write it in your own words. It goes into your resume exactly as you write it, in the same style as the rest, and you see the change before it's saved.</p>
        <div className="seg" role="tablist" style={{ marginBottom: 12 }}>
          {([["project", "Project"], ["internship", "Internship"], ["job", "Job"]] as [Kind, string][]).map(([k, l]) =>
            <button key={k} role="tab" aria-selected={kind === k} className={kind === k ? "on" : ""} onClick={() => setKind(k)}>{l}</button>)}
        </div>
        <form className="stack" style={{ gap: 10 }} noValidate onSubmit={(e) => { e.preventDefault(); form.submit(look)(); }}>
          {project ? <>
            <div className="row" style={{ gap: 10, alignItems: "flex-start" }}>
              <Field label="Project name" required error={form.error("name")}><input className="input" placeholder="For example: Unibuddy" value={f.name} onChange={set("name")} {...form.bind("name")} /></Field>
              <Field label="In a few words" hint="Optional, for example: Attendance dashboard"><input className="input" value={f.tagline} onChange={set("tagline")} /></Field>
            </div>
            <div className="row" style={{ gap: 10, alignItems: "flex-start" }}>
              <Field label="Tools you used" hint="For example: React, FastAPI, PyTorch"><input className="input" value={f.tech} onChange={set("tech")} /></Field>
              <Field label="When" hint="Optional, for example: 2026" style={{ maxWidth: 160 }}><input className="input" value={f.dates} onChange={set("dates")} /></Field>
            </div>
          </> : <>
            <div className="row" style={{ gap: 10, alignItems: "flex-start" }}>
              <Field label={kind === "internship" ? "Company or lab" : "Company"} required error={form.error("org")}><input className="input" value={f.org} onChange={set("org")} {...form.bind("org")} /></Field>
              <Field label="Place" hint="For example: Bengaluru, India or Remote"><input className="input" value={f.location} onChange={set("location")} /></Field>
            </div>
            <Field label="Your role" required error={form.error("title")} hint={kind === "internship" ? "For example: Machine Learning Intern" : "For example: Software Engineer"}>
              <input className="input" value={f.title} onChange={set("title")} {...form.bind("title")} /></Field>
            <div className="row" style={{ gap: 10, alignItems: "flex-end" }}>
              <Field label="Started" required error={form.error("start")}><input className="input" type="month" value={f.start} onChange={set("start")} {...form.bind("start")} /></Field>
              <Field label="Ended"><input className="input" type="month" value={current ? "" : f.end} disabled={current} onChange={set("end")} /></Field>
              <label className="row small" style={{ gap: 6, paddingBottom: 10, whiteSpace: "nowrap" }}><input type="checkbox" checked={current} onChange={(e) => setCurrent(e.target.checked)} />I still work here</label>
            </div>
            <Field label="Tools you used" hint="Optional, for example: Python, SQL"><input className="input" value={f.tech} onChange={set("tech")} /></Field>
          </>}
          <Field label="What you did" required error={form.error("points")} hint="One point per line. Say what you built or did and what came of it; numbers help.">
            <textarea className="input" rows={4} value={f.points} onChange={set("points")} {...form.bind("points")} /></Field>
          {project && <Field label="Link" hint="Optional: GitHub, a demo or a write-up"><input className="input" placeholder="github.com/you/project" value={f.link} onChange={set("link")} {...form.bind("link")} /></Field>}
          <div className="row" style={{ gap: 10, flexWrap: "wrap" }}>
            <label className="row small" style={{ gap: 6 }}>Goes under
              <select className="input" style={{ width: 200 }} value={section} onChange={(e) => setSection(e.target.value)}>
                {[...new Set([section, ...sections])].filter(Boolean).map((s) => <option key={s} value={s}>{s}</option>)}
              </select></label>
            {project
              ? <label className="row small" style={{ gap: 6 }}>Put it
                  <select className="input" style={{ width: 150 }} value={place} onChange={(e) => setPlace(e.target.value as "first" | "last")}>
                    <option value="first">first in the list</option><option value="last">last in the list</option>
                  </select></label>
              : <span className="small">It goes in date order, newest first.</span>}
          </div>
          {section && !sections.includes(section) && <p className="small" style={{ margin: 0 }}>Your resume has no {section} section yet, so a new one is added at the end.</p>}
          {err && <div className="small" role="alert" style={{ color: "var(--bad)" }}>{err}</div>}
          <div className="actions"><button type="button" className="btn" onClick={onClose}>Cancel</button><FormNote form={form} /><button type="submit" className="btn primary" disabled={busy}>{busy ? "One moment…" : "See the change"}</button></div>
        </form>
      </> : <>
        <h3>Check it before it's saved</h3>
        <p>This goes under <b>{preview.section}</b>{preview.sections.some((s) => s.toLowerCase() === preview.section.toLowerCase()) ? "." : ", a new section at the end."}</p>
        {preview.duplicate && <p className="small" role="alert" style={{ color: "var(--warn)" }}>Your resume seems to have this already. Check below before adding it again.</p>}
        <Diff before={preview.before} after={preview.after} max={340} />
        {err && <div className="small" role="alert" style={{ color: "var(--bad)", marginTop: 8 }}>{err}</div>}
        <div className="actions"><button className="btn" onClick={() => setPreview(null)}>Back</button><button className="btn primary" disabled={busy} onClick={save}>{busy ? "Saving…" : "Add to my resume"}</button></div>
      </>}
    </Dialog>
  );
}
