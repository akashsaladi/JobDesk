// Online tests: coding, aptitude and other screening tests, what's coming and how each went.
import { useCallback, useEffect, useMemo, useState } from "react";
import { useApp, reportNum } from "../../state";
import { Icon } from "../../icons";
import { Dialog, Empty, Skeleton } from "../../ui/bits";
import { Field, FormNote, rules, useForm } from "../../ui/form";
import { fail, notify } from "../../ui/notify";
import { kitNow, useAsked } from "./common";
import Mock from "./Mock";
import "./kit.css";

type Result = "waiting" | "cleared" | "not-cleared";
type Test = { key: string; date: string; company: string; reportNum: string | null; platform: string; subject: string; score: number | null; threshold: number | null; result: Result | null };
const PLATFORMS = ["HackerRank", "HackerEarth", "Mettl", "AMCAT", "CoCubes", "eLitmus", "Codility", "CodeSignal", "TestGorilla", "SHL", "iMocha", "Talview"];
const TYPES = ["Coding", "Aptitude", "English", "Personality", "Other"] as const;
const RESULTS: [Result, string][] = [["waiting", "Waiting"], ["cleared", "Cleared"], ["not-cleared", "Not cleared"]];
const pct: (v: string) => string | null = (v) => !!v && (!/^\d{1,3}(\.\d+)?$/.test(v) || Number(v) > 100) ? "Write a number from 0 to 100." : null;

const todayStr = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`; };
const nice = (d: string) => new Date(`${d}T12:00`).toLocaleDateString(undefined, { weekday: "short", day: "numeric", month: "short" });
/** The result word, or cleared / not cleared from the score and pass mark. */
const outcome = (t: Test): Result | null => t.result ?? (t.score != null && t.threshold != null ? (t.score >= t.threshold ? "cleared" : "not-cleared") : null);

/** The tests a company sent, and practice for the next one. */
export default function Tests() {
  const asked = useAsked("tests");
  const [view, setView] = useState<"log" | "test" | "code">(asked ? "test" : "log");
  return (
    <>
      <div className="seg" role="group" aria-label="Online tests" style={{ marginBottom: 14 }}>
        {([["log", "My tests"], ["test", "Practice test"], ["code", "Coding problems"]] as const).map(([k, label]) => <button key={k} className={view === k ? "on" : ""} aria-pressed={view === k} onClick={() => setView(k)}>{label}</button>)}
      </div>
      {view === "log" ? <Log /> : <Mock key={view} view={view} job={asked?.job} />}
    </>
  );
}

function Log() {
  const { person } = useApp();
  const [tests, setTests] = useState<Test[] | null>(null);
  const [adding, setAdding] = useState(false);
  const [res, setRes] = useState<Test | null>(null);
  const [del, setDel] = useState<Test | null>(null);

  const load = useCallback(async () => {
    try { setTests((await kitNow<{ tests: Test[] }>(person, { action: "kit-tests" })).tests); }
    catch (e) { setTests([]); fail("Could not read your test log", e); }
  }, [person]);
  useEffect(() => { load(); }, [load]);

  const today = todayStr();
  const coming = (tests ?? []).filter((t) => t.date >= today && (outcome(t) ?? "waiting") === "waiting").sort((a, b) => a.date.localeCompare(b.date));
  const done = (tests ?? []).filter((t) => !coming.includes(t));

  const remove = async () => {
    if (!del) return;
    try { await kitNow(person, { action: "kit-test-remove", key: del.key }); setDel(null); load(); }
    catch (e) { fail("Could not remove the test", e); }
  };

  return (
    <div className="kit">
      <div className="row between" style={{ marginBottom: 14 }}>
        <p className="small" style={{ margin: 0, maxWidth: 620 }}>Note each online coding or aptitude test a company sends you, so you know what's coming up and how you did.</p>
        <button className="btn primary" onClick={() => setAdding(true)}><Icon name="plus" size="sm" />Add a test</button>
      </div>
      {!tests ? <Skeleton rows={3} /> : tests.length === 0
        ? <Empty icon="code" title="No tests noted yet"><p className="small">Many companies send an online test before the first interview, on sites like HackerRank or AMCAT. Add one when the invite arrives.</p></Empty>
        : <>
            {coming.length > 0 && <><h2>Coming up <span className="small">{coming.length}</span></h2><Rows rows={coming} onResult={setRes} onRemove={setDel} /></>}
            {done.length > 0 && <><h2 style={{ marginTop: 20 }}>Done <span className="small">{done.length}</span></h2><Rows rows={done} onResult={setRes} onRemove={setDel} /></>}
          </>}
      <AddDialog open={adding} onClose={() => setAdding(false)} onSaved={() => { setAdding(false); load(); }} />
      <ResultDialog test={res} onClose={() => setRes(null)} onSaved={() => { setRes(null); load(); }} />
      <Dialog open={!!del} onClose={() => setDel(null)} kind="alert" label="Remove test">
        {del && <>
          <h2>Remove this test from your log?</h2>
          <p className="small">{del.company}, {del.subject} on {nice(del.date)}. The line stays in the file as a note, so nothing is lost.</p>
          <div className="row" style={{ justifyContent: "flex-end", gap: 8, marginTop: 14 }}>
            <button className="btn ghost" onClick={() => setDel(null)}>Cancel</button>
            <button className="btn primary" onClick={remove}>Remove</button>
          </div>
        </>}
      </Dialog>
    </div>
  );
}

function Rows({ rows, onResult, onRemove }: { rows: Test[]; onResult: (t: Test) => void; onRemove: (t: Test) => void }) {
  return (
    <div className="list">
      {rows.map((t) => {
        const o = outcome(t);
        return (
          <div key={t.key} className="item act" style={{ cursor: "default" }}>
            <div className="co" style={{ background: "var(--brand)" }}>{t.company.slice(0, 2).toUpperCase()}</div>
            <div style={{ minWidth: 0 }}>
              <div className="t">{t.company} <span className="small" style={{ fontWeight: 400 }}>· {t.subject}</span></div>
              <div className="s">{nice(t.date)} · {t.platform}{t.score != null ? ` · scored ${t.score}%` : ""}{t.threshold != null ? ` (pass mark ${t.threshold}%)` : ""}</div>
            </div>
            <div className="row" style={{ gap: 8 }}>
              {o ? <span className={`chip ${o === "cleared" ? "c-applied" : o === "not-cleared" ? "c-bad" : "c-neutral"}`}>{RESULTS.find(([k]) => k === o)?.[1]}</span> : null}
              <button className="btn" onClick={() => onResult(t)}>{o && o !== "waiting" ? "Change result" : "Add result"}</button>
              <button className="icon-btn" title="Remove" aria-label={`Remove ${t.company} test`} onClick={() => onRemove(t)}><Icon name="trash" size="sm" /></button>
            </div>
          </div>
        );
      })}
    </div>
  );
}

function AddDialog({ open, onClose, onSaved }: { open: boolean; onClose: () => void; onSaved: () => void }) {
  const { person, data } = useApp();
  const [v, setV] = useState({ company: "", date: todayStr(), platform: "", detail: "", score: "", threshold: "" });
  const [type, setType] = useState<(typeof TYPES)[number]>("Coding");
  const [result, setResult] = useState<Result>("waiting");
  const [busy, setBusy] = useState(false);
  useEffect(() => { if (open) { setV({ company: "", date: todayStr(), platform: "", detail: "", score: "", threshold: "" }); setType("Coding"); setResult("waiting"); form.reset(); } }, [open]); // eslint-disable-line react-hooks/exhaustive-deps
  const companies = useMemo(() => [...new Set(data.applications.map((a) => a.company))].sort(), [data.applications]);
  const form = useForm(v, {
    company: [rules.required("the company"), rules.max(80)],
    date: [rules.required("the date of the test")],
    platform: [rules.required("where the test is, like HackerRank"), rules.max(40)],
    detail: [rules.max(80)],
    score: [pct], threshold: [pct],
  });
  const set = (k: keyof typeof v) => (e: React.ChangeEvent<HTMLInputElement>) => setV((x) => ({ ...x, [k]: e.target.value }));

  const save = async () => {
    setBusy(true);
    try {
      const job = data.applications.find((a) => a.company.toLowerCase() === v.company.trim().toLowerCase());
      const scored = v.score && v.threshold;
      await kitNow(person, {
        action: "kit-test-add", date: v.date, company: v.company.trim(), report: job ? reportNum(job) ?? "" : "",
        platform: v.platform.trim(), subject: v.detail.trim() ? `${type}: ${v.detail.trim()}` : type,
        score: v.score, threshold: v.threshold, result: scored && result === "waiting" ? "" : result,
      });
      notify({ type: "ok", title: `Noted your ${type.toLowerCase()} test for ${v.company.trim()}`, dur: 4000 });
      onSaved();
    } catch (e) { fail("Could not note the test", e); }
    finally { setBusy(false); }
  };

  return (
    <Dialog open={open} onClose={onClose} label="Add a test">
      {open && <>
        <h2>Add an online test</h2>
        <div className="stack" style={{ gap: 10 }}>
          <div className="kit-two">
            <Field label="Company" required error={form.error("company")}><input className="input" list="kit-companies" value={v.company} onChange={set("company")} {...form.bind("company")} /></Field>
            <Field label="Date" required error={form.error("date")}><input className="input" type="date" value={v.date} onChange={set("date")} {...form.bind("date")} /></Field>
          </div>
          <datalist id="kit-companies">{companies.map((c) => <option key={c} value={c} />)}</datalist>
          <Field label="Where is the test?" required error={form.error("platform")} hint="The website, like HackerRank or AMCAT"><input className="input" list="kit-platforms" value={v.platform} onChange={set("platform")} {...form.bind("platform")} /></Field>
          <datalist id="kit-platforms">{PLATFORMS.map((c) => <option key={c} value={c} />)}</datalist>
          <div>
            <div className="fld-label" style={{ marginBottom: 6 }}>Type of test</div>
            <div className="seg kit-rounds">{TYPES.map((t) => <button key={t} className={type === t ? "on" : ""} onClick={() => setType(t)}>{t}</button>)}</div>
          </div>
          <Field label="What was it on?" error={form.error("detail")} hint="Optional, like: 2 DSA questions in 90 minutes"><input className="input" value={v.detail} onChange={set("detail")} {...form.bind("detail")} /></Field>
          <div className="kit-two" style={{ gridTemplateColumns: "1fr 1fr" }}>
            <Field label="Your score %" error={form.error("score")} hint="If you know it"><input className="input" inputMode="decimal" value={v.score} onChange={set("score")} {...form.bind("score")} /></Field>
            <Field label="Pass mark %" error={form.error("threshold")} hint="If they told you"><input className="input" inputMode="decimal" value={v.threshold} onChange={set("threshold")} {...form.bind("threshold")} /></Field>
          </div>
          <div>
            <div className="fld-label" style={{ marginBottom: 6 }}>Result</div>
            <div className="seg">{RESULTS.map(([k, label]) => <button key={k} className={result === k ? "on" : ""} onClick={() => setResult(k)}>{label}</button>)}</div>
          </div>
        </div>
        <div className="row" style={{ justifyContent: "flex-end", gap: 8, marginTop: 14 }}>
          <FormNote form={form} />
          <button className="btn ghost" onClick={onClose}>Cancel</button>
          <button className="btn primary" disabled={busy} onClick={form.submit(save)}>Add test</button>
        </div>
      </>}
    </Dialog>
  );
}

function ResultDialog({ test, onClose, onSaved }: { test: Test | null; onClose: () => void; onSaved: () => void }) {
  const { person } = useApp();
  const [v, setV] = useState({ score: "", threshold: "" });
  const [result, setResult] = useState<Result>("cleared");
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (!test) return;
    setV({ score: test.score?.toString() ?? "", threshold: test.threshold?.toString() ?? "" });
    const o = outcome(test); setResult(o && o !== "waiting" ? o : "cleared"); form.reset();
  }, [test]); // eslint-disable-line react-hooks/exhaustive-deps
  const form = useForm(v, { score: [pct], threshold: [pct] });
  const save = async () => {
    if (!test) return;
    setBusy(true);
    try {
      await kitNow(person, { action: "kit-test-result", key: test.key, score: v.score, threshold: v.threshold, result });
      onSaved();
    } catch (e) { fail("Could not save the result", e); }
    finally { setBusy(false); }
  };
  return (
    <Dialog open={!!test} onClose={onClose} label="Test result">
      {test && <>
        <h2>How did the {test.company} test go?</h2>
        <div className="seg" style={{ marginBottom: 12 }}>{RESULTS.map(([k, label]) => <button key={k} className={result === k ? "on" : ""} onClick={() => setResult(k)}>{label}</button>)}</div>
        <div className="kit-two" style={{ gridTemplateColumns: "1fr 1fr" }}>
          <Field label="Your score %" error={form.error("score")} hint="Optional"><input className="input" inputMode="decimal" value={v.score} onChange={(e) => setV((x) => ({ ...x, score: e.target.value }))} {...form.bind("score")} /></Field>
          <Field label="Pass mark %" error={form.error("threshold")} hint="Optional"><input className="input" inputMode="decimal" value={v.threshold} onChange={(e) => setV((x) => ({ ...x, threshold: e.target.value }))} {...form.bind("threshold")} /></Field>
        </div>
        <div className="row" style={{ justifyContent: "flex-end", gap: 8, marginTop: 14 }}>
          <button className="btn ghost" onClick={onClose}>Cancel</button>
          <button className="btn primary" disabled={busy} onClick={form.submit(save)}>Save</button>
        </div>
      </>}
    </Dialog>
  );
}
