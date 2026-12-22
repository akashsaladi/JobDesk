// The "paste a job link" box (Home and Find). It says what is wrong with a link
// instead of greying out the button: not a link, a search page, or a job already checked.
import { useState } from "react";
import { useApp } from "../state";
import { Field, rules, useForm } from "./form";

const SEARCH = /linkedin\.com\/jobs\/(search|collections)|indeed\.[a-z.]+\/(jobs|q-)|naukri\.com\/[a-z-]+-jobs(\?|$)|google\.[a-z.]+\/search|glassdoor\.[a-z.]+\/Job\/[^/]*-jobs-/i;
const norm = (u: string) => u.trim().replace(/[?#].*$/, "").replace(/\/+$/, "").toLowerCase();

export function JobLink({ placeholder, onCheck, onSave }: { placeholder: string; onCheck: (url: string) => void; onSave?: (url: string) => void }) {
  const { data } = useApp();
  const [v, setV] = useState({ link: "" });
  const seen = new Map([...data.applications.map((a) => [norm(a.url ?? ""), `${a.company} · ${a.role}`] as const)].filter(([u]) => u));
  const form = useForm(v, {
    link: [
      rules.required("a job link"), rules.url("job link"),
      (x) => SEARCH.test(x) && "That's a list of search results. Open one job and copy its link.",
      (x) => seen.has(norm(x)) && `You've already checked this job (${seen.get(norm(x))}). Find it in Jobs.`,
    ],
  });
  const go = form.submit(() => { onCheck(v.link.trim()); setV({ link: "" }); form.reset(); });
  const save = form.submit(() => { onSave?.(v.link.trim()); setV({ link: "" }); form.reset(); });
  return (
    <form className="row" style={{ alignItems: "flex-start", gap: 8 }} noValidate onSubmit={(e) => { e.preventDefault(); go(); }}>
      <Field error={form.error("link")}>
        <input className="input" type="url" inputMode="url" placeholder={placeholder} value={v.link}
          onChange={(e) => setV({ link: e.target.value })} {...form.bind("link")} />
      </Field>
      {onSave && <button type="button" className="btn" onClick={save}>Save for later</button>}
      <button type="submit" className="btn primary">Check fit</button>
    </form>
  );
}
