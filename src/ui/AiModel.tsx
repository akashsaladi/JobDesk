// Which model each installed AI assistant uses, and how much effort it puts in. Every one
// keeps its own choice, so all of them can be set without switching the one in use.
// Used in Settings on the computer, and on a phone for the computer's assistants.
import { useEffect, useId, useRef, useState } from "react";
import { latexNow } from "../engine";
import { isPhone } from "../os";
import { Icon } from "../icons";
import { rules, useForm } from "./form";
import { plainError } from "./notify";
import "./ai-model.css";

/** `efforts`: the levels it takes. `effort`: the one it has by itself. */
type Model = { id: string; name: string; note?: string; efforts: string[]; effort: string | null };
/** null means automatic. */
type Choice = { model: string | null; effort: string | null };
type Models = { models: Model[]; efforts: string[]; chosen: Choice; auto?: string; canType: boolean; problem?: string };
type Said = { kind: "" | "busy" | "ok" | "bad"; text: string };

const NONE: Models = { models: [], efforts: [], chosen: { model: null, effort: null }, canType: false };
const QUIET: Said = { kind: "", text: "" };
/** The option that opens the box for a name of their own. No model is called this. */
const TYPE = "?type";
const LEVELS: Record<string, string> = { xhigh: "Extra high" };
const level = (e: string) => LEVELS[e] ?? e.charAt(0).toUpperCase() + e.slice(1);
const sentence = (s: string) => `${s.trim().replace(/[.\s]+$/, "")}.`;
const nameOf = (l: Models | null, id: string) => l?.models.find((m) => m.id === id)?.name ?? id;
const levelsOf = (l: Models, id: string | null) => (id ? l.models.find((m) => m.id === id)?.efforts : undefined) ?? l.efforts;

/** One row for each installed assistant. `off`: the computer can't be reached (phone only). */
export function AiModels({ person, clis, inUse, off = false }: { person: string; clis: { id: string; name: string }[]; inUse: string; off?: boolean }) {
  const id = useId();
  const [open, setOpen] = useState<string | null>(inUse);
  const [read, setRead] = useState<string[]>([]);
  // Switching to another assistant opens its row.
  useEffect(() => setOpen(inUse), [inUse]);
  // One list at a time, the assistant in use first: asking can start its program, which is slow.
  const next = [inUse, ...clis.map((c) => c.id)].find((x) => !read.includes(x) && clis.some((c) => c.id === x));

  return (
    <section className="aim" aria-labelledby={id}>
      <b id={id}>Model and effort</b>
      <p className="small">Each assistant keeps its own choice, so you can set all of them here. With a higher effort it thinks longer. The work can be better, and it uses more of your plan.{isPhone && " This is saved on your computer, and counts for work you start there too."}</p>
      {off && <p className="small">Your computer isn't reachable now, so this can't be changed.</p>}
      {!clis.some((c) => c.id === inUse) && <p className="small">None of these is in use yet. Choose one above.</p>}
      <div className="aim-list">
        {clis.map((c) => (
          <Assistant key={c.id} person={person} cli={c.id} name={c.name} used={c.id === inUse} off={off} open={open === c.id} go={open === c.id || next === c.id}
            onOpen={() => setOpen((o) => (o === c.id ? null : c.id))} onRead={() => setRead((r) => (r.includes(c.id) ? r : [...r, c.id]))} />
        ))}
      </div>
    </section>
  );
}

/** `go`: it may read its list now. */
function Assistant({ person, cli, name, used, off, open, go, onOpen, onRead }: { person: string; cli: string; name: string; used: boolean; off: boolean; open: boolean; go: boolean; onOpen: () => void; onRead: () => void }) {
  const id = useId();
  const [list, setList] = useState<Models | null>(null);
  const [pick, setPick] = useState<Choice | null>(null);
  const [busy, setBusy] = useState(false);
  // Why the list could not be read. "" when nobody knows.
  const [err, setErr] = useState<string | null>(null);
  const [said, setSaid] = useState<Said>(QUIET);
  const [typing, setTyping] = useState(false);
  const [typed, setTyped] = useState("");
  const form = useForm({ typed }, { typed: [rules.required("a model name"), rules.max(120)] });
  const alive = useRef(true);
  const asked = useRef(false);
  // What the engine has, what it should get next, and how often something was chosen here.
  const kept = useRef<Choice | null>(null);
  const want = useRef<{ next: Choice; note: string } | null>(null);
  const sending = useRef(false);
  const changes = useRef(0);

  const look = async (refresh = false) => {
    const before = changes.current;
    setBusy(true);
    setSaid(QUIET);
    try {
      const l: Models = { ...NONE, ...(await latexNow<Partial<Models> | null>(person, { action: "ai-models", cli, ...(refresh ? { refresh } : {}) })) };
      if (!alive.current) return;
      setList(l);
      setErr(null);
      // Something chosen while it was looking is newer than this answer.
      if (changes.current === before) { kept.current = l.chosen; setPick(l.chosen); if (refresh && !l.problem) setSaid({ kind: "ok", text: "This is the newest list." }); }
    } catch (e) {
      if (!alive.current) return;
      if (list) setSaid({ kind: "bad", text: `The list could not be read again, so this is the one from before. ${plainError(e) ?? ""}`.trim() });
      else setErr(plainError(e) ?? "");
    } finally {
      if (alive.current) setBusy(false);
      onRead();
    }
  };
  useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);
  useEffect(() => { if (go && !asked.current) { asked.current = true; look(); } }, [go]); // eslint-disable-line react-hooks/exhaustive-deps

  /** Saves at once. While one is being saved, only the newest of the others follows. */
  const choose = async (next: Choice, note = "") => {
    changes.current++;
    setPick(next);
    setSaid({ kind: "busy", text: "Saving…" });
    want.current = { next, note };
    if (sending.current) return;
    sending.current = true;
    try {
      while (want.current) {
        const w: { next: Choice; note: string } = want.current;
        want.current = null;
        const r = await latexNow<{ chosen?: Choice } | null>(person, { action: "ai-choose", cli, ...w.next });
        kept.current = r?.chosen ?? w.next;
        if (!want.current) { setPick(kept.current); setSaid({ kind: "ok", text: `Saved.${w.note}` }); }
      }
    } catch (e) {
      want.current = null;
      setPick(kept.current);
      setSaid({ kind: "bad", text: `That could not be saved, so the last choice still counts. ${plainError(e) ?? ""}`.trim() });
    } finally { sending.current = false; }
  };

  const pickModel = (model: string | null) => {
    setTyping(false); setTyped(""); form.reset();
    const effort = pick?.effort ?? null;
    // With no levels at all the list was not read, so nothing says the level is wrong.
    const drop = !!effort && !!list && (list.models.length > 0 || list.efforts.length > 0) && !levelsOf(list, model).includes(effort);
    choose({ model, effort: drop ? null : effort }, drop ? ` ${model ? nameOf(list, model) : "Automatic"} doesn't take ${level(effort ?? "").toLowerCase()} effort, so effort is automatic again.` : "");
  };

  const now = pick ? [pick.model ? nameOf(list, pick.model) : "Automatic", pick.effort && `${level(pick.effort).toLowerCase()} effort`].filter(Boolean).join(", ") : busy ? "Checking…" : err !== null ? "Could not be read" : "";
  const lookAgain = (
    <button type="button" className="btn ghost" aria-label={`${busy ? "Looking" : "Look again"} for the models of ${name}`} disabled={busy || off} onClick={() => look(true)}>
      <Icon name={busy ? "loader" : "refresh"} size="sm" className={busy ? "spin" : ""} />{busy ? "Looking…" : "Look again"}
    </button>
  );
  const status = <span className={`aim-said small${said.kind === "bad" ? " bad" : ""}`} role="status">{said.kind === "ok" && <Icon name="check" size="sm" />}<span>{said.text}</span></span>;

  const body = () => {
    if (!list || !pick) {
      if (err === null) return <p className="aim-wait small" role="status"><Icon name="loader" size="sm" className="spin" />Asking {name} which models it has. This can take a few seconds.</p>;
      return <>
        <p className="aim-note small" role="alert"><Icon name="alert" size="sm" /><span>The models of {name} could not be read. {err && `${sentence(err)} `}What you chose before still counts. You can look again, or set it to Automatic.</span></p>
        <div className="aim-foot">{status}<button type="button" className="btn" disabled={off} onClick={() => choose({ model: null, effort: null })}>Use Automatic</button>{lookAgain}</div>
      </>;
    }
    const model = pick.model ? list.models.find((m) => m.id === pick.model) : undefined;
    const levels = levelsOf(list, pick.model);
    const problem = list.problem && <p className="aim-note small"><Icon name="alert" size="sm" /><span>{sentence(list.problem)} You can leave it on Automatic, or look again.</span></p>;
    // An assistant that offers nothing to choose.
    if (!list.models.length && !list.efforts.length && !list.canType && !list.problem && !pick.model && !pick.effort) {
      return <><p className="aim-note small">{name} doesn't let Job Desk choose a model. It uses the one in its own settings.</p><div className="aim-foot">{status}{lookAgain}</div></>;
    }
    const auto = list.auto?.trim();
    const hint = !pick.model ? auto && (/^automatic/i.test(auto) ? sentence(auto) : `Automatic now means: ${sentence(auto)}`)
      : !model && `${name} doesn't have this name in its list. If work stops with an error, go back to Automatic.`;
    return <>
      {problem}
      <div className="aim-fields">
        <div className="fld">
          <label className="fld-label" htmlFor={`${id}-model`}>Model</label>
          <select id={`${id}-model`} className="input" disabled={off} aria-describedby={hint && !typing ? `${id}-hint` : undefined} value={typing ? TYPE : pick.model ?? ""} onChange={(e) => (e.target.value === TYPE ? setTyping(true) : pickModel(e.target.value || null))}>
            <option value="">Automatic</option>
            {list.models.map((m) => <option key={m.id} value={m.id}>{m.name}{m.note && `: ${m.note}`}</option>)}
            {pick.model && !model && <option value={pick.model}>{pick.model}</option>}
            {list.canType && <option value={TYPE}>Type another name…</option>}
          </select>
          {typing && <form className="row aim-type" onSubmit={(e) => { e.preventDefault(); form.submit(() => pickModel(typed.trim()))(); }}>
            <div className="fld">
              <input {...form.bind("typed")} className="input" aria-label={`Model name for ${name}`} aria-describedby={`${id}-typed`} disabled={off} placeholder="Model name" autoCapitalize="off" autoCorrect="off" spellCheck={false} value={typed} onChange={(e) => setTyped(e.target.value)} />
              <span id={`${id}-typed`} className={form.error("typed") ? "fld-err" : "fld-hint"}>{form.error("typed") ?? `Write it the way ${name} writes it.`}</span>
            </div>
            <button className="btn" disabled={off}>Use it</button>
          </form>}
          {hint && !typing && <span id={`${id}-hint`} className="fld-hint">{hint}</span>}
        </div>
        <div className="fld">
          {levels.length || pick.effort ? <>
            <label className="fld-label" htmlFor={`${id}-effort`}>Effort</label>
            <select id={`${id}-effort`} className="input" disabled={off} value={pick.effort ?? ""} onChange={(e) => choose({ model: pick.model, effort: e.target.value || null })}>
              <option value="">Automatic{model?.effort && ` (${level(model.effort).toLowerCase()})`}</option>
              {levels.map((e) => <option key={e} value={e}>{level(e)}</option>)}
              {pick.effort && !levels.includes(pick.effort) && <option value={pick.effort}>{level(pick.effort)}</option>}
            </select>
          </> : <><span className="fld-label">Effort</span><span className="fld-hint">{model ? "This model has no effort to choose." : "There is no effort to choose here."}</span></>}
        </div>
      </div>
      <div className="aim-foot">{status}{lookAgain}</div>
    </>;
  };

  return (
    <div className="aim-row" role="group" aria-label={name}>
      <button type="button" className="aim-head" aria-expanded={open} aria-controls={open ? `${id}-body` : undefined} onClick={onOpen}>
        <b>{name}</b>
        {used && <span className="chip c-applied">In use</span>}
        <span className="aim-now small">{now}</span>
        <Icon name="down" size="sm" />
      </button>
      {open && <div className="aim-body" id={`${id}-body`}>{body()}</div>}
    </div>
  );
}
