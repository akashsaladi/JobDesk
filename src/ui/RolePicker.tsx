// Picks the jobs someone wants from a list, and takes any other they write. Used in the first
// setup and in Job preferences, so what was picked once can be changed any time.
import { useState } from "react";
import { has, MOST_ROLES, ROLES } from "../roles";
import { Icon } from "../icons";
import "./role-picker.css";

export function RolePicker({ value, onChange, open: start = false }: { value: string[]; onChange: (roles: string[]) => void; /** The list shows from the start. */ open?: boolean }) {
  const [open, setOpen] = useState(start);
  const [text, setText] = useState("");
  const full = value.length >= MOST_ROLES;
  const toggle = (r: string) => (has(value, r) ? onChange(value.filter((x) => x.toLowerCase() !== r.toLowerCase())) : !full && onChange([...value, r]));
  const find = text.trim().toLowerCase();
  const groups = ROLES.map(([g, roles]) => [g, Object.entries(roles).filter(([r, words]) => !find || [r, ...words].some((w) => w.toLowerCase().includes(find))).map(([r]) => r)] as const).filter(([, r]) => r.length);
  const known = ROLES.flatMap(([, r]) => Object.keys(r));
  const own = text.split(/[,;\n]/).map((x) => x.trim().replace(/\s+/g, " ")).filter((x) => x.length > 1 && !has(value, x));
  const add = () => {
    if (!own.length) return;
    onChange([...value, ...own.map((x) => known.find((k) => k.toLowerCase() === x.toLowerCase()) ?? x)].slice(0, MOST_ROLES));
    setText("");
  };
  return (
    <div className="roles">
      {value.length > 0 && <ul className="roles-on" aria-label="Jobs you want">
        {value.map((r) => <li key={r}>{r}<button type="button" aria-label={`Remove ${r}`} onClick={() => toggle(r)}><Icon name="x" size="sm" /></button></li>)}
      </ul>}
      <div className="roles-add">
        <input className="input" aria-label="Find or add a job" placeholder="Find a job in the list, or write your own" value={text} maxLength={120} disabled={full}
          onFocus={() => setOpen(true)} onChange={(e) => setText(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); add(); } }} />
        <button type="button" className="btn" disabled={!own.length || full} onClick={add}><Icon name="plus" size="sm" />Add</button>
        {!start && <button type="button" className="btn ghost" aria-expanded={open} onClick={() => setOpen(!open)}>{open ? "Hide the list" : "Show the list"}</button>}
      </div>
      {full && <p className="small roles-note">That is {MOST_ROLES}, the most a search can look for. Take one out to add another.</p>}
      {open && <div className="roles-list">
        {groups.map(([g, roles]) => (
          <div key={g} role="group" aria-label={g}>
            <span className="roles-group">{g}</span>
            <div className="roles-chips">{roles.map((r) => { const on = has(value, r); return <button key={r} type="button" className={`role${on ? " on" : ""}`} aria-pressed={on} disabled={full && !on} onClick={() => toggle(r)}>{on && <Icon name="check" size="sm" />}{r}</button>; })}</div>
          </div>
        ))}
        {!groups.length && <p className="small roles-note">Not in the list. Choose <b>Add</b> and Job Desk looks for it as you wrote it.</p>}
      </div>}
    </div>
  );
}
