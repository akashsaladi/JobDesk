// Side notifications. They slide in from the right and stack (4 at most).
// Every one leaves by itself after a while, paused while the mouse is on it. The X closes
// one, and Esc closes them all. Nothing is lost: they are kept in the bell's list, with
// their buttons. Work that goes on moves there too, and its progress shows in the list.
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { Icon } from "../icons";
import { hidePaths } from "../os";
import { aiActions, aiProblem } from "./ai-errors";

export type NoteType = "ok" | "error" | "info" | "work";
export type NoteAction = { label: string; primary?: boolean; run?: () => void };
export type Note = { id: number; type: NoteType; title: string; desc?: string; code?: string; actions?: NoteAction[]; dur?: number; pct?: number; leaving?: boolean; /** Off the screen, while its work goes on: the bell's list shows it. */ tucked?: boolean };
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

/** How long a note stays on the screen. */
const STAYS: Record<NoteType, number> = { ok: 6000, info: 6000, error: 12000, work: 8000 };
const onScreen = () => notes.filter((x) => !x.leaving && !x.tucked);

export function notify(n: Omit<Note, "id">) {
  const id = seq++;
  notes = [{ ...n, id }, ...notes];
  // Keep the stack short: the oldest note leaves first.
  if (onScreen().length > 4) putAway(onScreen().at(-1)!.id);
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
/** Off the screen. Work that goes on stays in the bell's list until it is done. */
function putAway(id: number) {
  if (notes.find((x) => x.id === id)?.type !== "work") return close(id);
  notes = notes.map((x) => (x.id === id ? { ...x, leaving: true } : x));
  emit();
  setTimeout(() => { notes = notes.map((x) => (x.id === id ? { ...x, leaving: false, tucked: true } : x)); emit(); }, 280);
}
export const ok = (title: string, desc?: string, actions?: NoteAction[]) => notify({ type: "ok", title, desc, actions });
export const fail = (title: string, desc?: unknown, actions?: NoteAction[]) => notify({ type: "error", title, desc: plainError(desc), actions: [...aiActions(desc), ...(actions ?? [])] });
/** Engine errors are written for developers: keep the first sentence, with what the AI said
 *  after it, and hide file paths. A long one is cut between two words. */
export function plainError(e: unknown) {
  if (e == null || e === "") return undefined;
  const msg = e instanceof Error ? e.message : String(e);
  // A reason in plain words already, with what to do in its next sentences.
  const ai = aiProblem(msg);
  if (ai) return ai.message;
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
  const stays = n.dur ?? STAYS[n.type];
  // Counted here and not by the bar's animation: Windows can have animations switched off.
  const left = useRef(stays), over = useRef(false);
  useEffect(() => {
    const t = setInterval(() => { if (!over.current && (left.current -= 250) <= 0) { clearInterval(t); putAway(n.id); } }, 250);
    return () => clearInterval(t);
  }, [n.id]);
  return (
    <div className={`note ${n.type}${n.leaving ? " out" : ""}`} role={n.type === "error" ? "alert" : "status"} onMouseEnter={() => { over.current = true; }} onMouseLeave={() => { over.current = false; }}>
      <div className="nic"><Icon name={ICON[n.type]} /></div>
      <div className="nt">{n.title}</div>
      <button className="x" title="Close" aria-label="Close" onClick={() => putAway(n.id)}><Icon name="x" size="sm" /></button>
      {(n.desc || n.code) && <div className="nd">{n.desc}{n.code && <> <code>{n.code}</code></>}</div>}
      {n.type === "work" && <div className="np"><i style={{ width: `${n.pct ?? 5}%` }} /></div>}
      {!!n.actions?.length && (
        <div className="nacts">
          {n.actions.map((a) => (
            <button key={a.label} className={`btn${a.primary ? " primary" : ""}`} onClick={() => { close(n.id); a.run?.(); }}>{a.label}</button>
          ))}
        </div>
      )}
      {n.type !== "work" && <div className="timer" style={{ animationDuration: `${stays}ms` }} />}
    </div>
  );
}

export function Notifications() {
  const { notes } = useNotes();
  useEffect(() => {
    const esc = (e: KeyboardEvent) => {
      // Esc closes what is on top first: a dialog, a menu or the bell's list.
      if (e.key !== "Escape" || e.defaultPrevented || document.querySelector(".scrim.on, .drawer.on, .pswitch.on, [role=menu]:not([aria-hidden=true])")) return;
      onScreen().forEach((n) => putAway(n.id));
    };
    window.addEventListener("keydown", esc, true);
    return () => window.removeEventListener("keydown", esc, true);
  }, []);
  return <div className="notes" aria-live="polite">{notes.filter((n) => !n.tucked).map((n) => <NoteCard key={n.id} n={n} />)}</div>;
}

export function Bell({ onClick, open }: { onClick: () => void; open?: boolean }) {
  const { unread, notes } = useNotes();
  const busy = notes.filter((n) => n.type === "work" && !n.leaving).length;
  return (
    <button className={`tb-btn bell${open ? " on" : ""}${busy ? " busy" : ""}`} title={busy ? `Notifications · ${busy} running` : "Notifications"} aria-label={`Notifications${unread ? `, ${unread} new` : ""}${busy ? `, ${busy} running` : ""}`} aria-expanded={!!open} aria-haspopup="dialog" onClick={onClick}>
      <Icon name="bell" />
      {unread > 0 && <b style={{ display: "block" }}>{unread > 9 ? "9+" : unread}</b>}
    </button>
  );
}

const sameDay = (a: Date, b: Date) => a.toDateString() === b.toDateString();

/** The bell's list. Closes on a click outside it (not on the bell, which toggles it) or Esc. */
export function Drawer({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { past, notes } = useNotes();
  const running = notes.filter((n) => n.type === "work" && !(n.leaving && !n.tucked));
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
        {running.length > 0 && <><div className="dg">Running now</div>{running.map((n) => (
          <div key={n.id} className="di work">
            <div className="nic"><Icon name="loader" size="sm" className="spin" /></div>
            <div className="dt">{n.title}</div>
            {n.desc && <div className="dd">{n.desc}</div>}
            <div className="np"><i style={{ width: `${n.pct ?? 5}%` }} /></div>
            {n.actions?.map((a) => <div key={a.label} className="dm"><button className="link-btn" onClick={() => a.run?.()}>{a.label}</button></div>)}
          </div>
        ))}</>}
        {past.length === 0 && !running.length && <div className="empty"><Icon name="bell" /><div>You're all caught up</div><span className="small">Finished checks, resumes and other updates show up here.</span></div>}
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
