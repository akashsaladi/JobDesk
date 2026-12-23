// "Check one job": a link, the posting's text pasted in, or a job description file
// (.pdf, .docx, .txt, .md). Each can be checked for fit now or saved to the inbox for later.
// Pasted text is how to check jobs behind a login (a college placement portal, LinkedIn's
// sign-in wall): the person copies the posting, and Job Desk never needs their password.
// Text goes through career-ops' own capture step: it is saved under jds/ and the check
// reads that copy instead of opening a website.
import { useRef, useState } from "react";
import { Icon } from "../icons";
import { useApp } from "../state";
import { call } from "../engine";
import { notify, fail } from "./notify";
import { JobLink } from "./JobLink";
import { Field, rules, useForm } from "./form";
import { readJdFile } from "../find";
import { modKey } from "../os";
import "./find.css";

type Tab = "link" | "text" | "file";
type Capture = { ok: boolean; reference?: string; duplicate?: boolean; archived?: boolean; error?: string };
const MIN = 200, MAX = 200_000;
const ACCEPT = ".pdf,.docx,.txt,.md";

export function CheckJob({ onCheck }: { onCheck: (input: string, label: string) => void }) {
  const { person, refresh } = useApp();
  const [tab, setTab] = useState<Tab>("link");
  const [v, setV] = useState({ text: "", company: "", role: "" });
  const [busy, setBusy] = useState<"" | "check" | "save" | "read">("");
  const [read, setRead] = useState<{ name: string; error?: string } | null>(null);
  const file = useRef<HTMLInputElement>(null);
  const form = useForm(v, {
    text: [rules.required("the job description"), rules.min(MIN, `That's too short to be a whole posting. Paste all of it: the title, what the job is, and what they ask for (at least ${MIN} characters).`), rules.max(MAX)],
    company: [rules.max(80)], role: [rules.max(120)],
  });

  const saveLink = async (url: string) => {
    try {
      const r = await call<Capture>(person, "pipeline/capture", { method: "POST", body: { url } });
      await refresh();
      notify({ type: r.duplicate ? "info" : "ok", title: r.duplicate ? "Already in your inbox" : "Saved to your inbox", desc: r.duplicate ? undefined : "Check your fit whenever you're ready.", dur: 5000 });
    } catch (e) { fail("Could not save that job", e); }
  };

  const submitText = (check: boolean) => async () => {
    setBusy(check ? "check" : "save");
    try {
      const r = await call<Capture>(person, "pipeline/capture", {
        method: "POST", body: { source: "pasted", text: v.text.trim(), company: v.company.trim(), role: v.role.trim(), pipeline: !check },
      });
      if (!r.ok || !r.reference?.startsWith("local:jds/")) throw new Error(r.error || "Could not save the job description.");
      if (check) onCheck(r.reference, v.company.trim() || v.role.trim() || "the pasted job");
      else {
        await refresh();
        notify({ type: r.duplicate ? "info" : "ok", title: r.duplicate ? "Already in your inbox" : "Saved to your inbox", desc: r.duplicate ? undefined : "The text is kept, so the check won't need the website.", dur: 6000 });
      }
      setV({ text: "", company: "", role: "" }); setRead(null); form.reset();
    } catch (e) { fail(check ? "Could not start the check" : "Could not save the job", e); }
    finally { setBusy(""); }
  };

  const pick = async (f: File | undefined) => {
    if (!f) return;
    if (!/\.(pdf|docx|txt|md)$/i.test(f.name)) { setRead({ name: f.name, error: "Job Desk can read PDF, Word (.docx) and text files. For anything else, open it, copy the text and paste it." }); return; }
    if (f.size > 10 * 1024 * 1024) { setRead({ name: f.name, error: "That file is larger than 10 MB. Choose the job description itself, or paste the text." }); return; }
    setBusy("read"); setRead({ name: f.name });
    try {
      const r = await readJdFile(person, f.name, await toBase64(f));
      if (!r.ok) { setRead({ name: f.name, error: r.error }); return; }
      setV((x) => ({ ...x, text: r.text }));
      setTab("text");
      notify({ type: "ok", title: `Read ${f.name}`, desc: "Check the text looks right, then check your fit or save it.", dur: 6000 });
    } catch (e) { setRead({ name: f.name, error: e instanceof Error ? e.message : String(e) }); }
    finally { setBusy(""); if (file.current) file.current.value = ""; }
  };

  return (
    <div>
      <div className="seg" role="tablist" style={{ marginBottom: 12 }}>
        <button role="tab" aria-selected={tab === "link"} className={tab === "link" ? "on" : ""} onClick={() => setTab("link")}>Link</button>
        <button role="tab" aria-selected={tab === "text"} className={tab === "text" ? "on" : ""} onClick={() => setTab("text")}>Paste the text</button>
        <button role="tab" aria-selected={tab === "file"} className={tab === "file" ? "on" : ""} onClick={() => setTab("file")}>From a file</button>
      </div>

      {tab === "link" && <JobLink placeholder="Paste a job link, for example https://careers.company.com/jobs/123" onCheck={(u) => onCheck(u, host(u))} onSave={saveLink} />}

      {tab === "text" && <div className="stack" style={{ gap: 10 }}>
        <Field error={form.error("text")} hint={v.text ? `${v.text.trim().length.toLocaleString("en-IN")} characters` : `For jobs behind a login, like a college placement portal: open the job, press ${modKey} A to select its text, copy, and paste it here. Job Desk never needs your password.`}>
          <textarea className="input" rows={8} value={v.text} placeholder="Paste the whole job posting: the title, what the job is, what they ask for, the place and pay if listed"
            onChange={(e) => setV({ ...v, text: e.target.value })} {...form.bind("text")} />
        </Field>
        <div className="row" style={{ gap: 10, alignItems: "flex-start" }}>
          <Field label="Company (if you know it)" error={form.error("company")}><input className="input" value={v.company} onChange={(e) => setV({ ...v, company: e.target.value })} {...form.bind("company")} /></Field>
          <Field label="Job title (if you know it)" error={form.error("role")}><input className="input" value={v.role} onChange={(e) => setV({ ...v, role: e.target.value })} {...form.bind("role")} /></Field>
        </div>
        <div className="row" style={{ gap: 8, justifyContent: "flex-end" }}>
          <button className="btn" disabled={!!busy} onClick={form.submit(submitText(false))}>{busy === "save" ? "Saving…" : "Save for later"}</button>
          <button className="btn primary" disabled={!!busy} onClick={form.submit(submitText(true))}>{busy === "check" ? "Starting…" : "Check fit"}</button>
        </div>
      </div>}

      {tab === "file" && <div className="stack" style={{ gap: 8 }}>
        <div className="drop" role="button" tabIndex={0} onClick={() => file.current?.click()} onKeyDown={(e) => e.key === "Enter" && file.current?.click()}
          onDragOver={(e) => e.preventDefault()} onDrop={(e) => { e.preventDefault(); pick(e.dataTransfer.files[0]); }}>
          <Icon name={busy === "read" ? "loader" : "upload"} className={busy === "read" ? "spin" : undefined} />
          <b>{busy === "read" ? `Reading ${read?.name}…` : "Choose a job description file"}</b>
          <span className="small">PDF, Word (.docx) or text, up to 10 MB. You can drop it here too.</span>
        </div>
        <input ref={file} type="file" accept={ACCEPT} hidden onChange={(e) => pick(e.target.files?.[0])} />
        {read?.error && <div className="fld-err" role="alert">{read.name}: {read.error}</div>}
      </div>}
    </div>
  );
}

const host = (u: string) => { try { return new URL(u.trim()).hostname.replace(/^www\./, ""); } catch { return u; } };
function toBase64(f: File) {
  return new Promise<string>((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result).replace(/^data:[^,]*,/, ""));
    r.onerror = () => reject(new Error("Could not open that file."));
    r.readAsDataURL(f);
  });
}
