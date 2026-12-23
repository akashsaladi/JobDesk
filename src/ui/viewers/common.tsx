// Bits shared by the viewers: loading a file, the error and loading states, and a
// zoomable scroll box (pinch, Ctrl + wheel and the − / + buttons).
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { openPath, revealItemInDir } from "@tauri-apps/plugin-opener";
import { Icon } from "../../icons";
import { fail, plainError } from "../notify";
import { onPinch } from "../pinch";
import { isPhone, modKey } from "../../os";
import { extOf } from "./kinds";

export const showInFolder = (path: string) => revealItemInDir(path).catch((e) => fail("Could not show the file", e));

// Programs and scripts. Some are shown as text, but Windows is never asked to open them.
const PROGRAMS = new Set(
  ("exe bat cmd com vbs vbe js jse wsf wsh hta lnk ps1 psm1 msi msix scr pif cpl reg jar " +
    "msp msc appx appxbundle msixbundle appref-ms application url scf inf py pyw mjs cjs sh").split(" "),
);

// Types another app may open. Keep in step with the opener:allow-open-path scope in
// src-tauri/capabilities/default.json, which is what actually lets them through.
const OPENABLE = new Set(
  ("pdf tex md markdown bib sty cls docx doc xlsx xls pptx ppt rtf odt ods odp csv tsv txt log json yml yaml xml " +
    "ini cfg css ts tsx html htm png jpg jpeg gif webp bmp svg ico avif mp4 webm mov m4v mp3 wav ogg m4a").split(" "),
);

export const isProgram = (path: string) => PROGRAMS.has(extOf(path));
export const canOpenElsewhere = (path: string) => !isProgram(path) && OPENABLE.has(extOf(path));

export async function openElsewhere(path: string) {
  if (isProgram(path)) { fail("Job Desk won't run programs or scripts", "Use Show in folder if you need the file."); return; }
  if (!canOpenElsewhere(path)) { fail("Job Desk can't pass this kind of file to another app", "Use Show in folder and open it from there."); return; }
  await openPath(path).catch((e) => fail("No other app could open this file", e));
}

/** Runs a loader once per file; the result or the error lands in state. */
export function useLoad<T>(load: () => Promise<T>, deps: unknown[]) {
  const [state, setState] = useState<{ data?: T; error?: string }>({});
  useEffect(() => {
    let gone = false;
    setState({});
    load().then(
      (data) => { if (!gone) setState({ data }); },
      (e) => { if (!gone) setState({ error: plainError(e) || "Unknown error" }); },
    );
    return () => { gone = true; };
  }, deps); // eslint-disable-line react-hooks/exhaustive-deps
  return state;
}

export function Loading({ what = "file" }: { what?: string }) {
  return <div className="fv-center"><Icon name="loader" className="fv-spin" /><span className="small">Opening the {what}…</span></div>;
}

export function FailBox({ path, title, detail }: { path: string; title: string; detail?: string }) {
  const canOpen = !isPhone && canOpenElsewhere(path);
  return (
    <div className="fv-center">
      <Icon name="alert" size="lg" />
      <b>{title}</b>
      {detail && <span className="small fv-detail">{detail}</span>}
      <div className="fv-actions">
        {canOpen && <button className="btn" onClick={() => openElsewhere(path)}><Icon name="ext" size="sm" />Open with another app</button>}
        <button className={`${canOpen ? "btn ghost" : "btn"} pc-only`} onClick={() => showInFolder(path)}><Icon name="folder" size="sm" />Show in folder</button>
      </div>
    </div>
  );
}

const STEPS = [0.5, 0.67, 0.8, 0.9, 1, 1.1, 1.25, 1.5, 1.75, 2, 2.5, 3];
const MIN = 0.3, MAX = 4;
const clamp = (z: number) => Math.min(MAX, Math.max(MIN, z));

/**
 * A scroll box whose content zooms with CSS zoom. Zooming keeps the spot under the
 * pointer (or the middle of the box, for the buttons) where it was.
 */
export function Zoomable({ children, info, className = "" }: { children: ReactNode; info?: ReactNode; className?: string }) {
  const scroller = useRef<HTMLDivElement>(null);
  const [zoom, setZoom] = useState(1);
  const zoomRef = useRef(1);
  const anchor = useRef<{ x: number; y: number; cx: number; cy: number } | null>(null);

  const zoomAt = (next: number, x: number, y: number) => {
    const el = scroller.current;
    const z = zoomRef.current;
    next = Math.round(clamp(next) * 1000) / 1000;
    if (!el || next === z) return;
    // The point under (x, y) in unzoomed content pixels; put it back there after the zoom.
    // If the last zoom hasn't been laid out yet, the scroll position is stale: keep its point.
    const a = anchor.current;
    anchor.current = a ? { ...a, x, y } : { x, y, cx: (el.scrollLeft + x) / z, cy: (el.scrollTop + y) / z };
    zoomRef.current = next;
    setZoom(next);
  };

  useLayoutEffect(() => {
    const el = scroller.current, a = anchor.current;
    anchor.current = null;
    if (!el || !a) return;
    el.scrollLeft = a.cx * zoom - a.x;
    el.scrollTop = a.cy * zoom - a.y;
  }, [zoom]);

  useEffect(() => {
    const el = scroller.current;
    if (!el) return;
    return onPinch(el, (k, x, y) => zoomAt(zoomRef.current * k, x, y));
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const step = (dir: 1 | -1) => {
    const el = scroller.current;
    if (!el) return;
    const cur = zoomRef.current;
    const next = dir > 0 ? STEPS.find((z) => z > cur + 0.01) : [...STEPS].reverse().find((z) => z < cur - 0.01);
    if (next) zoomAt(next, el.clientWidth / 2, el.clientHeight / 2);
  };

  return (
    <div className="fv">
      <div className="fv-tools" role="toolbar" aria-label="Zoom">
        <button className="btn ghost icon-btn" onClick={() => step(-1)} title={`Zoom out (or pinch, or ${modKey} + wheel)`} aria-label="Zoom out"><Icon name="min" size="sm" /></button>
        <button className="btn ghost fv-pct" onClick={() => { const el = scroller.current; if (el) zoomAt(1, el.clientWidth / 2, 0); }} title="Back to 100%">{Math.round(zoom * 100)}%</button>
        <button className="btn ghost icon-btn" onClick={() => step(1)} title={`Zoom in (or pinch, or ${modKey} + wheel)`} aria-label="Zoom in"><Icon name="plus" size="sm" /></button>
        {info && <span className="small fv-info">{info}</span>}
      </div>
      <div ref={scroller} className="fv-scroll">
        <div className={`fv-zoom ${className}`} style={{ zoom }}>{children}</div>
      </div>
    </div>
  );
}
