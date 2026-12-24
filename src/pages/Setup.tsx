// First launch on any laptop. Everything Job Desk needs to run (the career-ops engine
// and Node.js) comes inside the installer, so setup is only about the person:
//   1. Where to keep your data   (found automatically, or Documents\JobDesk)
//   2. Your resume               (PDF, Word, LaTeX or pasted; scores compare every job with it)
//   3. Who you are               (filled in from the resume; skipped if people already exist)
//   4. Jobs you want             (picked from a list, or written; searches look for these)
//   5. Choose the AI             (Claude Code, Antigravity or Codex: install, sign in, test)
//   6. LaTeX, optional           (MiKTeX, BasicTeX or TeX Live, for Overleaf-style resumes)
//   7. How it works              (the four steps, in short)
import { useEffect, useState, type ReactNode } from "react";
import { invoke } from "@tauri-apps/api/core";
import { open } from "@tauri-apps/plugin-dialog";
import { openUrl } from "@tauri-apps/plugin-opener";
import { BrandMark, Icon } from "../icons";
import { useApp, type Person } from "../state";
import { latexNow } from "../engine";
import { latexApp, os } from "../os";
import { WindowButtons } from "../ui/bits";
import { plainError } from "../ui/notify";
import { AiChoice } from "../ui/AiChoice";
import "../ui/ai-choice.css";
import { ByHand, openSetup, useTools } from "../ui/Installs";
import { Field, FormNote, rules, useForm } from "../ui/form";
import { RolePicker } from "../ui/RolePicker";
import { MOST_ROLES } from "../roles";
import { soughtWords } from "../field";
import { mainFromFile } from "../resume-work";
import { pickResume, readResume, whoseResume, type ResumeText } from "../ui/profile/resume-file";
import { readCv, type CvBase } from "../ui/profile/api";
import { ImportResumeDialog } from "../ui/profile/ImportResume";
import "../ui/profile/profile.css";

type Step = "where" | "resume" | "you" | "jobs" | "ai" | "latex" | "tour";
const STEPS: [Step, string][] = [["where", "Your folder"], ["resume", "Your resume"], ["you", "About you"], ["jobs", "Jobs"], ["ai", "Your AI"], ["latex", "LaTeX"], ["tour", "How it works"]];

const slug = (name: string) => name.normalize("NFKD").replace(/[^\w\s-]/g, "").trim().split(/\s+/)[0]?.toLowerCase().replace(/[^a-z0-9_-]/g, "") || "me";

export default function Setup() {
  const { setRoot, reloadPeople, switchPerson, go, person, root } = useApp();
  const [step, setStep] = useState<Step>("where");
  const [home, setHome] = useState("");
  const [found, setFound] = useState<string | null>(null);
  // The folder that already holds people, so picking an empty one can be flagged.
  const [existing, setExisting] = useState<{ dir: string; names: string[] } | null>(null);
  const [people, setPeople] = useState<Person[]>([]);
  const [newId, setNewId] = useState<string | null>(null);
  // Looked at every few seconds on these steps, so an install shows up by itself.
  const { tools, check: recheck } = useTools(step === "ai" || step === "latex");
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  const [ready, setReady] = useState(false); // the assistant answered the test
  const [given, setGiven] = useState<Given | null>(null); // the resume they gave, as it was

  useEffect(() => {
    (async () => {
      // Existing data first (the folder used before, even if a later click moved away
      // from it), then a folder already in use, then a new one in Documents.
      const prev = await invoke<string | null>("guess_root");
      const hasPeople = async (r: string | null) => !!r && (await invoke<Person[]>("list_people", { root: r })).length > 0;
      const g = (await hasPeople(prev)) ? prev : root || prev;
      if (prev && (await hasPeople(prev))) setExisting({ dir: prev, names: (await invoke<Person[]>("list_people", { root: prev })).map((p) => p.name) });
      if (g && (await invoke<boolean>("check_root", { root: g }))) { setFound(g); setHome(g); }
      else setHome((await invoke<string | null>("default_home")) ?? "");
    })();
  }, [root]);

  const useFolder = async (dir: string) => {
    setBusy(true); setErr("");
    try {
      await invoke("create_home", { root: dir });
      if (!(await setRoot(dir))) throw new Error("JobDesk cannot use that folder. Choose another one.");
      const list = await invoke<Person[]>("list_people", { root: dir });
      setPeople(list);
      setStep(list.length ? "ai" : "resume");
    } catch (e) { setErr(plainError(e) ?? "Something went wrong."); }
    finally { setBusy(false); }
  };
  const pick = async () => {
    const dir = await open({ directory: true, title: "Choose where JobDesk keeps your data" });
    if (typeof dir === "string") { setHome(dir); setFound(null); }
  };

  const finish = async () => {
    await reloadPeople().catch(() => {});
    // A new profile, else whoever was in use, else the first person in the folder.
    const id = newId ?? (people.some((p) => p.id === person) ? person : people[0]?.id);
    if (id) switchPerson(id);
    go({ name: "home" });
  };
  const at = STEPS.findIndex(([s]) => s === step);

  return (
    <div className="window" data-os={os} style={{ display: "block", background: "var(--bg)", overflowY: "auto" }}>
      <div className="toolbar" data-tauri-drag-region style={{ borderBottom: 0 }}>
        <div className="drag" data-tauri-drag-region />
        {os === "win" && <WindowButtons />}
      </div>
      <div className="page on" style={{ maxWidth: 640, paddingTop: 20 }}>
        <div className="logo brand-logo" style={{ width: 56, height: 56, borderRadius: 16, marginBottom: 18 }}><BrandMark size={34} /></div>
        <h1 style={{ fontSize: 30 }}>Welcome to JobDesk</h1>
        <p className="lead">Check how well a job fits you, make a resume for it, apply, and follow up. Your data stays on this computer.</p>

        <div className="row" style={{ gap: 8, marginBottom: 18, flexWrap: "wrap" }}>
          {STEPS.map(([s, label], i) => (
            <div key={s} className="row" style={{ gap: 6, opacity: i <= at ? 1 : 0.45 }}>
              <span className="badge" style={{ width: 22, height: 22, margin: 0, borderRadius: 99, fontSize: 12, fontWeight: 700, background: i < at ? "var(--ok)" : i === at ? "var(--brand)" : "var(--subtle)", color: i <= at ? "#fff" : "var(--muted)" }}>{i < at ? <Icon name="check" size="sm" /> : i + 1}</span>
              <span className="small" style={{ fontWeight: i === at ? 650 : 400, color: i === at ? "var(--text)" : undefined }}>{label}</span>
              {i < STEPS.length - 1 && <span style={{ width: 18, height: 1, background: "var(--hair)" }} />}
            </div>
          ))}
        </div>

        {step === "where" && (
          <Card title={found ? "We found your job search" : "Where should JobDesk keep your data?"}
            text={found ? "JobDesk will use your existing folder. Nothing in it moves." : "Your resume, the jobs you check and your tailored resumes are saved here. You can pick another folder, for example one that syncs to OneDrive."}>
            <div className="input" style={{ display: "flex", alignItems: "center", gap: 8, overflowWrap: "anywhere" }}><Icon name="folder" size="sm" />{home || "…"}</div>
            {existing && home === existing.dir && <p className="small" style={{ marginTop: 8 }}>Profiles in it: {existing.names.join(", ")}.</p>}
            {existing && home !== existing.dir && (
              <p className="small" role="alert" style={{ marginTop: 8, color: "var(--warn)" }}>
                This folder doesn't have your profiles. They are in {existing.dir} ({existing.names.join(", ")}).{" "}
                <button className="link-btn" onClick={() => { setHome(existing.dir); setFound(existing.dir); }}>Use that folder</button>
              </p>
            )}
            <div className="row" style={{ gap: 8, marginTop: 14 }}>
              <button className="btn primary pill big" disabled={!home || busy} onClick={() => useFolder(home)}>{busy ? "One moment…" : "Continue"}<span className="arr"><Icon name="arrow" size="sm" /></span></button>
              <button className="btn ghost" onClick={pick}>Choose another folder</button>
            </div>
          </Card>
        )}

        {(step === "resume" || step === "you" || step === "jobs") && <About home={home} page={step} onPage={setStep} onDone={(id, resume) => { setNewId(id); setGiven(resume); setStep("ai"); }} />}

        {step === "ai" && (
          <Card title="Choose the AI that does the work" text="Job Desk uses an AI assistant on this computer to read job postings, score them and write resumes. It runs on your own account with its maker. Pick one. You can change it later in Settings.">
            <AiChoice person={newId ?? people.find((p) => p.id === person)?.id ?? people[0]?.id ?? person} tools={tools} onReady={setReady} />
            {ready && newId && given && <Tidy person={newId} given={given} />}
            <div className="row" style={{ gap: 8, marginTop: 16 }}>
              <button className={`btn pill big${ready ? " primary" : ""}`} onClick={() => setStep("latex")}>{ready ? "Continue" : "Skip for now"}<span className="arr"><Icon name="arrow" size="sm" /></span></button>
              <button className="btn ghost" onClick={recheck}><Icon name="refresh" size="sm" />Check again</button>
            </div>
            {!ready && <p className="small" style={{ marginTop: 10 }}>Without one you can still find jobs and keep track of them. Scores, resumes and letters need it.</p>}
          </Card>
        )}

        {step === "latex" && (
          <Card title="LaTeX resumes (optional)" text="For resumes in the Overleaf style, made on this computer. Everything else works without it.">
            <Check ok={!!tools?.pdflatex} optional title={latexApp} detail={!tools ? "Checking…" : tools.pdflatex ? "Installed." : "Not installed. Free, about 5 minutes."} more={tools && !tools.pdflatex && <ByHand kind="install-latex" />}>
              {tools && !tools.pdflatex && <button className="btn" onClick={() => openSetup("install-latex")}>Install</button>}
            </Check>
            {tools && !tools.browser && (
              <div style={{ marginTop: 12 }}>
                <Check ok={false} title="A browser for PDFs" detail="JobDesk prints resumes with Chrome, Edge, Brave or Chromium, and none was found. Install one, then check again.">
                  <button className="btn" onClick={() => openUrl("https://www.google.com/chrome/")}>Get Chrome</button>
                </Check>
              </div>
            )}
            <div className="row" style={{ gap: 8, marginTop: 16 }}>
              <button className="btn primary pill big" onClick={() => setStep("tour")}>Continue<span className="arr"><Icon name="arrow" size="sm" /></span></button>
              {tools && (!tools.pdflatex || !tools.browser) && <button className="btn ghost" onClick={recheck}><Icon name="refresh" size="sm" />Check again</button>}
            </div>
          </Card>
        )}

        {step === "tour" && (
          <Card title="How Job Desk works" text="Four steps, over and over. You decide at each one.">
            <ul className="tour">
              {([["find", "Find a job", "Paste a link on Home, or let Find jobs read company career pages for you."],
                ["star", "Check the fit", "Choose Check fit. After 2 to 4 minutes you get a score out of 5 and a report on what matches and what is missing."],
                ["doc", "Make a resume for it", "Pick a template. The AI rewords your own resume for that job and adds nothing. Read it before you use it."],
                ["send", "Apply and keep track", "Press Submit yourself, then mark the job as applied. Job Desk remembers which resume went where and when to follow up."]] as const).map(([icon, title, text]) => (
                <li key={title}><div className="badge b-brand"><Icon name={icon} size="sm" /></div><div><b>{title}</b><div className="small">{text}</div></div></li>
              ))}
            </ul>
            <p className="small">Stuck? The <b>?</b> at the top opens Help at any time.</p>
            <button className="btn primary pill big" onClick={finish}>Start using Job Desk<span className="arr"><Icon name="arrow" size="sm" /></span></button>
          </Card>
        )}

        {err && <div className="small" style={{ color: "var(--bad)", marginTop: 12 }}>{err}</div>}
        <p className="small" style={{ marginTop: 18 }}>You can change any of this later in Settings.</p>
      </div>
    </div>
  );
}

// Guess country and currency from the computer's time zone; the person can change them.
const TZ = Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";
const GUESS: [RegExp, string, string][] = [
  [/Calcutta|Kolkata/, "India", "INR"], [/^America\/(New_York|Chicago|Denver|Los_Angeles|Phoenix|Detroit)/, "United States", "USD"],
  [/^Europe\/London/, "United Kingdom", "GBP"], [/^Europe\/Berlin/, "Germany", "EUR"], [/^Asia\/Singapore/, "Singapore", "SGD"],
  [/^Asia\/Dubai/, "United Arab Emirates", "AED"], [/^America\/Toronto/, "Canada", "CAD"], [/^Australia\//, "Australia", "AUD"],
];
const [, COUNTRY, CURRENCY] = GUESS.find(([r]) => r.test(TZ)) ?? [null, "", ""];

const TYPES: [string, string][] = [["internship", "Internships"], ["full_time", "Full-time jobs"], ["part_time", "Part-time"], ["contract", "Contract"]];
/** The resume someone gave, for the AI to put in order once there is one. */
type Given = { name: string; text: string };

/** Three pages of one form: their resume, who they are, then the jobs they want. */
type AboutPage = "resume" | "you" | "jobs";
function About({ home, page, onPage, onDone }: { home: string; page: AboutPage; onPage: (p: AboutPage) => void; onDone: (id: string, resume: Given | null) => void }) {
  const [f, setF] = useState({ name: "", email: "", city: "", country: COUNTRY, salary: "", currency: CURRENCY, cv: "" });
  const [roles, setRoles] = useState<string[]>([]);
  const [types, setTypes] = useState<string[]>([]);
  const [file, setFile] = useState<ResumeText | null>(null);
  const [reading, setReading] = useState(false);
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => setF((x) => ({ ...x, [k]: e.target.value }));
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  // The folder made for them. A second try, after a problem, goes on in the same one.
  const [made, setMade] = useState("");
  const you = useForm(f, {
    name: [rules.required("your full name"), rules.name(), rules.max(80)],
    email: [rules.required("your email"), rules.email(), rules.max(120)],
    city: [rules.max(60)],
    country: [rules.required("your country"), rules.min(2, "Write the country's name."), rules.max(60)],
  });
  const paper = useForm({ cv: f.cv }, { cv: [(v) => !file && !v.trim() && "Choose a file, or paste your resume.", (v) => !file && v.trim().length < 150 && "This looks too short to be a resume. Paste the whole thing.", rules.max(60000)] });
  const jobs = useForm({ roles: roles.join(", "), salary: f.salary, currency: f.currency }, {
    roles: [(v) => !v && "Pick at least one job, or write your own.", rules.list("jobs", MOST_ROLES)],
    salary: [rules.salary(), rules.max(60)],
    currency: [rules.currency()],
  });
  // Their name and email are on the resume already: the next page starts with them.
  const know = (words: string) => { const who = whoseResume(words); setF((x) => ({ ...x, name: x.name || who.name, email: x.email || who.email })); };
  const choose = async () => {
    setErr("");
    const p = await pickResume();
    if (!p) return;
    setReading(true);
    try { const r = await readResume("", p); setFile(r); know(r.words); onPage("you"); } catch (e) { setErr(plainError(e) ?? "Could not read that file."); }
    finally { setReading(false); }
  };
  const create = async () => {
    setBusy(true); setErr("");
    try {
      const clean = { ...f, name: f.name.trim(), email: f.email.trim(), currency: f.currency.trim().toUpperCase() };
      let id = made;
      if (!id) {
        const taken = new Set((await invoke<Person[]>("list_people", { root: home })).map((p) => p.id));
        id = slug(clean.name); for (let i = 2; taken.has(id); i++) id = `${slug(clean.name)}-${i}`;
        await invoke("create_person", { root: home, id });
        setMade(id);
      }
      const resume = file, cv = resume ? resume.words : clean.cv;
      await latexNow(id, { action: "new-person", ...clean, cv, roles, titleWords: soughtWords(roles, types), jobTypes: types, timezone: TZ });
      // A LaTeX resume is their main resume too. Without LaTeX here yet, its code is kept for later.
      if (resume?.kind === "latex") mainFromFile(id, resume.text).catch((e) => console.info("Main resume not made yet:", e));
      onDone(id, resume?.kind === "markdown" ? null : resume ? { name: resume.name, text: resume.text } : cv.trim() ? { name: "the text you pasted", text: cv } : null);
    } catch (e) { setErr(plainError(e) ?? "Could not create your profile."); }
    finally { setBusy(false); }
  };
  if (page === "resume") return (
    <Card title="First, your resume" text="Every score compares a job with it, and tailored resumes are made from it. JobDesk may reword it for a job, but never adds to it.">
      <form className="stack" style={{ gap: 12 }} noValidate onSubmit={(e) => { e.preventDefault(); paper.submit(() => { know(file?.words ?? f.cv); onPage("you"); })(); }}>
        <div className="row" style={{ gap: 10, flexWrap: "wrap" }}>
          <button type="button" className={`btn pill big${file ? "" : " primary"}`} disabled={reading} onClick={choose}><Icon name="upload" size="sm" />{reading ? "Reading the file…" : file ? "Choose another file" : "Choose your resume"}</button>
          {file ? <><span className="small" style={{ overflowWrap: "anywhere" }}>{file.name}</span><button type="button" className="link-btn" onClick={() => setFile(null)}>Remove</button></> : <span className="small">PDF, Word or LaTeX (.tex). It stays on this computer.</span>}
        </div>
        {!file && <Field label="Or paste it here" error={paper.error("cv")}><textarea className="input" rows={6} value={f.cv} onChange={set("cv")} {...paper.bind("cv")} /></Field>}
        {err && <div className="small" role="alert" style={{ color: "var(--bad)" }}>{err}</div>}
        <div className="row" style={{ gap: 10 }}>
          <button type="submit" className={`btn pill big${file || f.cv.trim() ? " primary" : ""}`} disabled={reading}>Continue<span className="arr"><Icon name="arrow" size="sm" /></span></button>
          <button type="button" className="btn ghost" disabled={reading} onClick={() => { setFile(null); setF((x) => ({ ...x, cv: "" })); onPage("you"); }}>I don't have one yet</button>
        </div>
      </form>
    </Card>
  );
  if (page === "you") return (
    <Card title="About you" text={file || f.cv.trim() ? "Taken from your resume where it could be. Check it, and fill in the rest." : "This goes on the resumes JobDesk makes for you."}>
      <form className="stack" style={{ gap: 12 }} noValidate onSubmit={(e) => { e.preventDefault(); you.submit(() => onPage("jobs"))(); }}>
        <div className="row" style={{ gap: 10, alignItems: "flex-start" }}>
          <Field label="Full name" required error={you.error("name")}><input className="input" autoComplete="name" placeholder="As it goes on your resume" value={f.name} onChange={set("name")} {...you.bind("name")} /></Field>
          <Field label="Email" required error={you.error("email")}><input className="input" type="email" autoComplete="email" placeholder="name@example.com" value={f.email} onChange={set("email")} {...you.bind("email")} /></Field>
        </div>
        <div className="row" style={{ gap: 10, alignItems: "flex-start" }}>
          <Field label="City" error={you.error("city")}><input className="input" autoComplete="address-level2" value={f.city} onChange={set("city")} {...you.bind("city")} /></Field>
          <Field label="Country" required error={you.error("country")}><input className="input" autoComplete="country-name" value={f.country} onChange={set("country")} {...you.bind("country")} /></Field>
        </div>
        <div className="row" style={{ gap: 10 }}>
          <button type="submit" className="btn primary pill big">Continue<span className="arr"><Icon name="arrow" size="sm" /></span></button>
          <button type="button" className="btn ghost" onClick={() => onPage("resume")}>Back</button>
          <FormNote form={you} />
          {!you.tried && <span className="small"><span style={{ color: "var(--bad)" }}>*</span> needed</span>}
        </div>
      </form>
    </Card>
  );
  return (
    <Card title="What jobs are you looking for?" text="Pick from the list, or write your own. Searches look for these, and you can change them any time in My profile.">
      <form className="stack" style={{ gap: 14 }} noValidate onSubmit={(e) => { e.preventDefault(); jobs.submit(create)(); }}>
        <Field error={jobs.error("roles")}><RolePicker open value={roles} onChange={setRoles} /></Field>
        <div>
          <span className="fld-label">Type of work</span>
          <div className="pf-checks">{TYPES.map(([k, l]) => <label key={k}><input type="checkbox" checked={types.includes(k)} onChange={() => setTypes(types.includes(k) ? types.filter((x) => x !== k) : [...types, k])} />{l}</label>)}</div>
          <span className="fld-hint">Tick none to see every kind.</span>
        </div>
        <div className="row" style={{ gap: 10, alignItems: "flex-start" }}>
          <Field label="Salary you want" error={jobs.error("salary")} hint="Optional, for example 6-8 LPA"><input className="input" value={f.salary} onChange={set("salary")} {...jobs.bind("salary")} /></Field>
          <Field label="Currency" error={jobs.error("currency")} style={{ maxWidth: 140 }}><input className="input" maxLength={3} value={f.currency} onChange={set("currency")} {...jobs.bind("currency")} /></Field>
        </div>
        {err && <div className="small" role="alert" style={{ color: "var(--bad)" }}>{err}</div>}
        <div className="row" style={{ gap: 10 }}>
          <button type="submit" className="btn primary pill big" disabled={busy}>{busy ? "Setting up… under a minute" : "Create my profile"}<span className="arr"><Icon name="arrow" size="sm" /></span></button>
          <button type="button" className="btn ghost" disabled={busy} onClick={() => onPage("you")}>Back</button>
          <FormNote form={jobs} />
        </div>
      </form>
    </Card>
  );
}

/** The resume they gave is saved as it was. The AI can now put it in order, and they see what changes first. */
function Tidy({ person, given }: { person: string; given: Given }) {
  const [now, setNow] = useState<{ cv: string; base: CvBase } | null>(null);
  const [done, setDone] = useState(false);
  const [err, setErr] = useState("");
  const start = () => { setErr(""); readCv(person).then((r) => setNow({ cv: r.content, base: r.base }), (e) => setErr(plainError(e) ?? "Your resume could not be opened.")); };
  return (
    <div className="card" style={{ marginTop: 14, background: "var(--subtle)" }}>
      <div className="setting">
        <div><b>{done ? "Your resume is in order" : "Let the AI put your resume in order"}</b>
          <span className="small">{done ? "You can change it any time in My profile." : `${given.name[0].toUpperCase()}${given.name.slice(1)} is saved as it is. Sorted into sections, scores and tailored resumes come out better. It takes about a minute, adds nothing, and you check it first.`}</span></div>
        {!done && <button className="btn" onClick={start}><Icon name="zap" size="sm" />Put it in order</button>}
      </div>
      {err && <p className="small" role="alert" style={{ color: "var(--bad)" }}>{err}</p>}
      <ImportResumeDialog open={!!now} onClose={() => setNow(null)} person={person} cv={now?.cv ?? ""} base={now?.base ?? { exists: true, hash: "" }} given={given} onSaved={() => setDone(true)} />
    </div>
  );
}

function Card({ title, text, children }: { title: string; text: string; children: ReactNode }) {
  return <div className="card fade-in"><h2 style={{ marginTop: 0 }}>{title}</h2><p className="small" style={{ marginTop: -4, marginBottom: 14 }}>{text}</p>{children}</div>;
}

function Check({ ok, optional, title, detail, more, children }: { ok: boolean; optional?: boolean; title: string; detail: string; more?: ReactNode; children?: ReactNode }) {
  return (
    <div className="row" style={{ alignItems: "flex-start", gap: 12 }}>
      <div className={`badge ${ok ? "b-ok" : optional ? "b-star" : "b-warn"}`} style={{ width: 32, height: 32, margin: 0 }}><Icon name={ok ? "check" : optional ? "bulb" : "alert"} size="sm" /></div>
      <div style={{ flex: 1, minWidth: 0 }}><b>{title}</b><div className="small" style={{ overflowWrap: "anywhere" }}>{detail}</div>{more}</div>
      {children}
    </div>
  );
}
