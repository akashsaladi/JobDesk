// My stories: STAR stories for interviews, and which story fits a job's likely questions.
import { useCallback, useEffect, useState } from "react";
import { useApp } from "../../state";
import { Icon } from "../../icons";
import { Dialog, Empty, Skeleton } from "../../ui/bits";
import { Field, rules, useForm } from "../../ui/form";
import { fail, notify } from "../../ui/notify";
import { JobSelect, kitNow, reportPath } from "./common";
import "./kit.css";

export type Story = {
  line: number; title: string; theme: string; valid: boolean; provenance: string | null;
  source: string; situation: string; task: string; action: string; result: string; reflection: string; tags: string;
};
type Bank = { exists: boolean; stories: Story[]; unreadable: number };
type Match = { from: "guide" | "common" | "you"; stories: number; questions: { q: string; matches: { line: number; title: string; score: number }[] }[]; best: { line: number; title: string; total: number }[] };

const PARTS: [keyof Story, string, string][] = [
  ["situation", "Situation", "Where were you, and what was going on?"],
  ["task", "Task", "What were you responsible for?"],
  ["action", "Action", "What did you do, step by step? Say \"I\", not \"we\"."],
  ["result", "Result", "What changed because of it?"],
  ["reflection", "What you learned", "What would you do differently now?"],
];

export default function Stories() {
  const { person, data } = useApp();
  const [bank, setBank] = useState<Bank | null>(null);
  const [edit, setEdit] = useState<Story | "new" | null>(null);
  const [del, setDel] = useState<Story | null>(null);

  const load = useCallback(async () => {
    try { setBank(await kitNow<Bank>(person, { action: "kit-stories" })); }
    catch (e) { setBank({ exists: false, stories: [], unreadable: 0 }); fail("Could not read your stories", e); }
  }, [person]);
  useEffect(() => { load(); }, [load]);

  const remove = async () => {
    if (!del) return;
    try {
      await kitNow(person, { action: "kit-story-delete", line: del.line, title: del.title });
      notify({ type: "ok", title: "Story removed", desc: "A copy of the old file is kept as story-bank.bak.md.", dur: 6000 });
      setDel(null); load();
    } catch (e) { fail("Could not remove the story", e); }
  };

  const stories = bank?.stories ?? [];
  return (
    <div className="kit">
      <div className="row between" style={{ marginBottom: 14 }}>
        <p className="small" style={{ margin: 0, maxWidth: 620 }}>Five to ten true stories about things you did cover most interview questions. Write each one as Situation, Task, Action, Result. Practice interviews and prep guides use them too.</p>
        <button className="btn primary" onClick={() => setEdit("new")}><Icon name="plus" size="sm" />Add a story</button>
      </div>
      {!bank ? <Skeleton rows={3} /> : stories.length === 0
        ? <Empty icon="book" title="No stories yet"><p className="small">Think of a project, an internship, a club or a hard group assignment. What happened, what did you do, and how did it turn out?</p></Empty>
        : <div className="kit-stories">
            {stories.map((s) => (
              <div key={s.line} className="card kit-story">
                <div className="row between" style={{ alignItems: "flex-start", gap: 8 }}>
                  <div style={{ minWidth: 0 }}>
                    {s.theme && <span className="chip c-info" style={{ marginBottom: 6 }}>{s.theme}</span>}
                    <h3>{s.title}</h3>
                  </div>
                  <div className="row" style={{ gap: 2, flexShrink: 0 }}>
                    <button className="icon-btn" title="Edit" aria-label={`Edit ${s.title}`} onClick={() => setEdit(s)}><Icon name="pen" size="sm" /></button>
                    <button className="icon-btn" title="Remove" aria-label={`Remove ${s.title}`} onClick={() => setDel(s)}><Icon name="trash" size="sm" /></button>
                  </div>
                </div>
                {!s.valid && <p className="small" style={{ color: "var(--warn)" }}>This story has no Action yet, so it can't be matched to questions. Edit it to add one.</p>}
                <dl className="kit-star">
                  {PARTS.map(([k, label]) => s[k] ? <div key={k}><dt>{label}</dt><dd>{String(s[k])}</dd></div> : null)}
                </dl>
                {s.tags && <div className="small">Good for: {s.tags}</div>}
                {s.provenance === "user-cannot-confirm" && <div className="small" style={{ color: "var(--warn)", marginTop: 4 }}>You weren't sure about the numbers, so Job Desk won't repeat them as facts.</div>}
              </div>
            ))}
          </div>}
      {bank && bank.unreadable > 0 && <p className="small" style={{ marginTop: 10 }}>{bank.unreadable} older {bank.unreadable === 1 ? "entry is" : "entries are"} saved as a table in your story file. Job Desk can't show {bank.unreadable === 1 ? "it" : "them"} here; add {bank.unreadable === 1 ? "it" : "them"} again as stories to use {bank.unreadable === 1 ? "it" : "them"}.</p>}

      <Fit stories={stories} apps={data.applications} />

      <StoryDialog story={edit} onClose={() => setEdit(null)} onSaved={() => { setEdit(null); load(); }} />
      <Dialog open={!!del} onClose={() => setDel(null)} kind="alert" label="Remove story">
        {del && <>
          <h2>Remove "{del.title}"?</h2>
          <p className="small">It goes from your story file. Job Desk keeps a copy of the file as it was before.</p>
          <div className="row" style={{ justifyContent: "flex-end", gap: 8, marginTop: 14 }}>
            <button className="btn ghost" onClick={() => setDel(null)}>Cancel</button>
            <button className="btn primary" onClick={remove}>Remove</button>
          </div>
        </>}
      </Dialog>
    </div>
  );
}

/** Which story fits: a job's likely questions, or a question the person types. */
function Fit({ stories, apps }: { stories: Story[]; apps: ReturnType<typeof useApp>["data"]["applications"] }) {
  const { person } = useApp();
  const [n, setN] = useState("");
  const [q, setQ] = useState("");
  const [res, setRes] = useState<Match | null>(null);
  const [busy, setBusy] = useState(false);
  const job = apps.find((a) => a.n === n);

  const run = async (question?: string) => {
    setBusy(true);
    try {
      setRes(await kitNow<Match>(person, { action: "kit-match", question: question ?? "", company: job?.company, role: job?.role, report: job ? reportPath(job) : undefined }));
    } catch (e) { fail("Could not match your stories", e); }
    finally { setBusy(false); }
  };
  useEffect(() => { setRes(null); }, [n]);

  if (stories.length === 0) return null;
  return (
    <div className="card" style={{ marginTop: 22 }}>
      <h2 style={{ marginTop: 0 }}>Which story fits?</h2>
      <p className="small">Pick a job to see its likely questions with your best story for each, or type a question you were asked.</p>
      <div className="row" style={{ gap: 8, flexWrap: "wrap" }}>
        <JobSelect apps={apps} value={n} onChange={setN} style={{ maxWidth: 340 }} />
        <button className="btn" disabled={busy || !n} onClick={() => run()}>Show likely questions</button>
      </div>
      <form className="row" style={{ gap: 8, marginTop: 10 }} onSubmit={(e) => { e.preventDefault(); if (q.trim()) run(q.trim()); }}>
        <input className="input" placeholder="Or type a question, like: Tell me about a time you missed a deadline" value={q} onChange={(e) => setQ(e.target.value)} />
        <button className="btn" disabled={busy || !q.trim()}>Find a story</button>
      </form>
      {busy && <div style={{ marginTop: 12 }}><Skeleton rows={2} /></div>}
      {res && !busy && <div style={{ marginTop: 14 }}>
        {res.from !== "you" && <p className="small">{res.from === "guide" ? `Questions from your prep guide for ${job?.company}.` : `Common questions. Make a prep guide for ${job?.company} to see questions for this job.`}</p>}
        {res.best.length > 0 && res.from !== "you" && <p className="small"><b>Your strongest stories here:</b> {res.best.map((b) => b.title).join(", ")}</p>}
        <div className="list">
          {res.questions.map((x) => (
            <div key={x.q} className="item kit-fit">
              <Icon name="chat" size="sm" />
              <div style={{ minWidth: 0 }}>
                <div className="t" style={{ whiteSpace: "normal" }}>{x.q}</div>
                <div className="s">{x.matches.length ? x.matches.map((m, i) => <span key={m.line}>{i ? " · " : "Tell: "}<b>{m.title}</b></span>) : "No story fits yet. Think of one and add it."}</div>
              </div>
              <span />
            </div>
          ))}
        </div>
      </div>}
    </div>
  );
}

const EMPTY = { title: "", theme: "", situation: "", task: "", action: "", result: "", reflection: "", tags: "", source: "" };
type Draft = typeof EMPTY;

function StoryDialog({ story, onClose, onSaved }: { story: Story | "new" | null; onClose: () => void; onSaved: () => void }) {
  const { person } = useApp();
  const [d, setD] = useState<Draft>(EMPTY);
  const [sure, setSure] = useState(true);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (!story) return;
    if (story === "new") { setD(EMPTY); setSure(true); }
    else { setD({ title: story.title, theme: story.theme, situation: story.situation, task: story.task, action: story.action, result: story.result, reflection: story.reflection, tags: story.tags, source: story.source }); setSure(story.provenance !== "user-cannot-confirm"); }
    form.reset();
  }, [story]); // eslint-disable-line react-hooks/exhaustive-deps
  const set = (k: keyof Draft) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => setD((x) => ({ ...x, [k]: e.target.value }));
  const form = useForm(d, {
    title: [rules.required("a short title"), rules.max(120)],
    theme: [rules.max(40)],
    action: [rules.required("what you did"), rules.max(1500)],
    situation: [rules.max(1000)], task: [rules.max(600)], result: [rules.max(1000)], reflection: [rules.max(600)], tags: [rules.max(200)],
  });
  const hasNumbers = /\d/.test([d.situation, d.task, d.action, d.result, d.reflection, d.tags, d.title].join(" "));

  const save = async () => {
    setBusy(true);
    try {
      const old = story && story !== "new" ? story : null;
      await kitNow(person, { action: "kit-story-save", line: old?.line, title: old?.title, story: d, figures: hasNumbers && !sure ? "unsure" : "confirmed" });
      notify({ type: "ok", title: old ? "Story saved" : "Story added", dur: 4000 });
      onSaved();
    } catch (e) { fail("Could not save the story", e); }
    finally { setBusy(false); }
  };

  return (
    <Dialog open={!!story} onClose={onClose} label={story === "new" ? "Add a story" : "Edit story"} wide>
      {story && <>
        <h2>{story === "new" ? "Add a story" : "Edit story"}</h2>
        <div className="stack" style={{ gap: 10, maxHeight: "62vh", overflowY: "auto", paddingRight: 4 }}>
          <div className="kit-two">
            <Field label="Title" required error={form.error("title")} hint="A few words you'll remember, like: Fixed the hostel app"><input className="input" value={d.title} onChange={set("title")} {...form.bind("title")} /></Field>
            <Field label="Theme" error={form.error("theme")} hint="Optional, like: Teamwork"><input className="input" value={d.theme} onChange={set("theme")} {...form.bind("theme")} /></Field>
          </div>
          {PARTS.map(([k, label, hint]) => (
            <Field key={k} label={label} required={k === "action"} error={form.error(k as keyof Draft)} hint={hint}>
              <textarea className="input" rows={k === "action" ? 3 : 2} value={d[k as keyof Draft]} onChange={set(k as keyof Draft)} {...form.bind(k as keyof Draft)} />
            </Field>
          ))}
          <Field label="Good for questions about" error={form.error("tags")} hint="Separate with commas, like: teamwork, deadlines, conflict"><input className="input" value={d.tags} onChange={set("tags")} {...form.bind("tags")} /></Field>
          {hasNumbers && <label className="row small" style={{ gap: 8, alignItems: "flex-start" }}>
            <input type="checkbox" checked={sure} onChange={(e) => setSure(e.target.checked)} style={{ marginTop: 3 }} />
            <span>The numbers in this story are true and I can back them up if asked. Untick it if you're not sure, and Job Desk won't repeat them as facts.</span>
          </label>}
          <p className="small" style={{ margin: 0 }}>Each part is saved as one line; line breaks become spaces.</p>
        </div>
        <div className="row" style={{ justifyContent: "flex-end", gap: 8, marginTop: 14 }}>
          <button className="btn ghost" onClick={onClose}>Cancel</button>
          <button className="btn primary" disabled={busy} onClick={form.submit(save)}>{story === "new" ? "Add story" : "Save"}</button>
        </div>
      </>}
    </Dialog>
  );
}
