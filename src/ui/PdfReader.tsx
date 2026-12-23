// Job Desk's own file viewer. Any screen calls openFile(path) and the file opens over
// the app (PDFs, Word documents, pictures, text, tables, video and more) instead of in
// the browser or another program. openPdf is the older name and does the same.
// The viewer, and pdf.js inside it, load the first time something is opened.
import { lazy, Suspense, useEffect, useState, useSyncExternalStore } from "react";
import { convertFileSrc } from "@tauri-apps/api/core";
import { isPhone } from "../os";
import { copyOf } from "../phone";
import { store } from "../state";
import { fail } from "./notify";

/** `coming`: a phone is still fetching its copy of the file. */
export type ReaderDoc = { path: string; title: string; stamp: number; coming?: boolean };

let current: ReaderDoc | null = null;
const subs = new Set<() => void>();
const emit = () => subs.forEach((f) => f());
const subscribe = (f: () => void) => { subs.add(f); return () => { subs.delete(f); }; };

const fileName = (p: string) => p.split(/[\\/]/).pop() || p;

/** Opens any file in the viewer. `title` defaults to the file name. */
export function openFile(path: string, title?: string) {
  const doc: ReaderDoc = { path, title: title || fileName(path), stamp: Date.now(), coming: isPhone };
  current = doc;
  emit();
  if (!isPhone) return;
  copyOf(store.get("person", ""), path).then(
    (copy) => { if (current === doc) { current = { ...doc, path: copy, coming: false }; emit(); } },
    (e) => { if (current === doc) closePdf(); fail(`Could not open ${doc.title}`, e); },
  );
}
export const openPdf = openFile;
export function closePdf() { current = null; emit(); }

const View = lazy(() => import("./PdfReaderView"));

/** The address of a file for showing it inside a page. On a phone, once its copy is there. */
export function useFileSrc(person: string, path: string | undefined, stamp: number) {
  const [got, setGot] = useState<{ path: string; src: string } | null>(null);
  useEffect(() => {
    if (!isPhone || !path) return;
    let gone = false;
    copyOf(person, path).then((copy) => { if (!gone) setGot({ path, src: convertFileSrc(copy) }); }, () => { if (!gone) setGot({ path, src: "" }); });
    return () => { gone = true; };
  }, [person, path, stamp]);
  if (!isPhone) return path ? convertFileSrc(path) : undefined;
  return got && got.path === path ? got.src : undefined;
}

/** Mounted once in the app shell. */
export function PdfReaderHost() {
  const doc = useSyncExternalStore(subscribe, () => current);
  if (!doc) return null;
  if (doc.coming) return <div className="pdfr"><div className="pdfr-empty">Getting {doc.title} from your computer…</div></div>;
  return (
    <Suspense fallback={<div className="pdfr"><div className="pdfr-empty">Opening {doc.title}…</div></div>}>
      <View doc={doc} onClose={closePdf} />
    </Suspense>
  );
}
