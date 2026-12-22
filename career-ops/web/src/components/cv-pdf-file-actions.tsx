"use client";

import { useState } from "react";
import { latexDownloadHref, pdfDownloadHref, pdfRevealHref } from "@/lib/cv-pdf-query.mjs";

export function CvPdfFileActions({ viewHref, className }: { viewHref: string; className: string }) {
  const [error, setError] = useState("");

  async function reveal() {
    setError("");
    try {
      const res = await fetch(pdfRevealHref(viewHref), { method: "POST" });
      if (!res.ok) {
        const text = (await res.text()).trim();
        setError(text || "Could not reveal the file.");
      }
    } catch {
      setError("Could not reveal the file.");
    }
  }

  const latexHref = latexDownloadHref(viewHref);

  return (
    <>
      <a href={pdfDownloadHref(viewHref)} className={className}>
        Download PDF
      </a>
      {latexHref ? (
        <a href={latexHref} className={className} title="This CV as a LaTeX (.tex) file for Overleaf or a LaTeX editor. Made on this computer, no AI.">
          Download LaTeX
        </a>
      ) : null}
      <button type="button" className={className} title="Reveal the file" onClick={reveal}>
        Show in Finder
      </button>
      {error ? (
        <span role="alert" className="text-xs text-red-700 dark:text-red-400">
          {error}
        </span>
      ) : null}
    </>
  );
}
