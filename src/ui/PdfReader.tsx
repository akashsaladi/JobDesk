// Job Desk's own file viewer. Any screen calls openFile(path) and the file opens over
// the app (PDFs, Word documents, pictures, text, tables, video and more) instead of in
// the browser or another program. openPdf is the older name and does the same.
// The viewer, and pdf.js inside it, load the first time something is opened.
import { lazy, Suspense, useSyncExternalStore } from "react";

export type ReaderDoc = { path: string; title: string; stamp: number };

let current: ReaderDoc | null = null;
const subs = new Set<() => void>();
const emit = () => subs.forEach((f) => f());
const subscribe = (f: () => void) => { subs.add(f); return () => { subs.delete(f); }; };

const fileName = (p: string) => p.split(/[\\/]/).pop() || p;

/** Opens any file in the viewer. `title` defaults to the file name. */
export function openFile(path: string, title?: string) {
  current = { path, title: title || fileName(path), stamp: Date.now() };
  emit();
}
export const openPdf = openFile;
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
