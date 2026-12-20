// PDFs drawn with pdf.js instead of the browser's PDF viewer: the editor preview, the job
// page and the reader. In the editor it can tell where you double-click (for jumping to
// the source) and mark a spot
// (for jumping from the source). A new PDF is drawn off screen and swapped in at the
// same scroll position, so recompiling while typing doesn't flicker or jump.
import { useEffect, useRef, useState } from "react";
import * as pdfjs from "pdfjs-dist";
import workerUrl from "pdfjs-dist/build/pdf.worker.min.mjs?url";
import { Icon } from "../icons";

pdfjs.GlobalWorkerOptions.workerSrc = workerUrl;

/** A rectangle on a page, in PDF points from the page's top-left corner. */
export type PdfMark = { page: number; x: number; y: number; w: number; h: number; key: number };
type Zoom = "fit" | number;
const STEPS = [0.5, 0.67, 0.8, 0.9, 1, 1.1, 1.25, 1.5, 1.75, 2, 2.5, 3];
const GAP = 16;

export function PdfView({ src, stamp, mark, onPick, selectable }: {
  src: string; stamp: number; mark?: PdfMark | null;
  onPick?: (p: { page: number; x: number; y: number }) => void;
  /** Lay pdf.js's text layer over each page so text can be selected and copied. */
  selectable?: boolean;
}) {
  const scroller = useRef<HTMLDivElement>(null);
  const pagesBox = useRef<HTMLDivElement>(null);
  const [doc, setDoc] = useState<pdfjs.PDFDocumentProxy | null>(null);
  const [failed, setFailed] = useState(false);
  const [zoom, setZoom] = useState<Zoom>("fit");
  const [width, setWidth] = useState(0);
  const [scale, setScale] = useState(1);
  const [pageCount, setPageCount] = useState(0);
  const scaleRef = useRef(1);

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
        const canvas = document.createElement("canvas");
        canvas.width = Math.floor(vp.width * dpr);
        canvas.height = Math.floor(vp.height * dpr);
        box.appendChild(canvas);
        frag.appendChild(box);
        await page.render({ canvas, viewport: page.getViewport({ scale: s * dpr }) }).promise;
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
      const el = scroller.current;
      const ratio = scaleRef.current ? s / scaleRef.current : 1;
      const top = el.scrollTop * ratio, left = el.scrollLeft * ratio;
      pagesBox.current.replaceChildren(frag);
      el.scrollTop = top; el.scrollLeft = left;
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

  const pick = (e: React.MouseEvent) => {
    const page = (e.target as HTMLElement).closest<HTMLElement>(".pdfv-page");
    if (!page || !onPick) return;
    const r = page.getBoundingClientRect();
    const s = scaleRef.current;
    onPick({ page: Number(page.dataset.page), x: (e.clientX - r.left) / s, y: (e.clientY - r.top) / s });
  };

  const step = (dir: 1 | -1) => {
    const cur = zoom === "fit" ? scale : zoom;
    const next = dir > 0 ? STEPS.find((z) => z > cur + 0.01) : [...STEPS].reverse().find((z) => z < cur - 0.01);
    if (next) setZoom(next);
  };

  if (failed && !doc) return <div className="pdfv-fail"><Icon name="alert" /><b>Job Desk couldn't open this PDF.</b><span className="small">The file may be missing, still being written, or damaged. Try again in a moment.</span></div>;

  return (
    <div className="pdfv">
      <div className="pdfv-tools" role="toolbar" aria-label="PDF zoom">
        <button className="btn ghost icon-btn" onClick={() => step(-1)} title="Zoom out" aria-label="Zoom out"><Icon name="min" size="sm" /></button>
        <button className="btn ghost" onClick={() => setZoom("fit")} title="Fit the page to the width" style={{ minWidth: 58 }}>{zoom === "fit" ? "Fit" : `${Math.round(scale * 100)}%`}</button>
        <button className="btn ghost icon-btn" onClick={() => step(1)} title="Zoom in" aria-label="Zoom in"><Icon name="plus" size="sm" /></button>
        {pageCount > 0 && <span className="small" style={{ padding: "0 6px" }}>{pageCount} {pageCount === 1 ? "page" : "pages"}</span>}
      </div>
      <div ref={scroller} className="pdfv-scroll" onDoubleClick={pick} title={onPick ? "Double-click to find this spot in the source" : undefined}>
        <div ref={pagesBox} />
      </div>
    </div>
  );
}
