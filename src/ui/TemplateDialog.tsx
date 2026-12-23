// "Which template?", asked when a resume is made for a job, when its look is changed, and
// in Settings for the default. Making one for a job can also take a resume that is there
// already, so the second tab lists those with the companies each went to.
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Icon } from "../icons";
import { useApp } from "../state";
import { isPhone, latexApp } from "../os";
import { installLatex, readTemplates, saveDefault } from "../resume-work";
import { lookOf, shelfOf, titleOf, type Resume, type Resumes, type Template, type Templates } from "../resumes";
import { Dialog } from "./bits";
import { fail, plainError } from "./notify";
import { usedText } from "./ResumeUse";
import "./template-dialog.css";

// Pictures of the templates, by id. A template without one gets a drawn page.
const PICTURES = Object.fromEntries(Object.entries(import.meta.glob<string>("../assets/templates/*.png", { eager: true, query: "?url", import: "default" }))
  .map(([file, url]) => [file.split("/").pop()!.replace(/\.png$/, ""), url]));

type Props = {
  open: boolean; onClose: () => void;
  /** make: the AI writes it. change: the same words, no AI. default: only choose. */
  mode: "make" | "change" | "default";
  /** The job's company. Without one it is about the main resume. */
  company?: string;
  /** For "change": the template the resume has now (null: not known). Left out: it isn't laid out yet. */
  current?: string | null;
  /** Said under the title, such as what happens to the resume it has now. */
  note?: string;
  onTemplate: (t: Template) => void;
  /** Given: the second tab, "Use one I have". `now` is the resume the job uses. */
  have?: { resumes: Resumes; now?: string; first?: boolean; onUse: (r: Resume) => void };
};

export function TemplateDialog(p: Props) {
  const label = p.mode === "default" ? "Resume template" : p.mode === "change" ? "Change template" : "Make a resume";
  return <Dialog open={p.open} onClose={p.onClose} label={label} className="tpl-dialog"><Body {...p} /></Dialog>;
}

function Body({ mode, company, current, note, onTemplate, onClose, have }: Props) {
  const { person } = useApp();
  const [list, setList] = useState<Templates | null>(null);
  const [err, setErr] = useState("");
  const [tab, setTab] = useState<"new" | "have">(have?.first ? "have" : "new");
  const [pick, setPick] = useState<string | null>(null);
  const [asDefault, setAsDefault] = useState(false);
  const [resume, setResume] = useState<Resume | null>(null);
  const [busy, setBusy] = useState(false);
  const form = useRef<HTMLFormElement>(null);
  // True while the dialog is open. After Cancel or Escape nothing may start any more.
  const here = useRef(false);
  useEffect(() => { here.current = true; return () => { here.current = false; }; }, []);

  const load = useCallback(() => { setErr(""); return readTemplates(person).then(setList, (e) => setErr(plainError(e) ?? "The templates could not be read.")); }, [person]);
  useEffect(() => { load(); }, [load]);
  // LaTeX is installed in another window: look again when the person comes back to this one.
  useEffect(() => {
    if (list?.latex !== false) return;
    window.addEventListener("focus", load);
    return () => window.removeEventListener("focus", load);
  }, [list?.latex, load]);
  // The chosen template takes the keyboard, so the arrow keys and Enter work right away.
  const loaded = !!list;
  useEffect(() => {
    if (isPhone || !loaded) return;
    const t = setTimeout(() => form.current?.querySelector<HTMLElement>("input:checked")?.focus({ preventScroll: true }), 60);
    return () => clearTimeout(t);
  }, [loaded, tab]);

  // A template picked at the edge of the list comes into view whole. After drawing, because
  // "Make this my default" takes some of the room.
  useEffect(() => { if (pick) form.current?.querySelector(".tpl-card.on")?.scrollIntoView({ block: "nearest" }); }, [pick]);

  const all = useMemo(() => [...(list?.templates ?? [])].sort((a, b) => Number(b.id === list?.default) - Number(a.id === list?.default)), [list]);
  const start = (mode === "change" && all.some((t) => t.id === current) ? current : list?.default) ?? null;
  const chosen = all.find((t) => t.id === (pick ?? start)) ?? all[0];
  const needsLatex = !!list && !!chosen && chosen.type === "LaTeX" && !list.latex;
  const blocked = needsLatex && mode !== "default";
  const other = !!chosen && chosen.id !== list?.default;

  const submit = async () => {
    if (tab === "have") { if (resume) have!.onUse(resume); return; }
    if (!chosen || blocked || busy) return;
    if (asDefault && other && mode !== "default") {
      setBusy(true);
      try { await saveDefault(person, chosen.id); } catch (e) { fail("Could not change the default template", e); }
      if (!here.current) return;
      setBusy(false);
    }
    onTemplate(chosen);
  };

  const change = mode === "change" && current !== undefined;
  const title = mode === "default" ? "Resume template" : change ? "Change the template" : tab === "have" ? `Use a resume you have for ${company}` : company ? `Make a resume for ${company}` : "Make your main resume";
  const text = mode === "default" ? "New resumes start with this one. You can still pick another each time."
    : tab === "have" ? "The same file goes with this application too. Nothing is written again."
    : mode === "change" ? (!change ? "The words are written already, so no AI is used." : company ? "The words stay the same. No AI is used." : "The words stay the same. The AI is only asked if your profile changed since.")
    : company ? "Pick how it looks. The AI writes it from your own resume, for this job." : "Pick how it looks. The AI lays out what is in your profile and adds nothing.";
  const action = !chosen ? "Make resume" : mode === "default" ? `Use ${chosen.name}`
    : change ? (chosen.id === current ? `Make it again with ${chosen.name}` : `Change to ${chosen.name}`)
    : `Make resume with ${chosen.name}`;

  return (
    <form ref={form} className="tpl" onSubmit={(e) => { e.preventDefault(); submit(); }}>
      <div className="tpl-head">
        <h3>{title}</h3>
        <p>{text}{note && tab === "new" ? ` ${note}` : ""}</p>
        {have && (
          <div className="seg" role="tablist">
            <button type="button" role="tab" aria-selected={tab === "new"} className={tab === "new" ? "on" : ""} onClick={() => setTab("new")}>Make a new one</button>
            <button type="button" role="tab" aria-selected={tab === "have"} className={tab === "have" ? "on" : ""} onClick={() => setTab("have")}>Use one I have</button>
          </div>
        )}
      </div>

      <div className="tpl-body">
        {tab === "have" ? <Mine {...have!} templates={list?.templates} picked={resume} onPick={setResume} />
          : err ? <div className="tpl-note"><Icon name="alert" size="sm" /><span>{err}</span><button type="button" className="btn" onClick={load}>Try again</button></div>
          : !list ? <div className="tpl-grid">{[0, 1, 2].map((i) => <div key={i} className="sk" style={{ height: 270 }} />)}</div>
          : (
            <div className="tpl-grid" role="radiogroup" aria-label="Template">
              {all.map((t) => (
                <label key={t.id} className={`tpl-card${t.id === chosen?.id ? " on" : ""}`}>
                  <input type="radio" name="template" value={t.id} className="sr-only" checked={t.id === chosen?.id} onChange={() => setPick(t.id)} />
                  <Picture id={t.id} />
                  <span className="tpl-name"><b>{t.name}</b><span className="tpl-type">{t.type}</span>{t.id === list.default && <span className="tpl-type def">Default</span>}</span>
                  <span className="small">{t.about}{mode === "change" && t.id === current ? " It has this one now." : ""}</span>
                  {t.type === "LaTeX" && !list.latex && <span className="small tpl-needs">Needs {isPhone ? "LaTeX" : latexApp}</span>}
                </label>
              ))}
            </div>
          )}
      </div>

      <div className="tpl-foot">
        {tab === "new" && needsLatex && (
          <div className="tpl-note" role="status">
            <Icon name="alert" size="sm" />
            <span>{isPhone ? `${chosen!.name} needs LaTeX, which isn't on your computer yet. Install it there, in Job Desk's Settings under Resumes. Web page templates work without it.`
              : `${chosen!.name} needs ${latexApp}, which isn't installed yet. It is free and takes about 5 minutes. Web page templates work without it.`}</span>
            {!isPhone && <button type="button" className="btn" onClick={() => installLatex().catch((e) => fail(`Could not start installing ${latexApp}`, e))}>Install {latexApp}</button>}
            <button type="button" className="btn ghost" onClick={load}><Icon name="refresh" size="sm" />Check again</button>
          </div>
        )}
        <div className="actions">
          {tab === "new" && mode !== "default" && other && <label className="tpl-default"><input type="checkbox" checked={asDefault} onChange={(e) => setAsDefault(e.target.checked)} />Make this my default</label>}
          <button type="button" className="btn" onClick={onClose}>Cancel</button>
          <button type="submit" className="btn primary" disabled={tab === "have" ? !resume : !chosen || blocked || busy}>{tab === "have" ? "Use this resume" : action}</button>
        </div>
      </div>
    </form>
  );
}

/** What a template looks like: its picture, or a page drawn with lines. */
function Picture({ id }: { id: string }) {
  const [bad, setBad] = useState(false);
  const url = PICTURES[id];
  return (
    <span className="tpl-pic" aria-hidden="true">
      {url && !bad ? <img src={url} alt="" loading="lazy" onError={() => setBad(true)} /> : (
        <span className="tpl-page"><i className="nm" /><i className="ln mid" /><i className="hd" /><i className="ln" /><i className="ln s" /><i className="hd" /><i className="ln" /><i className="ln" /><i className="ln s" /><i className="hd" /><i className="ln" /><i className="ln s" /></span>
      )}
    </span>
  );
}

/** The resumes there are, each with where it went. Ones in the archive are not offered. */
function Mine({ resumes, now, templates, picked, onPick }: { resumes: Resumes; now?: string; templates?: Template[]; picked: Resume | null; onPick: (r: Resume | null) => void }) {
  const { data, personName } = useApp();
  const [q, setQ] = useState("");
  const rows = useMemo(() => shelfOf(resumes, data.applications, personName).groups.filter((g) => !g.archived).map((g) => ({ g, title: titleOf(g, data.applications, personName), used: usedText(g) })), [resumes, data.applications, personName]);
  const s = q.trim().toLowerCase();
  const matches = (row: typeof rows[number], query: string) => [row.title, row.used, ...row.g.items.map((i) => i.name),
    ...[...row.g.sent, ...row.g.waiting, ...row.g.was].map((a) => `${a.company} ${a.role}`)].some((part) => part.toLowerCase().includes(query));
  const shown = s ? rows.filter((r) => matches(r, s)) : rows;
  const search = (value: string) => {
    setQ(value);
    if (picked && !rows.some((r) => r.g.item.name === picked.name && matches(r, value.trim().toLowerCase()))) onPick(null);
  };
  if (!rows.length) return <p className="hint tpl-none">There is no resume to choose yet. Make a new one first.</p>;
  return <>
    {rows.length > 6 && <input className="input tpl-find" placeholder="Search by company, role or file name" aria-label="Search your resumes" value={q} onChange={(e) => search(e.target.value)} />}
    <div className="stack tpl-mine" role="radiogroup" aria-label="Your resumes">
      {shown.map(({ g, title, used }) => {
        const inUse = g.items.some((i) => i.name === now), off = inUse || !g.item.pdf, on = g.item.name === picked?.name;
        return (
          <label key={g.item.name} className={`choice${on ? " on" : ""}${off ? " off" : ""}`}>
            <input type="radio" name="resume" value={g.item.name} className="sr-only" checked={on} disabled={off} onChange={() => onPick(g.item)} />
            <span className="radio" />
            <span className="tpl-row"><b>{title}</b><span className="small">{lookOf(g.item, templates)} · {used}</span>
              {inUse ? <span className="small">This job uses it now.</span> : !g.item.pdf && <span className="small">It has no PDF yet. Compile it in the editor first.</span>}</span>
          </label>
        );
      })}
      {!shown.length && <p className="hint tpl-none">No resume matches.</p>}
    </div>
  </>;
}
