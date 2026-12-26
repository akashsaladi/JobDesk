// Small shared pieces: dialogs, avatars, status chips, score, empty states.
import { useEffect, useRef, useState, type KeyboardEvent as KeyPress, type ReactNode } from "react";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { Icon } from "../icons";
import { colorsFor, initials } from "../state";
import { isPhone } from "../os";
import { fitBand } from "../fit";

/** A pop-up. "sheet" slides down from the toolbar (forms); "alert" sits in the middle (yes/no). */
export function Dialog({ open, onClose, kind = "sheet", wide, className = "", children, label }: { open: boolean; onClose: () => void; kind?: "sheet" | "alert"; wide?: boolean; className?: string; children: ReactNode; label: string }) {
  const box = useRef<HTMLDivElement>(null);
  // Screens pass a new function each time they draw. Starting over for that would take the
  // cursor out of the field someone is typing in.
  const close = useRef(onClose);
  close.current = onClose;
  useEffect(() => {
    if (!open) return;
    const prev = document.activeElement as HTMLElement | null;
    // On a phone, focusing a field would bring the keyboard up over the dialog.
    const t = setTimeout(() => (isPhone ? box.current : box.current?.querySelector<HTMLElement>("input, textarea, select, button.primary, button"))?.focus(), 30);
    const key = (e: KeyboardEvent) => { if (e.key === "Escape") close.current(); };
    window.addEventListener("keydown", key);
    return () => { clearTimeout(t); window.removeEventListener("keydown", key); prev?.focus?.(); };
  }, [open]);
  return (
    <div className={`scrim${kind === "sheet" ? " sheet-mode" : ""}${open ? " on" : ""}`} onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div className={`dialog${wide ? " wide" : ""}${className ? ` ${className}` : ""}`} ref={box} tabIndex={-1} role="dialog" aria-modal="true" aria-label={label}>
        {open && children}
      </div>
    </div>
  );
}

export function Avatar({ id, name, size, className = "" }: { id: string; name: string; size?: "lg"; className?: string }) {
  const [a, b] = colorsFor(id || name);
  return <span className={`avatar${size ? " " + size : ""} ${className}`} style={{ background: `linear-gradient(135deg, ${a}, ${b})`, color: "#fff" }}>{initials(name)}</span>;
}

const STATUS: Record<string, [string, string]> = {
  Evaluated: ["c-ready", "Not applied yet"], Applied: ["c-applied", "Applied"], Responded: ["c-info", "They replied"],
  Assessment: ["c-info", "Test or task"], Interview: ["c-info", "Interview"], Offer: ["c-applied", "Offer"], Hired: ["c-applied", "Hired"],
  Rejected: ["c-bad", "Not selected"], Discarded: ["c-neutral", "Closed"], SKIP: ["c-neutral", "Skipped"], Speculative: ["c-info", "Pitch sent"],
};
/** Tracker states in plain words. The engine's own name stays in the tooltip. */
export function StatusChip({ status }: { status: string }) {
  const [cls, label] = STATUS[status] ?? ["c-neutral", status || "Unknown"];
  return <span className={`chip ${cls}`} title={status}>{label}</span>;
}
export const statusLabel = (s: string) => STATUS[s]?.[1] ?? s;

export function Score({ value }: { value: number | null }) {
  const { label, tone } = fitBand(value);
  // The colour alone says nothing to someone who can't see it.
  const said = value == null ? "Fit not checked" : `Fit ${value} out of 5, ${label.toLowerCase()}`;
  return <span className="score" style={{ color: tone }} role="img" aria-label={said} title={said}>{value == null ? "–" : value.toFixed(1)}</span>;
}

/** For a row or a card that opens something: the mouse, Enter and Space all work. */
export const asButton = (run: () => void) => ({
  role: "button", tabIndex: 0, onClick: run,
  onKeyDown: (e: KeyPress) => { if (e.target === e.currentTarget && (e.key === "Enter" || e.key === " ")) { e.preventDefault(); if (!e.repeat) run(); } },
});

export function Empty({ icon, title, children }: { icon: string; title: string; children?: ReactNode }) {
  return (
    <div className="empty-state">
      <div className="badge b-brand"><Icon name={icon} size="lg" /></div>
      <h2>{title}</h2>
      {children}
    </div>
  );
}

export function Skeleton({ rows = 3 }: { rows?: number }) {
  return <div className="stack" style={{ gap: 10 }}>{Array.from({ length: rows }, (_, i) => <div key={i} className="sk" />)}</div>;
}

export const companyMark = (c: string) => initials(c).slice(0, 2);

/**
 * A PDF in the built-in viewer, opened at the zoom that fits the page to the frame's width.
 * The viewer ignores fit-width hints, but always honours a number, so measure and compute it.
 * An A4 or Letter page is about 800 CSS px wide at 100%; the viewer keeps ~40 px of margin and scrollbar.
 */
export function PdfFrame({ src, title, stamp }: { src: string; title: string; stamp?: number }) {
  const box = useRef<HTMLDivElement>(null);
  const [zoom, setZoom] = useState(0);
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    let t = 0;
    const fit = () => { const w = el.clientWidth; if (w > 0) setZoom((z) => { const n = Math.max(25, Math.floor(((w - 44) / 800) * 100)); return Math.abs(n - z) >= 4 ? n : z; }); };
    const ro = new ResizeObserver(() => { clearTimeout(t); t = window.setTimeout(fit, 150); });
    ro.observe(el); fit();
    return () => { ro.disconnect(); clearTimeout(t); };
  }, []);
  return (
    <div ref={box} style={{ width: "100%", height: "100%" }}>
      {zoom > 0 && <iframe key={`${zoom}-${stamp ?? 0}`} className="pdf-frame" src={`${src}#zoom=${zoom}&navpanes=0`} title={title} />}
    </div>
  );
}

/** Windows has no title bar here, so the app draws its own buttons. macOS and Linux keep theirs. */
export function WindowButtons() {
  const w = getCurrentWindow();
  return (
    <div className="wincontrols">
      <button title="Minimise" onClick={() => w.minimize()}><Icon name="min" size="sm" /></button>
      <button title="Maximise" onClick={() => w.toggleMaximize()}><Icon name="max" size="sm" /></button>
      <button title="Close" onClick={() => w.close()}><Icon name="x" size="sm" /></button>
    </div>
  );
}
