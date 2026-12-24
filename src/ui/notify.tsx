// Side notifications. They slide in from the right and stack (4 at most).
// Success and info fade after a few seconds, paused while the mouse is on them.
// Errors stay until closed, give a small shake, and carry a button that fixes things.
// "work" notes show a live progress bar and are updated in place.
// Every finished note is also kept in the bell's list.
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { Icon } from "../icons";
import { hidePaths } from "../os";

export type NoteType = "ok" | "error" | "info" | "work";
export type NoteAction = { label: string; primary?: boolean; run?: () => void };
export type Note = { id: number; type: NoteType; title: string; desc?: string; code?: string; actions?: NoteAction[]; dur?: number; pct?: number; leaving?: boolean; /** Stays until it is closed or answered. */ stay?: boolean };
export type Past = { id: number; type: "ok" | "error" | "info"; title: string; desc?: string; at: Date; actions?: NoteAction[]; unread: boolean };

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
  past = [{ id: seq++, type: n.type === "work" ? "info" : (n.type as Past["type"]), title: n.title, desc: n.desc, at: new Date(), actions: n.actions, unread: true }, ...past].slice(0, 100);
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
export const fail = (title: string, desc?: unknown, actions?: NoteAction[]) => notify({ type: "error", title, desc: plainError(desc), actions });
/** Engine errors are written for developers: keep the first sentence, with what the AI said
 *  after it, and hide file paths. A long one is cut between two words. */
export function plainError(e: unknown) {
  if (e == null || e === "") return undefined;
  const msg = e instanceof Error ? e.message : String(e);
  if (/no supported CLI is installed|No AI assistant is installed/i.test(msg)) return "No AI assistant is installed yet. Open Help (the ? at the top) and do step 1.";
  const said = hidePaths(msg.split(/(?<=\.)\s(?!(?:It|The AI) (?:said|answered|wrote)\b)/)[0]).trim();
  return said.length > 240 ? `${said.slice(0, 240).replace(/\s+\S*$/, "")}…` : said;
}
export const info = (title: string, desc?: string) => notify({ type: "info", title, desc });
export function markRead() { unread = 0; emit(); }
export function markAllRead() { past = past.map((p) => (p.unread ? { ...p, unread: false } : p)); unread = 0; emit(); }
export function clearPast() { past = []; unread = 0; emit(); }
export function forget(id: number) { past = past.filter((p) => p.id !== id); emit(); }
export const useNotes = () => useSyncExternalStore(subscribe, () => snapshot);

function NoteCard({ n }: { n: Note }) {
  const timed = !n.stay && (n.type === "ok" || n.type === "info");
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

export function Bell({ onClick, open }: { onClick: () => void; open?: boolean }) {
  const { unread } = useNotes();
  return (
    <button className={`tb-btn bell${open ? " on" : ""}`} title="Notifications" aria-label={unread ? `Notifications, ${unread} new` : "Notifications"} aria-expanded={!!open} aria-haspopup="dialog" onClick={onClick}>
      <Icon name="bell" />
      {unread > 0 && <b style={{ display: "block" }}>{unread > 9 ? "9+" : unread}</b>}
    </button>
  );
}

const sameDay = (a: Date, b: Date) => a.toDateString() === b.toDateString();

/** The bell's list. Closes on a click outside it (not on the bell, which toggles it) or Esc. */
export function Drawer({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { past } = useNotes();
  const box = useRef<HTMLElement>(null);
  const [, tick] = useState(0);
  useEffect(() => {
    if (!open) return;
    markRead();
    const t = setInterval(() => tick((x) => x + 1), 60_000);
    const away = (e: PointerEvent) => {
      const el = e.target as Element | null;
      if (box.current?.contains(el) || el?.closest?.(".bell")) return;
      onClose();
    };
    const esc = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    document.addEventListener("pointerdown", away, true);
    document.addEventListener("keydown", esc);
    box.current?.focus();
    return () => { clearInterval(t); document.removeEventListener("pointerdown", away, true); document.removeEventListener("keydown", esc); };
  }, [open, onClose]);
  // Leaving the list marks what was shown as read. While it is open, pop-up notes step
  // aside: they are in the list too.
  useEffect(() => { document.body.classList.toggle("drawer-open", open); if (!open) markAllRead(); }, [open]);

  const now = new Date();
  const today = past.filter((h) => sameDay(h.at, now));
  const earlier = past.filter((h) => !sameDay(h.at, now));
  const item = (h: Past) => {
    const act = h.actions?.find((a) => a.primary) ?? h.actions?.[0];
    return (
      <div key={h.id} className={`di ${h.type}${h.unread ? " new" : ""}${act ? " act" : ""}`}>
        <div className="nic"><Icon name={ICON[h.type]} size="sm" /></div>
        <div className="dt">{h.title}</div>
        <button className="dx" title="Remove" aria-label="Remove" onClick={() => forget(h.id)}><Icon name="x" size="sm" /></button>
        {h.desc && <div className="dd">{h.desc}</div>}
        <div className="dm">
          <span>{ago(h.at)}</span>
          {act && <button className="link-btn" onClick={() => { onClose(); act.run?.(); }}>{act.label}</button>}
        </div>
      </div>
    );
  };
  return (
    <aside ref={box} tabIndex={-1} className={`drawer${open ? " on" : ""}`} role="dialog" aria-label="Notifications" aria-hidden={!open} inert={!open}>
      <div className="dh">
        <b>Notifications</b>
        {past.length > 0 && <button className="link-btn" onClick={clearPast}>Clear all</button>}
      </div>
      <div className="dl">
        {past.length === 0 && <div className="empty"><Icon name="bell" /><div>You're all caught up</div><span className="small">Finished checks, resumes and other updates show up here.</span></div>}
        {today.length > 0 && <><div className="dg">Today</div>{today.map(item)}</>}
        {earlier.length > 0 && <><div className="dg">Earlier</div>{earlier.map(item)}</>}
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
