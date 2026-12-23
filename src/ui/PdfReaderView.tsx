// The viewer's window: a bar with the file name, Print, Open in another app and Show in
// folder, and the file below, shown by the viewer that suits its type (picked by extension).
// Esc or the back arrow closes it. Types Job Desk can't show get a note instead; programs
// and scripts are never handed to the system to open, only shown in their folder.
import { lazy, Suspense, useEffect, useState } from "react";
import { convertFileSrc } from "@tauri-apps/api/core";
import { Icon } from "../icons";
import { fail, ok } from "./notify";
import type { ReaderDoc } from "./PdfReader";
import { assetUrl, extOf, KIND_ICON, kindOf, type Kind } from "./viewers/kinds";
import { canOpenElsewhere, FailBox, isProgram, Loading, openElsewhere, showInFolder } from "./viewers/common";
import { ImageView } from "./viewers/ImageView";
import { DocxView, HtmlView, MarkdownView, TableView, TextView } from "./viewers/DocViews";
import { printImage } from "./viewers/print";
import { isPhone, modKey } from "../os";
import { give } from "../phone";
import "./viewers.css";

const PdfPane = lazy(() => import("./viewers/pdf"));

export default function PdfReaderView({ doc, onClose }: { doc: ReaderDoc; onClose: () => void }) {
  const kind = kindOf(doc.path);
  const canPrint = !isPhone && (kind === "pdf" || kind === "image");
  // PDFs and pictures are fully handled here, and the "can't show" page has its own button.
  const canOpenOut = !isPhone && kind !== "pdf" && kind !== "image" && kind !== "other" && canOpenElsewhere(doc.path);
  const [printing, setPrinting] = useState(false);

  const print = async () => {
    if (printing || !canPrint) return;
    setPrinting(true);
    try {
      if (kind === "pdf") await (await import("./viewers/pdf")).printPdf(convertFileSrc(doc.path));
      else await printImage(assetUrl(doc.path, doc.stamp));
    } catch (e) {
      fail(kind === "pdf" ? "Could not print the PDF" : "Could not print the picture", e);
    }
    setPrinting(false);
  };

  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      // Esc in a full-screen video leaves full screen first.
      if (e.key === "Escape" && !document.fullscreenElement) { e.preventDefault(); onClose(); }
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "p") { e.preventDefault(); print(); }
    };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }); // re-bound each render so print() sees the current state

  return (
    <div className="pdfr" role="dialog" aria-label={doc.title}>
      <div className="pdfr-bar">
        <button className="btn ghost icon-btn" onClick={onClose} title="Close (Esc)" aria-label="Close"><Icon name="left" size="sm" /></button>
        <Icon name={KIND_ICON[kind]} size="sm" />
        <b className="pdfr-title" title={doc.path}>{doc.title}</b>
        <span className="pdfr-gap" />
        {canPrint && <button className="btn ghost" onClick={print} disabled={printing} title={`Print (${modKey} + P)`}><Icon name={printing ? "loader" : "print"} size="sm" />{printing ? "Preparing…" : "Print"}</button>}
        {canOpenOut && <button className="btn ghost" onClick={() => openElsewhere(doc.path)} title="Open with the app your computer uses for this file"><Icon name="ext" size="sm" />Open in another app</button>}
        {isPhone ? <>
          <button className="btn ghost" onClick={() => give(doc.path, fullName(doc), true).then(() => ok("Saved", `${fullName(doc)} is in Downloads, in the Job Desk folder.`), (e) => fail("Could not save the file", e))}><Icon name="download" size="sm" />Save</button>
          <button className="btn ghost" onClick={() => give(doc.path, fullName(doc), false).catch((e) => fail("Could not share the file", e))}><Icon name="send" size="sm" />Share</button>
        </> : <>
          <button className="btn ghost" onClick={() => showInFolder(doc.path)}><Icon name="folder" size="sm" />Show in folder</button>
          <button className="btn ghost icon-btn" onClick={onClose} title="Close (Esc)" aria-label="Close"><Icon name="x" size="sm" /></button>
        </>}
      </div>
      <div className="pdfr-body">
        <Body key={`${doc.path}|${doc.stamp}`} kind={kind} doc={doc} />
      </div>
    </div>
  );
}

/** The name a saved or shared copy gets: the title, with the file's own extension. */
const fullName = (d: ReaderDoc) => {
  const ext = extOf(d.path);
  const name = d.title.replace(/[\\/:*?"<>|]+/g, " ").trim() || "File";
  return !ext || name.toLowerCase().endsWith(`.${ext}`) ? name : `${name}.${ext}`;
};

function Body({ kind, doc }: { kind: Kind; doc: ReaderDoc }) {
  const { path, stamp } = doc;
  switch (kind) {
    case "pdf": return <Suspense fallback={<Loading what="PDF" />}><PdfPane src={convertFileSrc(path)} stamp={stamp} /></Suspense>;
    case "image": return <ImageView src={assetUrl(path, stamp)} path={path} />;
    case "docx": return <DocxView path={path} stamp={stamp} />;
    case "markdown": return <MarkdownView path={path} stamp={stamp} />;
    case "text": return <TextView path={path} stamp={stamp} />;
    case "table": return <TableView path={path} stamp={stamp} />;
    case "html": return <HtmlView path={path} stamp={stamp} />;
    case "video":
    case "audio": return <MediaView kind={kind} path={path} stamp={stamp} />;
    default: return <Unsupported path={path} />;
  }
}

function MediaView({ kind, path, stamp }: { kind: "video" | "audio"; path: string; stamp: number }) {
  const [failed, setFailed] = useState(false);
  if (failed) return <FailBox path={path} title={`Job Desk couldn't play this ${kind === "video" ? "video" : "recording"}.`} detail="The file may be missing, or use a codec the built-in player doesn't support." />;
  const src = assetUrl(path, stamp);
  return (
    <div className={`fv-media fv-${kind}`}>
      {kind === "video"
        ? <video src={src} controls autoPlay={false} onError={() => setFailed(true)} />
        : <><Icon name="mic" size="lg" /><audio src={src} controls onError={() => setFailed(true)} /></>}
    </div>
  );
}

const OLD_OFFICE: Record<string, string> = {
  doc: "Old Word files (.doc) can't be shown here. Save it as .docx in Word to read it in Job Desk.",
  xls: "Excel files can't be shown here yet. Save the sheet as .csv to read it in Job Desk.",
  xlsx: "Excel files can't be shown here yet. Save the sheet as .csv to read it in Job Desk.",
  ppt: "PowerPoint files can't be shown here yet. Save it as PDF to read it in Job Desk.",
  pptx: "PowerPoint files can't be shown here yet. Save it as PDF to read it in Job Desk.",
  rtf: "Rich text files (.rtf) can't be shown here yet. Save it as .docx or PDF to read it in Job Desk.",
};

function Unsupported({ path }: { path: string }) {
  const ext = extOf(path);
  const what = ext ? <>.{ext} files</> : "this kind of file";
  // Programs and scripts: no "Open with another app", only the folder.
  if (isProgram(path)) {
    return (
      <div className="fv-center">
        <Icon name="shield" size="lg" />
        <b>Job Desk doesn't open {what}.</b>
        <span className="small fv-detail">Job Desk won't run programs or scripts. If you need this file, find it in its folder.</span>
        <div className="fv-actions">
          <button className="btn pc-only" onClick={() => showInFolder(path)}><Icon name="folder" size="sm" />Show in folder</button>
        </div>
      </div>
    );
  }
  const canOpen = !isPhone && canOpenElsewhere(path);
  const detail = isPhone ? "Choose Share to open it with another app on this phone." : OLD_OFFICE[ext] ?? (canOpen ? "You can open it with another app on your computer instead." : "You can find it in its folder and open it from there.");
  return (
    <div className="fv-center">
      <Icon name="doc" size="lg" />
      <b>Job Desk can't show {what} yet.</b>
      <span className="small fv-detail">{detail}</span>
      <div className="fv-actions">
        {canOpen && <button className="btn" onClick={() => openElsewhere(path)}><Icon name="ext" size="sm" />Open with another app</button>}
        <button className={`${canOpen ? "btn ghost" : "btn"} pc-only`} onClick={() => showInFolder(path)}><Icon name="folder" size="sm" />Show in folder</button>
      </div>
    </div>
  );
}
