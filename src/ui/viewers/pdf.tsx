// The PDF part of the viewer. Kept in its own chunk so pdf.js only loads for PDFs.
import * as pdfjs from "pdfjs-dist/legacy/build/pdf.mjs";
import { PdfView } from "../PdfView";
import { printBox } from "./print";

export default function PdfPane({ src, stamp }: { src: string; stamp: number }) {
  return <PdfView src={src} stamp={stamp} selectable />;
}

// Printing draws each page again at print resolution (about 200 dpi), puts the images
// in a print-only box and opens the system print dialog.
export async function printPdf(src: string) {
  const res = await fetch(`${src}?v=${Date.now()}`, { cache: "no-store" });
  if (!res.ok) throw new Error(`Could not read the PDF (HTTP ${res.status}).`);
  const task = pdfjs.getDocument({ data: new Uint8Array(await res.arrayBuffer()) });
  const box = document.createElement("div");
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
    await printBox(box);
  } finally {
    task.destroy();
  }
}
