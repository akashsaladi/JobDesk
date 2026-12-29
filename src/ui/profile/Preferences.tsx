// Job preferences: what career-ops reads when it checks a job and searches for them.
// Kinds of job, pay, notice period and the India market go in config/profile.yml;
// title words, places, workplace and job type are the search filters in portals.yml.
import { useEffect, useMemo, useState } from "react";
import { Field, FormNote, rules, useForm } from "../form";
import { notify, fail, plainError } from "../notify";
import { Skeleton } from "../bits";
import { RolePicker } from "../RolePicker";
import { wordsAfter } from "../../roles";
import { soughtWords } from "../../field";
import { setWants } from "../../my-field";
import { readPrefs, savePrefs, type Prefs } from "./api";

const WORKPLACE: [string, string][] = [["remote", "Remote"], ["hybrid", "Hybrid"], ["onsite", "On-site"]];
const TYPES: [string, string][] = [["internship", "Internships"], ["full_time", "Full-time jobs"], ["part_time", "Part-time"], ["contract", "Contract"]];

const listText = (l: string[]) => l.join(", ");
const toList = (s: string) => s.split(/[,;\n]/).map((x) => x.trim()).filter(Boolean);
const num = (s: string) => (s.trim() === "" ? null : Number(s.replace(/,/g, "")));
const trim = (n: number) => String(+n.toFixed(2));

/** "₹6,00,000" or "₹1.2 crore": how an Indian amount reads. */
export function rupees(n: number) {
  if (n >= 1e7) return `₹${trim(n / 1e7)} crore`;
  return "₹" + Math.round(n).toLocaleString("en-IN");
}

type Form = {
  roles: string; titleWords: string; places: string; flexibility: string;
  currency: string; unit: "year" | "month"; payMin: string; payMax: string; minimum: string; notice: string;
};

// Amounts as the person types them: lakh a year for INR, else the plain amount; a month when chosen.
function fromPrefs(p: Prefs): Form {
  const unit = p.payMonth ? "month" : "year";
  const show = (n: number | null) => (n == null ? "" : unit === "month" ? String(Math.round(n / 12)) : p.currency === "INR" || !p.currency ? trim(n / 1e5) : String(n));
  return {
    roles: listText(p.roles), titleWords: listText(p.titleWords), places: listText(p.places), flexibility: p.flexibility,
    currency: p.currency, unit, payMin: show(p.payMin), payMax: show(p.payMax), minimum: show(p.minimum),
    notice: p.noticeDays == null ? "" : String(p.noticeDays),
  };
}

export function Preferences({ person }: { person: string }) {
  const [prefs, setPrefs] = useState<Prefs | null>(null);
  const [f, setF] = useState<Form | null>(null);
  const [start, setStart] = useState<Form | null>(null);
  const [workplace, setWorkplace] = useState<string[]>([]);
  const [types, setTypes] = useState<string[]>([]);
  const [skipLow, setSkipLow] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");

  const load = (p: Prefs) => {
    const x = fromPrefs(p);
    setPrefs(p); setF(x); setStart(x); setWorkplace(p.workplace); setTypes(p.jobTypes); setSkipLow(p.skipLowPay);
  };
  useEffect(() => { setPrefs(null); readPrefs(person).then(load).catch((e) => { setErr(plainError(e) ?? "Could not read your preferences."); }); }, [person]);

  const v = f ?? fromPrefs({ roles: [], titleWords: [], places: [], workplace: [], jobTypes: [], currency: "", payMin: null, payMax: null, payMonth: false, payText: "", minimum: null, minimumText: "", skipLowPay: false, flexibility: "", noticeDays: null, markets: [], india: false, indiaAvailable: false });
  const lakhs = (v.currency || "INR") === "INR" && v.unit === "year";
  const money = /^\d+(\.\d+)?$/;
  const form = useForm(v as unknown as Record<keyof Form, string>, {
    roles: [rules.required("at least one kind of job"), rules.list("kinds of job", 12), rules.max(600)],
    titleWords: [rules.list("title words", 80), rules.max(2000)],
    places: [rules.list("places", 40), rules.max(1500)],
    currency: [rules.currency()],
    payMin: [rules.pattern(money, lakhs ? "Write the amount in lakh, like 6 or 4.5." : "Write a number, without commas or symbols.")],
    payMax: [rules.pattern(money, "Write a number, or leave it empty."), (s) => !!s && !!v.payMin && Number(s) < Number(v.payMin) && "The top of the range should be at least the bottom."],
    minimum: [rules.pattern(money, "Write a number, or leave it empty.")],
    notice: [rules.pattern(/^\d{1,3}$/, "Write a number of days, like 0, 30 or 60.")],
    flexibility: [rules.max(200)],
  });
  // What to look for in job titles follows the jobs. Words the person added themselves stay.
  const follow = (roles: string[], kinds: string[]) => setF((x) => (x ? { ...x, roles: listText(roles), titleWords: listText(wordsAfter(toList(x.titleWords), soughtWords(toList(x.roles), types), soughtWords(roles, kinds))) } : x));
  const setRoles = (roles: string[]) => follow(roles, types);
  const setKinds = (kinds: string[]) => { follow(toList(v.roles), kinds); setTypes(kinds); };
  const set = (k: keyof Form) => (e: { target: { value: string } }) => setF((x) => (x ? { ...x, [k]: e.target.value } : x));
  const amount = (s: string) => { const n = num(s); return n == null || !Number.isFinite(n) ? null : lakhs ? n * 1e5 : n; };
  const said = (s: string) => {
    const n = amount(s);
    if (n == null) return null;
    const cur = v.currency || "INR";
    return cur === "INR" ? `${rupees(n)} ${v.unit === "month" ? "a month" : "a year"}` : `${n.toLocaleString()} ${cur} ${v.unit === "month" ? "a month" : "a year"}`;
  };

  const changes = useMemo(() => {
    if (!prefs || !f || !start) return {};
    const c: Partial<Record<string, unknown>> = {};
    if (f.roles !== start.roles) c.roles = toList(f.roles);
    if (f.titleWords !== start.titleWords) c.titleWords = toList(f.titleWords);
    if (f.places !== start.places) c.places = toList(f.places);
    if (f.flexibility !== start.flexibility) c.flexibility = f.flexibility;
    if (f.currency !== start.currency) c.currency = f.currency;
    if (f.payMin !== start.payMin || f.payMax !== start.payMax || f.unit !== start.unit || f.currency !== start.currency) {
      c.payMonth = f.unit === "month"; c.payMin = amount(f.payMin); c.payMax = amount(f.payMax);
    }
    if (f.minimum !== start.minimum || f.unit !== start.unit || f.currency !== start.currency) { c.payMonth = f.unit === "month"; c.minimum = amount(f.minimum); }
    if (f.notice !== start.notice && f.notice.trim()) c.noticeDays = Number(f.notice);
    if (listText(workplace) !== listText(prefs.workplace)) c.workplace = workplace;
    if (listText(types) !== listText(prefs.jobTypes)) c.jobTypes = types;
    if (skipLow !== prefs.skipLowPay) { c.skipLowPay = skipLow; c.minimum ??= amount(f.minimum); c.payMonth = f.unit === "month"; }
    return c;
  }, [prefs, f, start, workplace, types, skipLow]); // eslint-disable-line react-hooks/exhaustive-deps
  const dirty = Object.keys(changes).length > 0;

  const save = async () => {
    setBusy(true); setErr("");
    try {
      const r = await savePrefs(person, changes as Partial<Prefs>);
      load(r.prefs); setWants(person, r.prefs);
      notify({ type: "ok", title: "Saved your job preferences", desc: r.written.length ? `Changed ${r.written.join(" and ")}. A backup of the old files was kept.` : "Nothing needed changing.", dur: 6000 });
    } catch (e) { setErr(plainError(e) ?? "Could not save."); }
    finally { setBusy(false); }
  };
  const india = async (on: boolean) => {
    if (!prefs) return;
    try {
      const r = await savePrefs(person, { india: on, ...(on && !prefs.currency ? { currency: "INR" } : {}) });
      // Only the market (and an empty currency) changed: keep what is being typed.
      setPrefs(r.prefs);
      if (on && !prefs.currency) setF((x) => (x ? { ...x, currency: "INR" } : x));
      notify({ type: "ok", title: on ? "India job market is on" : "India job market is off", desc: on ? "Fit checks and application answers now use Indian terms: CTC in lakh, notice period, batch and CGPA cut-offs." : "Fit checks use the general rules again.", dur: 6000 });
    } catch (e) { fail("Could not change the job market", e); }
  };
  const toggle = (list: string[], setList: (l: string[]) => void, k: string) => setList(list.includes(k) ? list.filter((x) => x !== k) : [...list, k]);

  if (!prefs || !f) return err ? <div className="card"><p className="small" style={{ color: "var(--bad)" }}>{err}</p></div> : <Skeleton rows={6} />;
  const otherMarkets = prefs.markets.filter((m) => m !== "modes/in" && m !== "modes");

  return (
    <div className="stack" style={{ gap: 16 }}>
      {prefs.indiaAvailable && (
        <div className="card">
          <div className="setting">
            <div><b>Job market: India</b>
              <span className="small">Fit checks and application answers use Indian terms and rules: CTC in lakh per year (LPA), notice period and buyout, batch, CGPA and backlog cut-offs, bonds and service agreements.{otherMarkets.length ? ` Your other market (${otherMarkets.join(", ")}) stays on too.` : ""}</span></div>
            <button className={`toggle${prefs.india ? "" : " off"}`} aria-pressed={prefs.india} aria-label="Job market: India" onClick={() => india(!prefs.india)} />
          </div>
        </div>
      )}

      <form className="card stack" style={{ gap: 14 }} noValidate onSubmit={(e) => { e.preventDefault(); form.submit(save)(); }}>
        <h2 style={{ margin: 0 }}>What you're looking for</h2>
        <Field label="Jobs you want" required error={form.error("roles")} hint="Searches look for these, and fit checks compare every job with them. Change them any time.">
          <RolePicker value={toList(f.roles)} onChange={setRoles} /></Field>
        <Field label="Words to look for in job titles" error={form.error("titleWords")}
          hint={<>These follow the jobs above. A search only keeps a job whose title has one of them, and you can add your own. <button type="button" className="link-btn" onClick={() => setF({ ...f, titleWords: listText(soughtWords(toList(f.roles), types)) })}>Start again from my jobs</button></>}>
          <input className="input" value={f.titleWords} onChange={set("titleWords")} {...form.bind("titleWords")} /></Field>

        <div className="pf-cols">
          <div>
            <span className="fld-label">Type of work</span>
            <div className="pf-checks">{TYPES.map(([k, l]) => <label key={k}><input type="checkbox" checked={types.includes(k)} onChange={() => toggle(types, setKinds, k)} />{l}</label>)}</div>
            <span className="fld-hint">Tick none to see every kind.</span>
          </div>
          <div>
            <span className="fld-label">Where you work</span>
            <div className="pf-checks">{WORKPLACE.map(([k, l]) => <label key={k}><input type="checkbox" checked={workplace.includes(k)} onChange={() => toggle(workplace, setWorkplace, k)} />{l}</label>)}</div>
            <span className="fld-hint">Jobs that don't say are always kept.</span>
          </div>
        </div>

        <Field label="Places" error={form.error("places")} hint="Cities, countries or Remote. Searches keep jobs in these places.">
          <input className="input" value={f.places} onChange={set("places")} {...form.bind("places")} /></Field>
        <Field label="Anything else about where you can work" error={form.error("flexibility")} hint="For example: willing to relocate anywhere in India">
          <input className="input" value={f.flexibility} onChange={set("flexibility")} {...form.bind("flexibility")} /></Field>

        <h2 style={{ margin: "6px 0 0" }}>Pay and joining</h2>
        <div className="row" style={{ gap: 10, alignItems: "flex-start", flexWrap: "wrap" }}>
          <Field label="Currency" error={form.error("currency")} style={{ maxWidth: 110 }}><input className="input" maxLength={3} value={f.currency} onChange={(e) => setF({ ...f, currency: e.target.value.toUpperCase() })} {...form.bind("currency")} /></Field>
          <div className="fld" style={{ flex: "0 0 auto" }}><span className="fld-label">Counted</span>
            <div className="seg" style={{ marginTop: 2 }}>
              <button type="button" className={f.unit === "year" ? "on" : ""} onClick={() => setF({ ...f, unit: "year" })}>{(f.currency || "INR") === "INR" ? "Lakh a year (LPA)" : "A year"}</button>
              <button type="button" className={f.unit === "month" ? "on" : ""} onClick={() => setF({ ...f, unit: "month" })}>A month (stipend)</button>
            </div></div>
        </div>
        {prefs.payText && prefs.payMin == null && <p className="small" style={{ margin: 0 }}>Saved now: “{prefs.payText}”. Type numbers below to replace it.</p>}
        <div className="row" style={{ gap: 10, alignItems: "flex-start" }}>
          <Field label="Pay you want, from" error={form.error("payMin")} hint={said(f.payMin) ?? (lakhs ? "In lakh, for example 4.5" : "")}><input className="input" inputMode="decimal" value={f.payMin} onChange={set("payMin")} {...form.bind("payMin")} /></Field>
          <Field label="to" error={form.error("payMax")} hint={said(f.payMax) ?? "Optional"}><input className="input" inputMode="decimal" value={f.payMax} onChange={set("payMax")} {...form.bind("payMax")} /></Field>
          <Field label="Lowest you'd accept" error={form.error("minimum")} hint={said(f.minimum) ?? "Optional"}><input className="input" inputMode="decimal" value={f.minimum} onChange={set("minimum")} {...form.bind("minimum")} /></Field>
        </div>
        <label className="row small" style={{ gap: 8 }}><input type="checkbox" checked={skipLow} disabled={!f.minimum.trim() && !skipLow} onChange={(e) => setSkipLow(e.target.checked)} />
          Skip jobs that clearly pay less than the lowest I'd accept (jobs that don't say what they pay are kept)</label>
        <Field label="Notice period" error={form.error("notice")} hint="Say when you could start, for example after your exams or notice period. 0 means right away." style={{ maxWidth: 360 }}>
          <div className="row" style={{ gap: 8 }}><input className="input" style={{ width: 90 }} inputMode="numeric" value={f.notice} onChange={set("notice")} {...form.bind("notice")} /><span className="small">days</span></div></Field>

        {err && <div className="small" role="alert" style={{ color: "var(--bad)" }}>{err}</div>}
        <div className="row" style={{ gap: 10 }}>
          <button type="submit" className="btn primary" disabled={busy || !dirty} title={dirty ? undefined : "Nothing has changed yet"}>{busy ? "Saving…" : "Save preferences"}</button>
          {dirty && <button type="button" className="btn ghost" onClick={() => load(prefs)}>Undo changes</button>}
          <FormNote form={form} />
        </div>
      </form>
    </div>
  );
}
