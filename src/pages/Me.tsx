// My profile: the resume every evaluation and tailored resume is built from (cv.md).
// Job Desk only ever uses facts written here, so this is the place to add them.
import { useEffect, useState } from "react";
import { useApp } from "../state";
import { call } from "../engine";
import { Icon } from "../icons";
import { Markdown } from "../ui/Markdown";
import { Skeleton } from "../ui/bits";
import { notify, fail } from "../ui/notify";
import { Field, rules, useForm } from "../ui/form";

export default function Me() {
  const { person, personName, go } = useApp();
  const [saved, setSaved] = useState<string | null>(null);
  const [text, setText] = useState("");
  const [mode, setMode] = useState<"read" | "edit">("read");
  const [busy, setBusy] = useState(false);
  const [exists, setExists] = useState(true);

  useEffect(() => {
    setSaved(null);
    call<{ content: string; exists?: boolean }>(person, "cv").then((r) => { setExists(r.exists !== false); setSaved(r.content ?? ""); setText(r.content ?? ""); }).catch((e) => { setSaved(""); fail("Could not open your resume", e); });
  }, [person]);

  const form = useForm({ text }, {
    text: [rules.required("your resume"),
      rules.min(150, "This looks too short to be a resume. Fit checks and tailored resumes only use what's written here."),
      rules.max(60000)],
  });
  const save = async () => {
    setBusy(true);
    try {
      await call(person, "cv", { method: "POST", body: { content: text, backup: true, expected: { content: saved ?? "", exists } } });
      setExists(true);
      setSaved(text); setMode("read");
      notify({ type: "ok", title: "Saved your resume", desc: "A backup of the old one was kept.", dur: 5000 });
    } catch (e) { fail("Could not save", e); }
    finally { setBusy(false); }
  };
  const changed = saved != null && text !== saved;

  return (
    <div className="page on">
      <div className="row between">
        <div><h1>{personName}</h1><p className="lead">Your resume. Every fit check and tailored resume uses only what is written here.</p></div>
        <div className="row" style={{ gap: 8 }}>
          <button className="btn" onClick={() => go({ name: "editor", file: personName })}><Icon name="code" size="sm" />Main resume in LaTeX</button>
          {mode === "read"
            ? <button className="btn primary" onClick={() => setMode("edit")}><Icon name="pen" size="sm" />Edit</button>
            : <>
                <button className="btn ghost" onClick={() => { setText(saved ?? ""); setMode("read"); }}>Cancel</button>
                <button className="btn primary" disabled={!changed || busy} title={changed ? undefined : "Nothing has changed yet"} onClick={form.submit(save)}>{busy ? "Saving…" : "Save"}</button>
              </>}
        </div>
      </div>
      {saved == null ? <Skeleton rows={8} /> : mode === "read"
        ? <div className="card md">{saved.trim() ? <Markdown text={saved} /> : <p className="small">Your resume is empty. Choose Edit and paste it in.</p>}</div>
        : <>
            <Field error={form.error("text")}>
              <textarea className="input" style={{ width: "100%", minHeight: 520, fontFamily: "var(--mono)", fontSize: 13, lineHeight: 1.6 }} value={text} onChange={(e) => setText(e.target.value)} spellCheck {...form.bind("text")} />
            </Field>
            <p className="small" style={{ marginTop: 8 }}>Written in Markdown: # for your name, ## for sections, - for bullet points. Keep it true; the AI may reword it but never adds to it.</p>
          </>}
    </div>
  );
}
