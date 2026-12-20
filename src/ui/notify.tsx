// Side notifications. They slide in from the right and stack (4 at most).
// Success and info fade after a few seconds, paused while the mouse is on them.
// Errors stay until closed, give a small shake, and carry a button that fixes things.
// "work" notes show a live progress bar and are updated in place.
// Every finished note is also kept in the bell's list.
import { useEffect, useState, useSyncExternalStore } from "react";
import { Icon } from "../icons";

export type NoteType = "ok" | "error" | "info" | "work";
export type NoteAction = { label: string; primary?: boolean; run?: () => void };
export type Note = { id: number; type: NoteType; title: string; desc?: string; code?: string; actions?: NoteAction[]; dur?: number; pct?: number; leaving?: boolean };
export type Past = { id: number; type: "ok" | "error" | "info"; title: string; desc?: string; at: Date };

let notes: Note[] = [];
let past: Past[] = [];
let unread = 0;
let seq = 1;
const subs = new Set<() => void>();
const emit = () => { snapshot = { notes, past, unread }; subs.forEach((f) => f()); };
let snapshot = { notes, past, unread };
const subscribe = (f: () => void) => { subs.add(f); return () => subs.delete(f); };

const ICON: Record<NoteType, string> = { ok: "check-c", error: "alert", info: "bell", work: "loader" };

export function notify(n: Omit<Note, "id">) {
  const id = seq++;
  notes = [{ ...n, id }, ...notes];
  // Keep the stack short: the oldest note leaves first.
  if (notes.filter((x) => !x.leaving).length > 4) close(notes.filter((x) => !x.leaving).at(-1)!.id);
  if (n.type !== "work") remember(n);
  emit();
  return {
    id,
    update: (patch: Partial<Note>) => { notes = notes.map((x) => (x.id === id ? { ...x, ...patch } : x)); emit(); },
    close: () => close(id),
  };
}
function remember(n: Omit<Note, "id">) {
  past = [{ id: seq++, type: n.type === "work" ? "info" : (n.type as Past["type"]), title: n.title, desc: n.desc, at: new Date() }, ...past].slice(0, 100);
  unread++;
}
export function close(id: number) {
  const n = notes.find((x) => x.id === id);
  if (!n || n.leaving) return;
  notes = notes.map((x) => (x.id === id ? { ...x, leaving: true } : x));
  emit();
  setTimeout(() => { notes = notes.filter((x) => x.id !== id); emit(); }, 280);
}
export const ok = (title: string, desc?: string, actions?: NoteAction[]) => notify({ type: "ok", title, desc, actions });
/** desc may be an Error from the engine: keep its first sentence and hide file paths. */
export const fail = (title: string, desc?: unknown, actions?: NoteAction[]) => notify({ type: "error", title, desc: plainError(desc), actions });
export function plainError(e: unknown) {
  if (e == null || e === "") return undefined;
  const msg = e instanceof Error ? e.message : String(e);
  return msg.split(/(?<=\.)\s/)[0].replace(/[A-Z]:\\[^\s)]+/g, "a file").slice(0, 220);
}
export const info = (title: string, desc?: string) => notify({ type: "info", title, desc });
export function markRead() { unread = 0; emit(); }
export function clearPast() { past = []; unread = 0; emit(); }
export const useNotes = () => useSyncExternalStore(subscribe, () => snapshot);

function NoteCard({ n }: { n: Note }) {
  const timed = n.type === "ok" || n.type === "info";
  return (
    <div className={`note ${n.type}${n.leaving ? " out" : ""}`} role={n.type === "error" ? "alert" : "status"}>
      <div className="nic"><Icon name={ICON[n.type]} /></div>
      <div className="nt">{n.title}</div>
      <button className="x" title="Close" onClick={() => close(n.id)}><Icon name="x" size="sm" /></button>
      {(n.desc || n.code) && <div className="nd">{n.desc}{n.code && <> <code>{n.code}</code></>}</div>}
      {n.type === "work" && <div className="np"><i style={{ width: `${n.pct ?? 5}%` }} /></div>}
      {!!n.actions?.length && (
        <div className="nacts">
          {n.actions.map((a) => (
            <button key={a.label} className={`btn${a.primary ? " primary" : ""}`} onClick={() => { close(n.id); a.run?.(); }}>{a.label}</button>
          ))}
        </div>
      )}
      {timed && <div className="timer" style={{ animationDuration: `${n.dur ?? 5000}ms` }} onAnimationEnd={() => close(n.id)} />}
    </div>
  );
}

export function Notifications() {
  const { notes } = useNotes();
  return <div className="notes" aria-live="polite">{notes.map((n) => <NoteCard key={n.id} n={n} />)}</div>;
}

export function Bell({ onClick }: { onClick: () => void }) {
  const { unread } = useNotes();
  return (
    <button className="tb-btn bell" title="Notifications" onClick={onClick}>
      <Icon name="bell" />
      {unread > 0 && <b style={{ display: "block" }}>{unread > 9 ? "9+" : unread}</b>}
    </button>
  );
}

export function Drawer({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { past } = useNotes();
  const [, tick] = useState(0);
  useEffect(() => { if (open) markRead(); const t = setInterval(() => tick((x) => x + 1), 60_000); return () => clearInterval(t); }, [open]);
  return (
    <aside className={`drawer${open ? " on" : ""}`} aria-label="Notifications" aria-hidden={!open}>
      <div className="dh">
        <b>Notifications</b>
        <div className="row" style={{ gap: 4 }}>
          <button className="btn ghost" style={{ padding: "4px 8px", fontSize: "var(--t-small)" }} onClick={clearPast}>Clear all</button>
          <button className="tb-btn" onClick={onClose} title="Close"><Icon name="x" size="sm" /></button>
        </div>
      </div>
      <div className="dl">
        {past.length === 0 && <div className="empty">No notifications yet</div>}
        {past.map((h) => (
          <div key={h.id} className={`di ${h.type}`}>
            <div className="nic"><Icon name={ICON[h.type]} size="sm" /></div>
            <div style={{ fontWeight: 600 }}>{h.title}</div>
            <div className="hint">{h.desc ? h.desc + " · " : ""}{ago(h.at)}</div>
          </div>
        ))}
      </div>
    </aside>
  );
}

export function ago(d: Date) {
  const s = Math.round((Date.now() - d.getTime()) / 1000);
  if (s < 60) return "just now";
  if (s < 3600) return `${Math.floor(s / 60)} min ago`;
  if (s < 86400) return `${Math.floor(s / 3600)} h ago`;
  return d.toLocaleDateString();
}
