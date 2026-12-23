// Photos and pictures. Opens fitted to the window; pinch, Ctrl + wheel or the buttons
// zoom around the pointer, and dragging pans once the picture is bigger than the window.
// Double-click switches between fit and 100%.
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { Icon } from "../../icons";
import { onPinch } from "../pinch";
import { modKey } from "../../os";
import { FailBox } from "./common";

type View = { s: number; x: number; y: number };
const PAD = 24;
const STEPS = [0.1, 0.25, 0.33, 0.5, 0.67, 0.8, 1, 1.25, 1.5, 2, 3, 4, 6, 8];

export function ImageView({ src, path }: { src: string; path: string }) {
  const box = useRef<HTMLDivElement>(null);
  const [nat, setNat] = useState<{ w: number; h: number } | null>(null);
  const [failed, setFailed] = useState(false);
  const [view, setView] = useState<View>({ s: 1, x: 0, y: 0 });
  const [fit, setFit] = useState(true);
  const viewRef = useRef(view);
  viewRef.current = view;
  const drag = useRef<{ id: number; px: number; py: number; x: number; y: number } | null>(null);
  const [dragging, setDragging] = useState(false);

  const size = () => ({ cw: box.current?.clientWidth || 1, ch: box.current?.clientHeight || 1 });
  // Fit inside the window; small pictures (icons) are blown up a little so they're visible.
  const fitScale = () => {
    if (!nat) return 1;
    const { cw, ch } = size();
    const cap = Math.max(nat.w, nat.h) < 200 ? 200 / Math.max(nat.w, nat.h) : 1;
    return Math.max(0.01, Math.min((cw - 2 * PAD) / nat.w, (ch - 2 * PAD) / nat.h, cap));
  };
  const limits = () => { const f = fitScale(); return { min: Math.min(f, 1) / 4, max: Math.max(8, f) }; };

  // Centre the picture on an axis where it's smaller than the window, else keep the edges in.
  const place = (s: number, x: number, y: number): View => {
    if (!nat) return { s, x, y };
    const { cw, ch } = size();
    const iw = nat.w * s, ih = nat.h * s;
    const nx = iw <= cw ? (cw - iw) / 2 : Math.min(0, Math.max(cw - iw, x));
    const ny = ih <= ch ? (ch - ih) / 2 : Math.min(0, Math.max(ch - ih, y));
    return { s, x: nx, y: ny };
  };

  const zoomTo = (next: number, px?: number, py?: number) => {
    const { min, max } = limits();
    const { cw, ch } = size();
    const v = viewRef.current;
    const s = Math.min(max, Math.max(min, next));
    const ax = px ?? cw / 2, ay = py ?? ch / 2;
    const k = s / v.s;
    const nv = place(s, ax - (ax - v.x) * k, ay - (ay - v.y) * k);
    viewRef.current = nv;
    setView(nv);
    setFit(false);
  };

  const toFit = () => {
    const v = viewRef.current, nv = place(fitScale(), 0, 0);
    if (nv.s !== v.s || nv.x !== v.x || nv.y !== v.y) { viewRef.current = nv; setView(nv); }
    setFit(true);
  };

  // Fit once the size is known, and again when the window changes size while fitted.
  useLayoutEffect(() => { if (nat) toFit(); }, [nat]); // eslint-disable-line react-hooks/exhaustive-deps
  // The listeners below are bound once and call the latest versions through this ref.
  const live = useRef({ fit, toFit, place, zoomTo });
  live.current = { fit, toFit, place, zoomTo };
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const ro = new ResizeObserver(() => {
      const l = live.current;
      if (l.fit) { l.toFit(); return; }
      const v = viewRef.current, nv = l.place(v.s, v.x, v.y);
      if (nv.x !== v.x || nv.y !== v.y) { viewRef.current = nv; setView(nv); }
    });
    ro.observe(el);
    const unpinch = onPinch(el, (k, x, y) => live.current.zoomTo(viewRef.current.s * k, x, y));
    // A plain wheel or two-finger scroll pans a zoomed-in picture.
    const wheel = (e: WheelEvent) => {
      if (e.ctrlKey) return;
      e.preventDefault();
      const unit = e.deltaMode === 1 ? 16 : 1;
      const dx = (e.shiftKey && !e.deltaX ? e.deltaY : e.deltaX) * unit;
      const dy = (e.shiftKey && !e.deltaX ? 0 : e.deltaY) * unit;
      const v = viewRef.current, nv = live.current.place(v.s, v.x - dx, v.y - dy);
      if (nv.x !== v.x || nv.y !== v.y) { viewRef.current = nv; setView(nv); setFit(false); }
    };
    el.addEventListener("wheel", wheel, { passive: false });
    return () => { ro.disconnect(); unpinch(); el.removeEventListener("wheel", wheel); };
  }, []);

  const step = (dir: 1 | -1) => {
    const cur = view.s;
    const next = dir > 0 ? STEPS.find((z) => z > cur * 1.01) : [...STEPS].reverse().find((z) => z < cur * 0.99);
    zoomTo(next ?? (dir > 0 ? cur * 1.25 : cur / 1.25));
  };

  const big = !!nat && (nat.w * view.s > size().cw + 0.5 || nat.h * view.s > size().ch + 0.5);

  const down = (e: React.PointerEvent) => {
    if (e.button !== 0 || !big) return;
    e.preventDefault();
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    drag.current = { id: e.pointerId, px: e.clientX, py: e.clientY, x: view.x, y: view.y };
    setDragging(true);
  };
  const move = (e: React.PointerEvent) => {
    const d = drag.current;
    if (!d || d.id !== e.pointerId) return;
    const nv = place(viewRef.current.s, d.x + e.clientX - d.px, d.y + e.clientY - d.py);
    viewRef.current = nv;
    setView(nv);
    setFit(false);
  };
  const up = (e: React.PointerEvent) => {
    if (drag.current?.id !== e.pointerId) return;
    drag.current = null;
    setDragging(false);
  };
  const dbl = (e: React.MouseEvent) => {
    const r = box.current!.getBoundingClientRect();
    const f = fitScale();
    if (fit || Math.abs(view.s - f) < 0.001) zoomTo(f >= 1 ? f * 2 : 1, e.clientX - r.left, e.clientY - r.top);
    else toFit();
  };

  if (failed) return <FailBox path={path} title="Job Desk couldn't show this picture." detail="The file may be missing, damaged, or in a format this viewer can't read." />;

  return (
    <div className="fv">
      <div className="fv-tools" role="toolbar" aria-label="Zoom">
        <button className="btn ghost icon-btn" onClick={() => step(-1)} title={`Zoom out (or pinch, or ${modKey} + wheel)`} aria-label="Zoom out"><Icon name="min" size="sm" /></button>
        <button className="btn ghost fv-pct" onClick={toFit} title="Fit to the window">{fit ? "Fit" : `${Math.round(view.s * 100)}%`}</button>
        <button className="btn ghost icon-btn" onClick={() => step(1)} title={`Zoom in (or pinch, or ${modKey} + wheel)`} aria-label="Zoom in"><Icon name="plus" size="sm" /></button>
        {nat && <span className="small fv-info">{nat.w} × {nat.h}</span>}
      </div>
      <div ref={box} className={`fv-img${big ? " pannable" : ""}${dragging ? " dragging" : ""}`}
        onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up} onDoubleClick={dbl}>
        <img src={src} alt="" draggable={false}
          className={view.s >= 2 ? "pixelated" : undefined}
          style={nat ? { left: view.x, top: view.y, width: nat.w * view.s, height: nat.h * view.s } : { visibility: "hidden" }}
          onLoad={(e) => {
            const img = e.currentTarget;
            // An SVG without a size of its own reports 0 × 0; give it a sensible one.
            setNat({ w: img.naturalWidth || 300, h: img.naturalHeight || 150 });
          }}
          onError={() => setFailed(true)} />
        {!nat && <div className="fv-center fv-over"><Icon name="loader" className="fv-spin" /><span className="small">Opening the picture…</span></div>}
      </div>
    </div>
  );
}
