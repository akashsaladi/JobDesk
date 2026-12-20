// Form checks used by every form in the app, so they all behave the same way:
// a required field is marked with *, a problem shows under its field in plain words,
// a field is only judged once you have left it (or pressed the button), and the
// button never just greys out without saying why. Pressing it with a problem left
// shows every message and puts the cursor in the first field to fix.
import { useCallback, useRef, useState, type ReactNode } from "react";

/** A rule gets the trimmed value and returns a message, or nothing when it's fine. */
export type Rule = (v: string) => string | null | undefined | false;

export const rules = {
  required: (what: string): Rule => (v) => !v && `Enter ${what}.`,
  email: (): Rule => (v) => !!v && !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(v) && "That email doesn't look right. It should look like name@example.com.",
  url: (what = "a link"): Rule => (v) => {
    if (!v) return null;
    if (!/^https?:\/\//i.test(v)) return `Paste the full ${what}, starting with https://`;
    try { const u = new URL(v); if (!u.hostname.includes(".")) throw 0; } catch { return `That isn't a working ${what}. Copy it again from the address bar.`; }
    return null;
  },
  min: (n: number, msg?: string): Rule => (v) => !!v && v.length < n && (msg ?? `Write at least ${n} characters.`),
  max: (n: number): Rule => (v) => v.length > n && `Keep this under ${n} characters (now ${v.length}).`,
  name: (): Rule => (v) => {
    if (!v) return null;
    if (/[@/\\]|https?:/i.test(v)) return "Write your name only, without an email or a link.";
    if (/\d/.test(v)) return "A name shouldn't have numbers in it.";
    if (v.split(/\s+/).length < 2) return "Write your full name, first and last, as it goes on your resume.";
    return null;
  },
  currency: (): Rule => (v) => !!v && !/^[A-Za-z]{3}$/.test(v) && "Use a 3-letter code, like INR, USD or EUR.",
  salary: (): Rule => (v) => !!v && !/\d/.test(v) && !/^open$/i.test(v) && "Write a number or a range, like 6-8 LPA, or leave it empty.",
  list: (what: string, max = 10): Rule => (v) => {
    const items = v.split(/[,;\n]/).map((x) => x.trim()).filter(Boolean);
    if (!v) return null;
    if (items.some((x) => x.length < 2)) return `Each of ${what} needs a real name. Separate them with commas.`;
    if (items.length > max) return `Pick at most ${max} ${what}, so the search stays focused.`;
    return null;
  },
  pattern: (re: RegExp, msg: string): Rule => (v) => !!v && !re.test(v) && msg,
};

type Spec<K extends string> = Partial<Record<K, Rule[]>>;

export function useForm<K extends string>(values: Record<K, string>, spec: Spec<K>) {
  const [touched, setTouched] = useState<Partial<Record<K, boolean>>>({});
  const [tried, setTried] = useState(false);
  const refs = useRef<Partial<Record<K, HTMLElement | null>>>({});

  const check = useCallback((k: K): string | null => {
    const v = String(values[k] ?? "").trim();
    for (const r of spec[k] ?? []) { const m = r(v); if (m) return m; }
    return null;
  }, [values, spec]);

  const keys = Object.keys(spec) as K[];
  const problems = keys.map((k) => [k, check(k)] as const).filter(([, m]) => m);
  const error = (k: K) => ((tried || touched[k]) ? check(k) : null);

  /** Props for an input: blur marks it touched, aria-invalid styles it, the ref lets submit focus it. */
  const bind = (k: K) => ({
    ref: (el: HTMLElement | null) => { refs.current[k] = el; },
    onBlur: () => setTouched((t) => ({ ...t, [k]: true })),
    "aria-invalid": !!error(k) || undefined,
  });

  /** Run `fn` only when every field is fine; otherwise show all messages and focus the first. */
  const submit = (fn: () => unknown) => () => {
    setTried(true);
    if (problems.length) { refs.current[problems[0][0]]?.focus(); return; }
    return fn();
  };
  const reset = () => { setTouched({}); setTried(false); };
  return { error, bind, submit, ok: problems.length === 0, reset, count: problems.length, tried };
}

/** A labelled field with its message underneath. */
export function Field({ label, required, error, hint, children, style }: { label?: string; required?: boolean; error?: string | null; hint?: ReactNode; children: ReactNode; style?: React.CSSProperties }) {
  return (
    <div className={`fld${error ? " bad" : ""}`} style={style}>
      {label && <span className="fld-label">{label}{required && <span className="req" aria-hidden> *</span>}</span>}
      {children}
      {error ? <span className="fld-err" role="alert">{error}</span> : hint ? <span className="fld-hint">{hint}</span> : null}
    </div>
  );
}

/** Under a form's button: how many fields still need fixing, once the person has tried. */
export function FormNote({ form }: { form: { tried: boolean; count: number } }) {
  if (!form.tried || !form.count) return null;
  return <span className="small" style={{ color: "var(--bad)" }}>{form.count === 1 ? "One field needs fixing." : `${form.count} fields need fixing.`}</span>;
}
