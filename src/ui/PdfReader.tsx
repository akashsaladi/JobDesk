// Job Desk's own PDF reader. Any screen calls openPdf(path) and the PDF opens over
// the app, drawn with pdf.js, instead of in the browser or another program.
// pdf.js is loaded the first time a PDF is opened.
import { lazy, Suspense, useSyncExternalStore } from "react";

export type ReaderDoc = { path: string; title: string; stamp: number };

let current: ReaderDoc | null = null;
const subs = new Set<() => void>();
const emit = () => subs.forEach((f) => f());
const subscribe = (f: () => void) => { subs.add(f); return () => { subs.delete(f); }; };

const fileName = (p: string) => p.split(/[\\/]/).pop() || p;

export function openPdf(path: string, title?: string) {
  current = { path, title: title || fileName(path), stamp: Date.now() };
  emit();
}
export function closePdf() { current = null; emit(); }

const View = lazy(() => import("./PdfReaderView"));

/** Mounted once in the app shell. */
export function PdfReaderHost() {
  const doc = useSyncExternalStore(subscribe, () => current);
  if (!doc) return null;
  return (
    <Suspense fallback={<div className="pdfr"><div className="pdfr-empty">Opening {doc.title}…</div></div>}>
      <View doc={doc} onClose={closePdf} />
    </Suspense>
  );
}
