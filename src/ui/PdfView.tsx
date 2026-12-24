// PDFs drawn with pdf.js instead of the browser's PDF viewer: the editor preview, the job
// page and the reader. In the editor it can tell where you double-click (for jumping to
// the source) and mark a spot
// (for jumping from the source). A new PDF is drawn off screen and swapped in at the
// same scroll position, so recompiling while typing doesn't flicker or jump.
import { useEffect, useRef, useState } from "react";
import * as pdfjs from "pdfjs-dist/legacy/build/pdf.mjs";
import workerUrl from "pdfjs-dist/legacy/build/pdf.worker.min.mjs?url";
import { Icon } from "../icons";
import { onPinch } from "./pinch";
import { glassReveal, snap } from "./glass-reveal";
import { wordsOf, type PageWord } from "./tex-words";

pdfjs.GlobalWorkerOptions.workerSrc = workerUrl;

/** A rectangle on a page, in PDF points from the page's top-left corner. */
export type PdfMark = { page: number; x: number; y: number; w: number; h: number; key: number };
type Zoom = "fit" | number;
const STEPS = [0.5, 0.67, 0.8, 0.9, 1, 1.1, 1.25, 1.5, 1.75, 2, 2.5, 3];
const GAP = 16;
const MIN = 0.3, MAX = 4;

/** So it is plain that a new PDF has arrived: it comes through liquid glass (glass-reveal.ts).
 *  Where that can't be drawn, it comes out of a blur from the middle while the old one melts. */
function reveal(el: HTMLElement, box: HTMLElement, old: HTMLElement, before: HTMLCanvasElement | null) {
  const now = box.querySelector<HTMLElement>(".pdfv-pages");
  if (!now || matchMedia("(prefers-reduced-motion: reduce)").matches) return;
  try { if (before && glassReveal(el, box, before, snap(el, now))) return; } catch { /* the blur, then */ }
  const x = `${el.scrollLeft + el.clientWidth / 2}px`, y = `${el.scrollTop + el.clientHeight / 2}px`;
  old.classList.add("pdfv-old");
  old.style.setProperty("--pdf-x", x); old.style.setProperty("--pdf-y", y);
  now.style.transformOrigin = `${x} ${y}`;
  box.append(old);
  const far = Math.hypot(el.clientWidth, el.clientHeight) / 2 + 40;
  now.animate([{ filter: "blur(18px)", transform: "scale(.985)" }, { filter: "blur(9px)", offset: 0.35 }, { filter: "blur(0)", transform: "none" }], { duration: 1400, easing: "cubic-bezier(.22, .8, .3, 1)" });
  const done = old.animate([{ "--pdf-r": "-180px", filter: "blur(0)" }, { "--pdf-r": `${far}px`, filter: "blur(10px)" }] as unknown as Keyframe[], { duration: 1200, easing: "cubic-bezier(.45, 0, .25, 1)", fill: "forwards" });
  done.onfinish = done.oncancel = () => old.remove();
}

/** The word at a spot on a page (PDF points from the top left), with its line's other words. */
async function wordAt(doc: pdfjs.PDFDocumentProxy, n: number, x: number, y: number): Promise<PageWord | null> {
  const page = await doc.getPage(n), vp = page.getViewport({ scale: 1 });
  const { items } = await page.getTextContent();
  const all = items.flatMap((i) => {
    if (!("str" in i) || !i.str) return [];
    const t = pdfjs.Util.transform(vp.transform, i.transform), h = Math.hypot(t[2], t[3]);
    return [{ str: i.str, x: t[4], y: t[5], w: i.width, h }];
  });
  const hit = all.filter((i) => i.str.trim() && y > i.y - i.h * 1.05 && y < i.y + i.h * 0.4)
    .map((i) => ({ i, d: x < i.x ? i.x - x : x > i.x + i.w ? x - i.x - i.w : 0 })).sort((a, b) => a.d - b.d)[0];
  if (!hit || hit.d > 12) return null;
  // Everything on that printed line, from left to right, as one text.
  const line = all.filter((i) => Math.abs(i.y - hit.i.y) < Math.max(1.5, hit.i.h * 0.25)).sort((a, b) => a.x - b.x);
  let text = "", spot = 0, end = -Infinity;
  for (const i of line) {
    if (text && i.x - end > i.h * 0.12 && !/\s$/.test(text)) text += " ";
    if (i === hit.i) spot = text.length + lettersTo(i.str, i.w ? (x - i.x) / i.w : 0);
    text += i.str; end = i.x + i.w;
  }
  const words = wordsOf(text);
  if (!words.length) return null;
  const gap = (w: { text: string; from: number }) => (spot < w.from ? w.from - spot : Math.max(0, spot - w.from - w.text.length));
  const index = words.reduce((b, w, k) => (gap(w) < gap(words[b]) ? k : b), 0);
  return { words: words.map((w) => w.text), index, at: Math.max(0, Math.min(words[index].text.length, spot - words[index].from)) };
}
/** How many letters of a text fit in this part of its width. */
function lettersTo(text: string, part: number) {
  const g = (pen ??= document.createElement("canvas").getContext("2d")!);
  g.font = '40px "Latin Modern Roman", "CMU Serif", "Times New Roman", serif';
  const width = g.measureText(text).width * Math.max(0, Math.min(1, part));
  let n = 0;
  while (n < text.length && g.measureText(text.slice(0, n + 1)).width - g.measureText(text[n]).width / 2 <= width) n++;
  return n;
}
let pen: CanvasRenderingContext2D | null = null;

export function PdfView({ src, stamp, mark, onPick, selectable }: {
  src: string; stamp: number; mark?: PdfMark | null;
  onPick?: (p: { page: number; x: number; y: number; word: PageWord | null }) => void;
  /** Lay pdf.js's text layer over each page so text can be selected and copied. */
  selectable?: boolean;
}) {
  const scroller = useRef<HTMLDivElement>(null);
  const pagesBox = useRef<HTMLDivElement>(null);
  const [doc, setDoc] = useState<pdfjs.PDFDocumentProxy | null>(null);
  const [failed, setFailed] = useState(false);
  const [zoom, setZoom] = useState<Zoom>("fit");
  const zoomRef = useRef<Zoom>("fit");
  zoomRef.current = zoom;
  const [width, setWidth] = useState(0);
  const [scale, setScale] = useState(1);
  const [pageCount, setPageCount] = useState(0);
  const scaleRef = useRef(1);
  const shown = useRef<{ src: string; doc: pdfjs.PDFDocumentProxy } | null>(null); // what is on screen
  // ax/ay: pointer in the scroll box; cx/cy: same point in the pages box (transform origin);
  // page/px/py: the page under the pointer and the spot on it in PDF points.
  // f is relative to base, the scale the pages on screen were drawn at.
  type Pinch = { f: number; base: number; ax: number; ay: number; cx: number; cy: number; page: number; px: number; py: number };
  const gesture = useRef<Pinch | null>(null); // fingers still moving
  const pending = useRef<Pinch | null>(null); // finished, waiting for the redraw
  const pinchTimer = useRef(0);

  // The box's width, for "fit to width".
  useEffect(() => {
    const el = scroller.current;
    if (!el) return;
    let t = 0;
    const ro = new ResizeObserver(() => { clearTimeout(t); t = window.setTimeout(() => setWidth(el.clientWidth), 120); });
    ro.observe(el); setWidth(el.clientWidth);
    return () => { ro.disconnect(); clearTimeout(t); };
  }, []);

  // Load the PDF. The previous one stays on screen until the new one is drawn.
  useEffect(() => {
    let gone = false;
    let task: pdfjs.PDFDocumentLoadingTask | null = null;
    (async () => {
      try {
        const res = await fetch(`${src}${src.includes("?") ? "&" : "?"}v=${stamp}`, { cache: "no-store" });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const data = new Uint8Array(await res.arrayBuffer());
        task = pdfjs.getDocument({ data });
        const d = await task.promise;
        if (gone) { d.loadingTask.destroy(); return; }
        setDoc(d);
        setFailed(false);
      } catch {
        if (!gone) setFailed(true);
      }
    })();
    return () => { gone = true; };
  }, [src, stamp]);
  // Old documents are freed once the new one is on screen, or when the view closes.
  const loaded = useRef<pdfjs.PDFDocumentProxy[]>([]);
  useEffect(() => { if (doc) loaded.current.push(doc); }, [doc]);
  const retire = (keep: pdfjs.PDFDocumentProxy | null) => {
    loaded.current = loaded.current.filter((d) => { if (d === keep) return true; d.loadingTask.destroy(); return false; });
  };
  useEffect(() => () => retire(null), []);

  // Draw every page at the current zoom, then swap the new pages in.
  useEffect(() => {
    if (!doc || !pagesBox.current || !scroller.current || width <= 0) return;
    let gone = false;
    (async () => {
      const first = await doc.getPage(1);
      const base = first.getViewport({ scale: 1 });
      const s = zoom === "fit" ? Math.max(0.3, (width - 2 * GAP) / base.width) : zoom;
      const dpr = window.devicePixelRatio || 1;
      // Each page's canvas is capped (fewer pixels per page for long PDFs) so a big
      // document at high zoom doesn't run the window out of memory.
      const pixelCap = Math.min(16e6, Math.max(2.5e6, 120e6 / doc.numPages));
      const frag = document.createElement("div");
      frag.className = "pdfv-pages";
      for (let n = 1; n <= doc.numPages; n++) {
        const page = n === 1 ? first : await doc.getPage(n);
        const vp = page.getViewport({ scale: s });
        const box = document.createElement("div");
        box.className = "pdfv-page";
        box.dataset.page = String(n);
        box.style.width = `${Math.floor(vp.width)}px`;
        box.style.height = `${Math.floor(vp.height)}px`;
        const r = Math.min(dpr, Math.sqrt(pixelCap / (vp.width * vp.height)));
        const canvas = document.createElement("canvas");
        canvas.width = Math.floor(vp.width * r);
        canvas.height = Math.floor(vp.height * r);
        box.appendChild(canvas);
        frag.appendChild(box);
        await page.render({ canvas, viewport: page.getViewport({ scale: s * r }) }).promise;
        if (gone) return;
        if (selectable) {
          const layer = document.createElement("div");
          layer.className = "textLayer";
          box.style.setProperty("--total-scale-factor", String(s));
          box.appendChild(layer);
          await new pdfjs.TextLayer({ textContentSource: page.streamTextContent(), container: layer, viewport: vp }).render();
          if (gone) return;
        }
      }
      if (gone || !pagesBox.current || !scroller.current) return;
      // Keep the reader's place: same spot on the page, even if the zoom changed.
      // After a pinch, keep the spot that was under the fingers.
      const el = scroller.current;
      const ratio = scaleRef.current ? s / scaleRef.current : 1;
      const a = pending.current;
      pending.current = null;
      let top = el.scrollTop * ratio, left = el.scrollLeft * ratio;
      const old = pagesBox.current.querySelector<HTMLElement>(".pdfv-pages:not(.pdfv-old)");
      // The same file made again, not only a zoom or another file. Its size may differ: the pane
      // can get wider or narrower just as the new PDF arrives. Not in the middle of a pinch.
      const fresh = !!old && shown.current?.src === src && shown.current.doc !== doc && !a;
      shown.current = { src, doc };
      const before = fresh && !matchMedia("(prefers-reduced-motion: reduce)").matches ? snap(el, old) : null;
      pagesBox.current.replaceChildren(frag);
      pagesBox.current.style.transform = "";
      const target = a && frag.querySelector<HTMLElement>(`.pdfv-page[data-page="${a.page}"]`);
      if (a && target) {
        // Pages are centred, so place the remembered spot on its page back under the pointer.
        const pr = target.getBoundingClientRect(), sr = el.getBoundingClientRect();
        left = pr.left - sr.left + el.scrollLeft + a.px * s - a.ax;
        top = pr.top - sr.top + el.scrollTop + a.py * s - a.ay;
      }
      el.scrollTop = top; el.scrollLeft = left;
      if (fresh && !gesture.current) reveal(el, pagesBox.current, old, before);
      // Fingers still moving over pages that were just redrawn: carry on from the new size.
      const g = gesture.current;
      if (g) {
        g.f = (g.f * g.base) / s; g.base = s;
        g.cx = el.scrollLeft + g.ax; g.cy = el.scrollTop + g.ay;
        pagesBox.current.style.transformOrigin = `${g.cx}px ${g.cy}px`;
        pagesBox.current.style.transform = `scale(${g.f})`;
      }
      scaleRef.current = s;
      setScale(s);
      setPageCount(doc.numPages);
      retire(doc);
    })().catch(() => { if (!gone) setFailed(true); });
    return () => { gone = true; };
  }, [doc, zoom, width, selectable]);

  // Show a spot the editor asked for: scroll it into view and flash a box around it.
  useEffect(() => {
    if (!mark || !pagesBox.current || !scroller.current) return;
    const page = pagesBox.current.querySelector<HTMLElement>(`.pdfv-page[data-page="${mark.page}"]`);
    if (!page) return;
    page.querySelectorAll(".pdfv-mark").forEach((m) => m.remove());
    const s = scaleRef.current;
    const box = document.createElement("div");
    box.className = "pdfv-mark";
    Object.assign(box.style, { left: `${mark.x * s - 3}px`, top: `${mark.y * s - 2}px`, width: `${mark.w * s + 6}px`, height: `${mark.h * s + 4}px` });
    page.appendChild(box);
    const el = scroller.current;
    const y = page.offsetTop + mark.y * s;
    if (y < el.scrollTop + 40 || y > el.scrollTop + el.clientHeight - 60) el.scrollTo({ top: Math.max(0, y - el.clientHeight / 3), behavior: "smooth" });
    const t = window.setTimeout(() => box.remove(), 2400);
    return () => clearTimeout(t);
  }, [mark?.key]); // eslint-disable-line react-hooks/exhaustive-deps

  // Pinch: scale the drawn pages with CSS while the fingers move (instant), then
  // redraw sharp at the new zoom once they stop.
  useEffect(() => {
    const el = scroller.current;
    if (!el) return;
    return onPinch(el, (k, x, y) => {
      const box = pagesBox.current;
      if (!box) return;
      // A pinch that starts before the last one is redrawn carries on from it.
      const p = (gesture.current ??= pending.current ? { ...pending.current } : startPinch(el, box, x, y, scaleRef.current));
      p.f = Math.min(MAX / p.base, Math.max(MIN / p.base, p.f * k));
      box.style.transformOrigin = `${p.cx}px ${p.cy}px`;
      box.style.transform = `scale(${p.f})`;
      clearTimeout(pinchTimer.current);
      pinchTimer.current = window.setTimeout(() => {
        const g = gesture.current;
        gesture.current = null;
        if (!g) return;
        if (Math.abs(g.f - 1) < 0.01 && !pending.current) { box.style.transform = ""; return; }
        const next = Math.round(g.base * g.f * 100) / 100;
        if (next === zoomRef.current) { box.style.transform = ""; pending.current = null; return; }
        pending.current = g;
        setZoom(next);
      }, 180);
    });
  }, []);
  useEffect(() => () => clearTimeout(pinchTimer.current), []);
  const startPinch = (el: HTMLElement, box: HTMLElement, x: number, y: number, s: number): Pinch => {
    const sr = el.getBoundingClientRect();
    const pages = [...box.querySelectorAll<HTMLElement>(".pdfv-page")];
    // The page under the pointer, or the nearest one above/below it.
    let best = pages[0], dist = Infinity;
    for (const pg of pages) {
      const r = pg.getBoundingClientRect();
      const d = sr.top + y < r.top ? r.top - (sr.top + y) : sr.top + y > r.bottom ? sr.top + y - r.bottom : 0;
      if (d < dist) { dist = d; best = pg; }
    }
    const r = best?.getBoundingClientRect();
    return { f: 1, base: s, ax: x, ay: y, cx: el.scrollLeft + x, cy: el.scrollTop + y,
      page: Number(best?.dataset.page ?? 1), px: r ? (sr.left + x - r.left) / s : 0, py: r ? (sr.top + y - r.top) / s : 0 };
  };

  const pick = (e: React.MouseEvent) => {
    const page = (e.target as HTMLElement).closest<HTMLElement>(".pdfv-page");
    if (!page || !onPick) return;
    const r = page.getBoundingClientRect();
    const s = scaleRef.current;
    const p = { page: Number(page.dataset.page), x: (e.clientX - r.left) / s, y: (e.clientY - r.top) / s };
    (doc ? wordAt(doc, p.page, p.x, p.y) : Promise.resolve(null)).catch(() => null).then((word) => onPick({ ...p, word }));
  };

  const step = (dir: 1 | -1) => {
    const cur = zoom === "fit" ? scale : zoom;
    const next = dir > 0 ? STEPS.find((z) => z > cur + 0.01) : [...STEPS].reverse().find((z) => z < cur - 0.01);
    if (next) setZoom(next);
  };

  // The scroll box always stays mounted (the pinch and resize listeners are bound to it),
  // so a failed first load is shown on top of it.
  const broken = failed && !doc;
  return (
    <div className="pdfv">
      {broken && <div className="pdfv-fail" style={{ position: "absolute", inset: 0, zIndex: 4, background: "var(--subtle)" }}><Icon name="alert" /><b>Job Desk couldn't open this PDF.</b><span className="small">The file may be missing, still being written, or damaged. Try again in a moment.</span></div>}
      <div className="pdfv-tools" role="toolbar" aria-label="PDF zoom" hidden={broken}>
        <button className="btn ghost icon-btn" onClick={() => step(-1)} title="Zoom out" aria-label="Zoom out"><Icon name="min" size="sm" /></button>
        <button className="btn ghost" onClick={() => setZoom("fit")} title="Fit the page to the width" style={{ minWidth: 58 }}>{zoom === "fit" ? "Fit" : `${Math.round(scale * 100)}%`}</button>
        <button className="btn ghost icon-btn" onClick={() => step(1)} title="Zoom in" aria-label="Zoom in"><Icon name="plus" size="sm" /></button>
        {pageCount > 0 && <span className="small" style={{ padding: "0 6px" }}>{pageCount} {pageCount === 1 ? "page" : "pages"}</span>}
      </div>
      <div ref={scroller} className="pdfv-scroll" onDoubleClick={pick} title={onPick ? "Double-click a word to go to it in the LaTeX" : undefined}>
        <div ref={pagesBox} style={{ position: "relative", minWidth: "100%", width: "max-content" }} />
      </div>
    </div>
  );
}
