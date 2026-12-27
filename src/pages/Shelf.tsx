// Resume shelf: one card for each resume, the main one first, with where it went and how
// many times it was used. Files that say the same share a card. Cover letters sit on
// their own shelf, and resumes that were put away sit in the Archive under the others.
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { openPath, revealItemInDir } from "@tauri-apps/plugin-opener";
import { openPdf } from "../ui/PdfReader";
import { useApp, dataRootOf, type Application } from "../state";
import { call, latexNow } from "../engine";
import { onConnected } from "../phone";
import { filesOf, labelsOf, listOf, lookOf, reportKey, reportNum, shelfOf, titleOf, type Group, type Resumes, type Template } from "../resumes";
import { archiveResumes, makeItMain, makeMain, readResumes, useTemplates } from "../resume-work";
import { isPhone, joinPath, trashName } from "../os";
import { Icon } from "../icons";
import { Dialog, Skeleton } from "../ui/bits";
import { fail, info, notify, plainError } from "../ui/notify";
import { CoverDialog, writeCover, reportOf } from "../ui/CoverDialog";
import { Companies, UsedFor } from "../ui/ResumeUse";
import { TemplateDialog } from "../ui/TemplateDialog";
import { LabelResume, MainFile, NewResume, RenameResume, type Labelled } from "../ui/NewResume";
import { ProfileFrom } from "../ui/profile/ProfileFrom";
import { niceDate } from "../dates";
import "./shelf-delete.css";

type Doc = { id: string; filename: string; kind: string; date: string; reportId?: string; company?: string; role?: string; title?: string; mtimeMs: number };
const TONES = ["#3C6E91", "#7A5C2E", "#4E7A4B", "#7A4FB8", "#B03A5B", "#2E6F6A"];
const baseName = (p: string) => p.split(/[\\/]/).pop() ?? p;
const NONE: Resumes = { items: [], jobs: {} };

export default function Shelf() {
  const { person, personName, root, data, go, refresh, switchPerson } = useApp();
  const [resumes, setResumes] = useState<Resumes | null>(null);
  const [err, setErr] = useState("");
  const read = useRef(false);
  const [docs, setDocs] = useState<Doc[] | null>(null);
  const [shelf, setShelf] = useState<"cv" | "cover">("cv");
  const [coverOpen, setCoverOpen] = useState(false);
  const [doomed, setDoomed] = useState<Group<Application> | null>(null);
  const [deleting, setDeleting] = useState<Group<Application> | null>(null);
  // The template dialog, for the main resume: make it, or change its look.
  const [pick, setPick] = useState<"" | "make" | "change">("");
  // A new resume of the person's own: from scratch, or as a copy of the one named here.
  const [fresh, setFresh] = useState<{ from?: string } | null>(null);
  const [naming, setNaming] = useState<string | null>(null);
  const [moving, setMoving] = useState(false);
  const [mainFile, setMainFile] = useState(false);
  const [profileFrom, setProfileFrom] = useState<string | null>(null);
  const [labelling, setLabelling] = useState<Labelled | null>(null);
  const templates = useTemplates(person)?.templates;
  const out = joinPath(dataRootOf(root, person), "output");

  const load = useCallback(async () => {
    await Promise.all([
      // What was read before stays. With nothing read yet, the page says why instead of "none".
      readResumes(person).then((r) => { read.current = true; setResumes(r); setErr(""); }, (e) => { if (read.current) fail("Could not read your resumes", e); else setErr(plainError(e) ?? "Your resumes could not be read."); }),
      call<Doc[]>(person, "documents").then((d) => setDocs(Array.isArray(d) ? d : []), () => setDocs((d) => d ?? [])),
    ]);
  }, [person]);
  // Again when the job list was read again: work started on another page ends with that too.
  useEffect(() => { load(); return onConnected(load); }, [load, data.applications]);

  // The LaTeX editor needs a big screen and a keyboard: it stays on the computer.
  const codeOf = (g: Group) => { const i = g.item; return !isPhone && i.type === "LaTeX" && i.tex ? () => go({ name: "editor", file: i.name }) : undefined; };
  const openCard = (g: Group) => { const code = codeOf(g); if (g.item.pdf) openPdf(g.item.pdf); else if (code) code(); else info("This resume has no PDF yet", "Compile it in the editor on your computer first."); };
  const lookLine = (g: Group) => <div className="s">{lookOf(g.item, templates)}{g.item.pdf ? "" : " · not compiled yet"}</div>;
  const byReport = useMemo(() => new Map(data.applications.map((a) => [reportNum(a), a])), [data.applications]);
  const { groups, gone } = useMemo(() => shelfOf(resumes ?? NONE, data.applications, personName), [resumes, data.applications, personName]);
  const main = groups.find((g) => g.main);
  const others = groups.filter((g) => !g.main && !g.archived);
  const away = groups.filter((g) => g.archived);
  const covers = (docs ?? []).filter((d) => d.kind !== "cv").sort((a, b) => b.mtimeMs - a.mtimeMs);

  const layMain = (t: Template) => makeMain({ person, name: personName, template: t.id, onDone: refresh, edit: () => { switchPerson(person); go({ name: "editor", file: personName }); } });
  /** What the shelf writes on a card's tab by itself: the company it is for. */
  const autoTab = (g: Group) => [...g.sent, ...g.waiting, ...g.was][0]?.company.split(" ")[0] ?? (g.item.own ? "My own" : "Editor");
  /** The person's own word, if they gave one. Files that say the same share a card, and its label. */
  const labelOf = (g: Group) => g.items.find((i) => i.label)?.label ?? "";
  const label = (g: Group) => () => setLabelling({ names: g.items.map((i) => i.name), label: labelOf(g), auto: autoTab(g) });

  /** Put a card in the archive or back on the shelf: every file that says the same. */
  const archive = async (g: Group<Application>, on: boolean) => {
    const names = g.items.map((i) => i.name);
    // The card moves right away. If that couldn't be saved, reading the shelf again puts it back.
    setResumes((r) => r && { ...r, items: r.items.map((i) => (names.includes(i.name) ? { ...i, archived: on } : i)) });
    try {
      await archiveResumes(person, names, on);
      const what = titleOf(g, data.applications, personName);
      if (on) notify({ type: "ok", title: "Moved to the archive", desc: `${what}. The jobs that use it keep it.`, actions: [{ label: "Undo", run: () => archive(g, false) }] });
      else notify({ type: "ok", title: "Back on the shelf", desc: what });
    } catch (e) { fail(on ? "Could not move it to the archive" : "Could not move it back", e); }
    load();
    refresh();
  };

  /** This resume becomes the main one, and the one before stays on the shelf. */
  const asMain = async (name: string) => {
    setMoving(true);
    try {
      const r = await makeItMain(person, name);
      const tex = resumes?.items.find((i) => i.name === name)?.tex;
      notify({ type: "ok", title: "Your main resume changed", dur: 14000,
        desc: `Jobs without a resume of their own use it now.${r.old ? " The one before is on the shelf as Old main." : ""}${tex ? " Scores still go by My profile." : ""}`,
        actions: [...(tex ? [{ label: "Update my profile too", primary: true, run: () => setProfileFrom(name) }] : []), ...(r.old ? [{ label: "Undo", run: () => asMain(r.old!) }] : [])] });
    } catch (e) { fail("Could not change your main resume", e); }
    finally { setMoving(false); load(); refresh(); }
  };

  // Send a resume's files to the Recycle Bin or Trash, then reread the shelf.
  const remove = async (g: Group<Application>) => {
    const title = `${g.item.name}.pdf`;
    // The engine notes first which jobs were sent with it, so they aren't put down to another one.
    const reports = g.sent.map(reportKey).filter((k): k is string => !!k);
    setDeleting(g);
    try {
      const r = await latexNow<{ trashed: string[]; failed: { path: string; error: string }[] }>(person, { action: "trash", paths: filesOf(g), ...(reports.length ? { sent: { resume: g.item.name, reports } } : {}) });
      // A file that is already gone is as good as deleted. The engine's error says what to
      // do (for a file open in another app: close it there and try again).
      const failed = (r?.failed ?? []).filter((f) => !/does not exist/i.test(f.error));
      const more = failed.length - 1;
      if (failed.length) fail(`Could not delete ${baseName(failed[0].path)}`, `${failed[0].error}${more > 0 ? ` ${more} more ${more === 1 ? "file was" : "files were"} not deleted either.` : ""}`);
      else notify({ type: "ok", title: `${title} deleted`, desc: `It's in the ${trashName} if you need it back.` });
    } catch (e) {
      fail(`Could not delete ${title}`, e);
    } finally {
      setDeleting(null);
      setDoomed(null);
      load();
      refresh();
    }
  };

  const card = (g: Group<Application>, i: number) => (
    <Sheet key={g.item.name} tab={labelOf(g) || autoTab(g)} onTab={isPhone ? undefined : label(g)} color={TONES[i % TONES.length]} title={`${g.item.name}.pdf`} onClick={() => openCard(g)}
      sub={<>{lookLine(g)}<UsedFor g={g} /></>}
      extra={<Views pdf={g.item.pdf} onCode={codeOf(g)} more={{ label: g.archived ? "Move back" : "Move to archive", run: () => archive(g, !g.archived) }} title={`${g.item.name}.pdf`} busy={deleting === g || moving} onDelete={() => setDoomed(g)} onMain={isPhone ? undefined : () => asMain(g.item.name)}
        onRename={isPhone ? undefined : () => setNaming(g.item.name)} onLabel={isPhone ? undefined : label(g)} onCopy={isPhone || !g.item.tex ? undefined : () => setFresh({ from: g.item.name })} />} />
  );

  return (
    <div className="page on">
      <div className="row between">
        <div><h1>Resume shelf</h1><p className="lead">Your main resume, every version made for a job, and your own.</p></div>
        <div className="row pc-only" style={{ gap: 8 }}><button className="btn primary" onClick={() => setFresh({})}><Icon name="plus" size="sm" />New resume</button>
        <button className="btn" onClick={() => revealItemInDir(out).catch(() => openPath(out))}><Icon name="folder" size="sm" />Open folder</button></div>
      </div>
      <div className="row between" style={{ marginBottom: 22 }}>
        <div className="seg"><button className={shelf === "cv" ? "on" : ""} onClick={() => setShelf("cv")}>Resumes</button><button className={shelf === "cover" ? "on" : ""} onClick={() => setShelf("cover")}>Cover letters</button></div>
        <span className="hint">{resumes ? `${main ? "1 main resume" : "No main resume yet"} · ${others.filter((g) => !g.item.own).length} made for jobs${others.some((g) => g.item.own) ? ` · ${others.filter((g) => g.item.own).length} of your own` : ""}${away.length ? ` · ${away.length} in the archive` : ""} · stored` : "Stored"} on {isPhone ? "your" : "this"} computer</span>
      </div>
      {shelf === "cv" && !resumes && err ? <div className="tpl-note" role="alert"><Icon name="alert" size="sm" /><span>{err}</span><button className="btn" onClick={() => { setErr(""); load(); }}>Try again</button></div>
        : !(shelf === "cv" ? resumes : docs) ? <Skeleton rows={3} /> : (
        <div className="shelf-row"><div className="shelf">
          {shelf === "cv" && (main ? (
            <Sheet tab="Main resume" color="#1E5F74" title={`${personName}.pdf`} onClick={() => openCard(main)}
              sub={<>{lookLine(main)}<UsedFor g={main} /></>}
              extra={<Views pdf={main.item.pdf} onCode={codeOf(main)} more={{ label: "Change template", run: () => setPick("change") }} title={`${personName}.pdf`} busy={deleting === main} onDelete={() => setDoomed(main)} onCopy={isPhone || !main.item.tex ? undefined : () => setFresh({ from: main.item.name })} onFile={isPhone ? undefined : () => setMainFile(true)} />} />
          ) : (
            <div className="doc new" onClick={() => setPick("make")} role="button" tabIndex={0} onKeyDown={(e) => e.key === "Enter" && setPick("make")}><div className="sheet"><div style={{ textAlign: "center" }}><Icon name="plus" size="lg" /><div className="small" style={{ marginTop: 6 }}>Make main resume</div></div></div>
              <div className="meta"><div className="t">{personName}.pdf</div><div className="s">Not made yet. The AI lays it out from your profile.</div>
              {!isPhone && <div className="shelf-acts"><button className="link-btn wide" onClick={(e) => { e.stopPropagation(); setMainFile(true); }}>Use my LaTeX file</button></div>}</div></div>
          ))}
          {shelf === "cv" && others.map(card)}
          {shelf === "cv" && !isPhone && (
            <div className="doc new" onClick={() => setFresh({})} role="button" tabIndex={0} onKeyDown={(e) => e.key === "Enter" && setFresh({})}><div className="sheet"><div style={{ textAlign: "center" }}><Icon name="plus" size="lg" /><div className="small" style={{ marginTop: 6 }}>New resume</div></div></div>
              <div className="meta"><div className="t">Write your own</div><div className="s">From a template, a blank page or LaTeX code</div></div></div>
          )}
          {shelf === "cover" && covers.map((d, i) => {
            const a = d.reportId ? byReport.get(d.reportId) : undefined;
            return <Sheet key={d.id} tab={(d.company ?? "Job").split(" ")[0]} color={TONES[i % TONES.length]}
              title={d.filename} sub={<div className="s">{a?.role ?? d.role ?? d.title ?? ""} · {niceDate(d.date)}</div>}
              onClick={() => openPdf(joinPath(out, d.filename))} />;
          })}
          {shelf === "cover" && (
            <div className="doc new" onClick={() => setCoverOpen(true)} role="button" tabIndex={0}><div className="sheet"><div style={{ textAlign: "center" }}><Icon name="zap" size="lg" /><div className="small" style={{ marginTop: 6 }}>Write with AI</div></div></div>
              <div className="meta"><div className="t">New cover letter</div><div className="s">Your connected AI writes it, facts checked</div></div></div>
          )}
        </div></div>
      )}
      {shelf === "cv" && resumes && gone.length > 0 && <p className="hint shelf-gone">Sent with a resume that has since been deleted: <Companies jobs={gone} />.</p>}
      {shelf === "cv" && away.length > 0 && (
        <section className="shelf-away" aria-label="Archive">
          <h2>Archive <span className="shelf-count">{away.length}</span></h2>
          <p className="small">Resumes you put away. Nothing changes for the jobs that use them.</p>
          <div className="shelf-row"><div className="shelf">{away.map(card)}</div></div>
        </section>
      )}
      {docs && shelf === "cover" && covers.length === 0 && <p className="hint" style={{ marginTop: 14 }}>No cover letters yet. Choose Write with AI, or open a job and choose Write a cover letter.</p>}
      <Dialog open={!!doomed} onClose={() => { if (!deleting) setDoomed(null); }} kind="alert" label="Delete resume">
        {doomed && <Doomed g={doomed} busy={!!deleting} onKeep={() => setDoomed(null)} onGo={() => remove(doomed)} />}
      </Dialog>
      <TemplateDialog open={!!pick} onClose={() => setPick("")} mode={pick === "change" ? "change" : "make"} current={main?.item.template ?? (main ? null : undefined)}
        note={pick === "change" ? `It changes everywhere this resume is used.${main?.item.tex ? " Edits you made in the LaTeX code are not kept." : ""}` : undefined}
        onTemplate={(t) => { setPick(""); layMain(t); }} />
      <NewResume open={!!fresh} from={fresh?.from} items={resumes?.items ?? []} onClose={() => setFresh(null)} onMade={(file) => { setFresh(null); go({ name: "editor", file }); }} />
      <RenameResume name={naming} onClose={() => setNaming(null)} onDone={(n) => { setNaming(null); notify({ type: "ok", title: "Renamed", desc: `It is ${n}.pdf now.` }); load(); }} />
      <MainFile open={mainFile} has={!!main} onClose={() => setMainFile(false)} onDone={(file) => { setMainFile(false); go({ name: "editor", file }); }} />
      <ProfileFrom name={profileFrom} onClose={() => setProfileFrom(null)} />
      <LabelResume of={labelling} onClose={() => setLabelling(null)} onDone={() => { setLabelling(null); load(); }} />
      <CoverDialog open={coverOpen} jobs={data.applications} onClose={() => setCoverOpen(false)} onStart={(brief, job) => {
        setCoverOpen(false);
        const report = job && reportOf(job);
        if (job && report) writeCover({ person, report, company: job.company, brief, onDone: load });
      }} />
    </div>
  );
}

/** Asks before a card's files go, and says which companies have this resume. */
function Doomed({ g, busy, onKeep, onGo }: { g: Group<Application>; busy: boolean; onKeep: () => void; onGo: () => void }) {
  const files = filesOf(g);
  const names = (list: Application[]) => listOf(labelsOf(list));
  return <>
    <div className="badge b-del"><Icon name="trash" size="lg" /></div>
    <h3 className="del-name">Delete {g.item.name}.pdf?</h3>
    {g.sent.length > 0 && <p><b className="del-sent">You sent it to {names(g.sent)}.</b> {g.sent.length > 1 ? "Those jobs stay" : "That job stays"} marked as applied, and the shelf notes that the resume was deleted.</p>}
    <p>{files.length > 1 ? `These files go to the ${trashName}, so you can restore them` : `This file goes to the ${trashName}, so you can restore it`} from there:</p>
    <ul className="del-files">
      {files.map((f) => <li key={f}><Icon name="doc" size="sm" />{baseName(f)}{/\.tex$/i.test(f) ? <span className="hint"> (LaTeX code)</span> : /\.html$/i.test(f) ? <span className="hint"> (web page)</span> : null}</li>)}
    </ul>
    <p>{g.main ? "You can make a new main resume from your profile any time."
      : g.waiting.length ? `${names(g.waiting)} ${g.waiting.length > 1 ? "stay" : "stays"} in My jobs, and you can make a new resume any time.`
      : g.sent.length ? "You can make a new resume for a job any time." : "Nothing else on the shelf changes."}</p>
    <div className="actions">
      <button className="btn" onClick={onKeep} disabled={busy}>Keep it</button>
      <button className="btn primary del-go" onClick={onGo} disabled={busy}>{busy ? `Moving to ${trashName}…` : `Move to ${trashName}`}</button>
    </div>
  </>;
}

/** What can be done with one resume: its PDF, the LaTeX code it is compiled from, Delete, and `more`: its look, or the archive. */
function Views({ pdf, onCode, more, title, onDelete, busy, onRename, onLabel, onCopy, onFile, onMain }: { onMain?: () => void; onRename?: () => void; onLabel?: () => void; onCopy?: () => void; onFile?: () => void; pdf: string | null; onCode?: () => void; more: { label: string; run: () => void }; title: string; onDelete: () => void; busy?: boolean }) {
  const act = (f: () => void) => (e: React.MouseEvent) => { e.stopPropagation(); f(); };
  return (
    <div className="shelf-acts">
      {pdf && <button className="link-btn" onClick={act(() => openPdf(pdf))}>PDF</button>}
      {onCode && <button className="link-btn" onClick={act(onCode)}>LaTeX code</button>}
      <button className="link-btn shelf-del" title={`Move to the ${trashName}`} aria-label={`Delete ${title}`} disabled={busy} onClick={act(onDelete)}><Icon name="trash" size="sm" /></button>
      {onRename && <button className="link-btn" disabled={busy} onClick={act(onRename)}>Rename</button>}
      {onLabel && <button className="link-btn" disabled={busy} onClick={act(onLabel)}>Label</button>}
      {onCopy && <button className="link-btn" disabled={busy} onClick={act(onCopy)}>Duplicate</button>}
      <button className="link-btn wide" disabled={busy} onClick={act(more.run)}>{more.label}</button>
      {onMain && <button className="link-btn wide" disabled={busy} onClick={act(onMain)}>Make it the main resume</button>}
      {onFile && <button className="link-btn wide" disabled={busy} onClick={act(onFile)}>Use my LaTeX file</button>}
    </div>
  );
}

function Sheet({ tab, onTab, color, title, sub, onClick, extra }: { tab: string; onTab?: () => void; color: string; title: string; sub: React.ReactNode; onClick: () => void; extra?: React.ReactNode }) {
  return (
    <div className="doc" onClick={onClick} role="button" tabIndex={0} onKeyDown={(e) => e.key === "Enter" && e.target === e.currentTarget && onClick()} title={title}>
      <div className="sheet">{onTab ? <button type="button" className="tabl" style={{ background: color }} title="Change this label" onClick={(e) => { e.stopPropagation(); onTab(); }}>{tab}</button> : <span className="tabl" style={{ background: color }}>{tab}</span>}<div className="nm" /><div className="ln" style={{ width: "70%", margin: "0 auto 8px" }} /><div className="hd" /><div className="ln" /><div className="ln" style={{ width: "80%" }} /><div className="hd" /><div className="ln" /><div className="ln" style={{ width: "60%" }} /></div>
      <div className="meta"><div className="t">{title}</div>{sub}{extra}</div>
    </div>
  );
}
