// The reader's window: a bar with the file name, Print and Show in folder, and the
// pages below (zoom and page count sit on the pages, as in the editor's preview).
// Esc or the back arrow closes it. Text can be selected and copied.
import { useEffect, useState } from "react";
import { convertFileSrc } from "@tauri-apps/api/core";
import { revealItemInDir } from "@tauri-apps/plugin-opener";
import * as pdfjs from "pdfjs-dist";
import { Icon } from "../icons";
import { PdfView } from "./PdfView";
import { fail } from "./notify";
import type { ReaderDoc } from "./PdfReader";

export default function PdfReaderView({ doc, onClose }: { doc: ReaderDoc; onClose: () => void }) {
  const src = convertFileSrc(doc.path);
  const [printing, setPrinting] = useState(false);

  const print = async () => {
    if (printing) return;
    setPrinting(true);
    try { await printPdf(src); } catch (e) { fail("Could not print the PDF", e); }
    setPrinting(false);
  };

  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (e.key === "Escape") { e.preventDefault(); onClose(); }
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "p") { e.preventDefault(); print(); }
    };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }); // re-bound each render so print() sees the current state

  return (
    <div className="pdfr" role="dialog" aria-label={doc.title}>
      <div className="pdfr-bar">
        <button className="btn ghost icon-btn" onClick={onClose} title="Close (Esc)" aria-label="Close"><Icon name="left" size="sm" /></button>
        <Icon name="doc" size="sm" />
        <b className="pdfr-title" title={doc.path}>{doc.title}</b>
        <span className="pdfr-gap" />
        <button className="btn ghost" onClick={print} disabled={printing} title="Print (Ctrl + P)"><Icon name={printing ? "loader" : "print"} size="sm" />{printing ? "Preparing…" : "Print"}</button>
        <button className="btn ghost" onClick={() => revealItemInDir(doc.path).catch((e) => fail("Could not show the file", e))}><Icon name="folder" size="sm" />Show in folder</button>
        <button className="btn ghost icon-btn" onClick={onClose} title="Close (Esc)" aria-label="Close"><Icon name="x" size="sm" /></button>
      </div>
      <div className="pdfr-body">
        <PdfView src={src} stamp={doc.stamp} selectable />
      </div>
    </div>
  );
}

// Printing draws each page again at print resolution (about 200 dpi), puts the images
// in a print-only box and opens the system print dialog.
async function printPdf(src: string) {
  const res = await fetch(`${src}?v=${Date.now()}`, { cache: "no-store" });
  if (!res.ok) throw new Error(`Could not read the PDF (HTTP ${res.status}).`);
  const task = pdfjs.getDocument({ data: new Uint8Array(await res.arrayBuffer()) });
  const box = document.createElement("div");
  box.className = "pdfr-print";
  try {
    const d = await task.promise;
    for (let n = 1; n <= d.numPages; n++) {
      const page = await d.getPage(n);
      const size = page.getViewport({ scale: 1 });
      const vp = page.getViewport({ scale: 200 / 72 });
      const canvas = document.createElement("canvas");
      canvas.width = Math.floor(vp.width); canvas.height = Math.floor(vp.height);
      await page.render({ canvas, viewport: vp }).promise;
      const img = new Image();
      img.src = canvas.toDataURL("image/png");
      await img.decode();
      img.style.width = `${size.width}pt`;
      box.appendChild(img);
    }
    document.body.appendChild(box);
    document.body.classList.add("printing-pdf");
    // Clean up after the dialog closes, whether print() waits for it or not.
    await new Promise<void>((done) => {
      window.addEventListener("afterprint", () => done(), { once: true });
      window.print();
      window.setTimeout(done, 10 * 60_000);
    });
  } finally {
    document.body.classList.remove("printing-pdf");
    box.remove();
    task.destroy();
  }
}
