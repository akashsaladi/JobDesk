// The LaTeX editor without a resume picked: which one to open, or a new one.
import { useCallback, useEffect, useState } from "react";
import { useApp } from "../state";
import { Icon } from "../icons";
import { Skeleton } from "../ui/bits";
import { ago, plainError } from "../ui/notify";
import { MainFile, NewResume } from "../ui/NewResume";
import { readResumes, useTemplates } from "../resume-work";
import { lookOf, shelfOf, titleOf, type Resumes } from "../resumes";
import "./editor-start.css";

export function EditorStart() {
  const { person, personName, data, go } = useApp();
  const [resumes, setResumes] = useState<Resumes | null>(null);
  const [err, setErr] = useState("");
  const [fresh, setFresh] = useState(false);
  const [file, setFile] = useState(false);
  const templates = useTemplates(person)?.templates;
  const load = useCallback(() => { setErr(""); readResumes(person).then(setResumes, (e) => setErr(plainError(e) ?? "Your resumes could not be read.")); }, [person]);
  useEffect(load, [load]);
  const groups = resumes ? shelfOf(resumes, data.applications, personName).groups : [];
  const code = groups.filter((g) => g.item.tex), web = groups.length - code.length;
  const main = groups.some((g) => g.main);
  const open = (name: string) => go({ name: "editor", file: name });
  return (
    <div className="page on">
      <h1>LaTeX editor</h1>
      <p className="lead">Which resume do you want to open?</p>
      {err ? <div className="tpl-note" role="alert"><Icon name="alert" size="sm" /><span>{err}</span><button className="btn" onClick={load}>Try again</button></div> : !resumes ? <Skeleton rows={4} /> : <>
        <div className="es-new">
          <button className="card es-way" onClick={() => setFresh(true)}><span className="badge b-brand"><Icon name="plus" /></span><span><b>New resume</b><span className="small">From a template, a blank page or LaTeX code</span></span></button>
          <button className="card es-way" onClick={() => setFile(true)}><span className="badge b-brand"><Icon name="upload" /></span><span><b>Use my LaTeX file</b><span className="small">A .tex file becomes your main resume</span></span></button>
        </div>
        <div className="list es-list">
          {code.map((g) => {
            const label = g.main ? "Main resume" : g.items.find((i) => i.label)?.label ?? (g.item.own ? "My own" : "");
            return (
              <button key={g.item.name} className="item es-row" onClick={() => open(g.item.name)}>
                <Icon name="doc" />
                <span className="es-name"><span className="t">{g.main ? `${g.item.name}.pdf` : titleOf(g, data.applications, personName)}</span><span className="s">{lookOf(g.item, templates)} · changed {ago(new Date(g.item.mtime))}{g.item.pdf ? "" : " · not compiled yet"}</span></span>
                {label && <span className={`chip plain ${g.main ? "c-applied" : "c-neutral"}`}>{label}</span>}
                {g.archived && <span className="chip plain c-neutral">Archive</span>}
                <Icon name="right" size="sm" />
              </button>
            );
          })}
          {!code.length && <div className="item"><span className="small">You have no LaTeX resume yet. Start a new one, or use a file you have.</span></div>}
        </div>
        {web > 0 && <p className="hint">{web === 1 ? "One resume was" : `${web} resumes were`} made from a web page and {web === 1 ? "has" : "have"} no LaTeX code. {web === 1 ? "It is" : "They are"} on the <button className="link-btn" onClick={() => go({ name: "shelf" })}>Resume shelf</button>.</p>}
      </>}
      <NewResume open={fresh} items={resumes?.items ?? []} onClose={() => setFresh(false)} onMade={open} />
      <MainFile open={file} has={main} onClose={() => setFile(false)} onDone={open} />
    </div>
  );
}
