// "What to look for": the job titles and places a scan of public job sites uses.
// They start from the person's saved search (portals.yml, else their profile's
// target roles). "Save for next time" writes them back through career-ops' own
// portals route, which also makes the scan of their companies use them.
import { useEffect, useState } from "react";
import { useApp } from "../state";
import { Dialog } from "./bits";
import { Field, FormNote, rules, useForm } from "./form";
import { call } from "../engine";
import { notify, fail } from "./notify";
import { words, type SearchWords } from "../find";

export function SearchWordsDialog({ open, onClose, person, value, onSearch, onSaved, companyScan }: {
  companyScan?: boolean; open: boolean; onClose: () => void; person: string; value: SearchWords | null;
  onSearch: (w: SearchWords) => void; onSaved: () => void;
}) {
  const { go: open_ } = useApp();
  const [v, setV] = useState({ titles: "", places: "" });
  const [save, setSave] = useState(true);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (open && value) setV({ titles: value.positive.join(", "), places: value.allow.join(", ") });
  }, [open, value]);
  const form = useForm(v, {
    titles: [rules.required("at least one job title"), rules.list("job titles", 80), rules.max(2000)],
    places: [rules.list("places", 40), rules.max(2000)],
  });
  const go = async () => {
    if (!value) return;
    const next: SearchWords = { ...value, positive: words(v.titles), allow: words(v.places) };
    if (save || companyScan) {
      setBusy(true);
      try {
        await call(person, "portals", { method: "POST", body: { roles: next.positive, location: next.allow } });
        notify({ type: "ok", title: "Saved what to look for", desc: "Scans of your companies use these words too.", dur: 5000 });
        onSaved();
      } catch (e) { fail("Could not save your search", e); setBusy(false); return; }
      setBusy(false);
    }
    onClose();
    onSearch(next);
  };
  return (
    <Dialog open={open} onClose={onClose} label="What to look for" wide>
      <h2>What to look for</h2>
      <p className="small">A job is shown when its title contains one of these words, and its place matches one of yours.</p>
      <div className="stack" style={{ gap: 12, marginTop: 12 }}>
        <Field label="Job titles" required error={form.error("titles")} hint={<>Separate them with commas. <button type="button" className="link-btn" onClick={() => { onClose(); open_({ name: "me", tab: "prefs" }); }}>Pick jobs from a list</button></>}>
          <textarea className="input" rows={3} value={v.titles} onChange={(e) => setV({ ...v, titles: e.target.value })} {...form.bind("titles")} />
        </Field>
        <Field label="Places" error={form.error("places")} hint="Cities or countries, for example: India, Bengaluru, Remote. Leave it empty for anywhere.">
          <textarea className="input" rows={2} value={v.places} onChange={(e) => setV({ ...v, places: e.target.value })} {...form.bind("places")} />
        </Field>
        {companyScan ? <span className="small">Save these words for your profile and rescan the companies you follow.</span> : <label className="row small" style={{ gap: 8, cursor: "pointer" }}>
          <input type="checkbox" checked={save} onChange={(e) => setSave(e.target.checked)} />
          Save for next time (also used when scanning the companies you follow)
        </label>}
      </div>
      <div className="row" style={{ justifyContent: "flex-end", gap: 8, marginTop: 16 }}>
        <FormNote form={form} />
        <button className="btn ghost" onClick={onClose}>Cancel</button>
        <button className="btn primary" disabled={busy} onClick={form.submit(go)}>{busy ? "Saving…" : "Search now"}</button>
      </div>
    </Dialog>
  );
}
