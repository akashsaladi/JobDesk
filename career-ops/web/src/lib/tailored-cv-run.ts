// Build, save and render a tailored CV from an agent's envelope.
//
// Shared by the pdf run (/api/run, straight after the agent finishes) and the
// no-AI rebuild (/api/cv-rebuild, from the draft cv-draft-store.mjs kept), so
// both go through the same gates in the same order: page format, the title and
// order checks in materializeTailoredCv, the HTML write, then generate-pdf.mjs
// with its fact gate and page budget.
import { spawn } from "node:child_process";
import fs from "node:fs";
import type { PdfPaths } from "@/lib/pdf-paths.mjs";
import { renderAndMarkPdf, writeCvHtml } from "@/lib/pdf-render.mjs";
import { materializeTailoredCv, withSharedPdfPath } from "@/lib/cv-from-json.mjs";
import { saveBuiltCv } from "@/lib/pdf-run-save.mjs";
import { resolveRenderPageFormat, type PageFormatSetting } from "@/lib/core/page-format.mjs";

export type TailoredCvEnvelope = {
  ok: true;
  kind: "html" | "json";
  html?: string;
  payload?: object;
  format: "a4" | "letter" | null;
  country: string | null;
  warnings: string[];
};

export type TailoredCvRunOptions = {
  envelope: TailoredCvEnvelope;
  pdfPaths: PdfPaths;
  codeRoot: string;
  dataRoot: string;
  cvTemplate?: string;
  userTemplatesDir?: string | null;
  pageFormat?: PageFormatSetting;
  ats: boolean;
  /** Writes one NDJSON event to the client. */
  send: (event: Record<string, unknown>) => void;
  /** True once the client has gone: nothing is saved or rendered after that. */
  isClosed: () => boolean;
  /** The fields the final "done" event carries besides its type (tokens, cost). */
  doneFields: () => Record<string, unknown>;
  /** A status line sent just before any error, e.g. that a draft was kept. */
  failureNote?: string;
};

/**
 * Resolves to "done" when the PDF is on disk, "error" when a gate or the
 * render stopped it (the reason was sent), or "closed" when the client left.
 * Never throws: an unexpected failure is sent as an error event.
 */
export function buildAndRenderTailoredCv(opts: TailoredCvRunOptions): Promise<"done" | "error" | "closed"> {
  const { envelope, pdfPaths, codeRoot, dataRoot, send } = opts;
  const sendWarnings = (warnings: string[]) => {
    for (const w of warnings) send({ type: "text", text: `⚠️ ${w}\n` });
  };
  let outcome: "done" | "error" | "closed" = "closed";
  const fail = (msg: string, max = 200) => {
    outcome = "error";
    if (opts.failureNote) send({ type: "status", label: opts.failureNote });
    send({ type: "error", msg: msg.slice(0, max) });
  };

  const renderPdf = async (format: "letter" | "a4", ats?: { html: string; finalPdf: string } | null) => {
    send({ type: "status", label: "Rendering PDF…" });
    try {
      const result = await renderAndMarkPdf({
        spawnFn: spawn,
        execPath: process.execPath,
        coreRoot: codeRoot,
        dataRoot,
        pdfPaths,
        format,
        reportNum: pdfPaths.reportNum,
        ats,
      });
      if (result.kind === "render-failed") {
        fail(result.error, 1500);
        return;
      }
      // Non-fatal issues (a defaulted page format, a tracker row not marked) still
      // surface here rather than only in a server log nobody sees.
      sendWarnings(result.warnings);
      outcome = "done";
      send({ type: "done", ...opts.doneFields() });
    } catch (e) {
      fail(`PDF rendering crashed unexpectedly: ${e instanceof Error ? e.message : String(e)}`);
    }
  };

  return withSharedPdfPath(pdfPaths.html, async () => {
    let scratchDir = "";
    try {
      // The profile outranks the agent's pick, and auto maps the country it
      // named, both through the core (core/page-format.mjs). The builder copies
      // this sheet onto the JSON payload so the HTML width and the PDF page are
      // the same size.
      const sheet = await resolveRenderPageFormat(codeRoot, {
        setting: opts.pageFormat?.setting ?? null,
        declared: envelope.format,
        country: envelope.country,
        // A reader that could not load the core reports it here, so the run can
        // say the profile was never read instead of letting a null look like
        // "nothing stated".
        coreUnavailable: opts.pageFormat?.coreUnavailable ?? false,
      });
      sendWarnings(sheet.warnings);
      await saveBuiltCv({
        build: async () => {
          const built = await materializeTailoredCv({
            envelope: { ...envelope, format: sheet.format },
            coreRoot: codeRoot,
            dataRoot,
            cvTemplate: opts.cvTemplate,
            userTemplatesDir: opts.userTemplatesDir,
            reportFile: pdfPaths.reportFile,
            htmlPath: pdfPaths.html,
            finalPdf: pdfPaths.finalPdf,
            ats: opts.ats,
          });
          if (built.ok && built.scratchDir) scratchDir = built.scratchDir;
          return built;
        },
        isClosed: opts.isClosed,
        onError: (error) => fail(error),
        onWarnings: sendWarnings,
        save: (built) => {
          const written = writeCvHtml({ pdfPaths, html: built.html });
          if (!written.ok) fail(written.error);
          return written.ok;
        },
        render: (built) => renderPdf(sheet.format, built.ats),
      });
    } catch (e) {
      fail(`PDF rendering crashed unexpectedly: ${e instanceof Error ? e.message : String(e)}`);
    } finally {
      // force:true only skips a missing dir. EPERM and EBUSY still throw.
      try {
        if (scratchDir) fs.rmSync(scratchDir, { recursive: true, force: true });
      } catch {
        // The run already reported its outcome. A leftover scratch dir is the smaller failure.
      }
    }
    return outcome;
  });
}
