import { NextRequest } from "next/server";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { attachmentDisposition } from "@/lib/content-disposition.mjs";
import { resolveCodeRoot } from "@/lib/core/code-root.mjs";
import { locateTailoredPdf } from "@/lib/cv-pdf-file";
import { cvPdfSelectors } from "@/lib/cv-pdf-query.mjs";

// The tailored CV as a LaTeX file, for Overleaf or a LaTeX editor. The core's
// cv-to-latex.mjs reads the CV's own HTML (saved beside the PDF) back into
// sections and writes them as LaTeX: no AI run, nothing sent anywhere.

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

type Converter = {
  convertCvToLatex: (input: string, opts: { out: string }) => Promise<{ tex: string }>;
};

export async function GET(req: NextRequest) {
  const selectors = cvPdfSelectors(req.nextUrl.searchParams);
  if (selectors.kind !== "cv") return new Response("Only a tailored CV can be converted to LaTeX.", { status: 400 });
  const located = await locateTailoredPdf(selectors);
  if (!("file" in located)) return new Response(located.message, { status: located.status });

  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "cv-latex-"));
  try {
    const codeRoot = resolveCodeRoot(process.cwd(), process.env);
    const mod = (await import(/* webpackIgnore: true */ pathToFileURL(path.join(codeRoot, "cv-to-latex.mjs")).href)) as Converter;
    const name = `${path.basename(located.file, path.extname(located.file))}.tex`;
    const { tex } = await mod.convertCvToLatex(located.file, { out: path.join(dir, name) });
    return new Response(fs.readFileSync(tex), {
      status: 200,
      headers: {
        "Content-Type": "application/x-tex; charset=utf-8",
        "Content-Disposition": attachmentDisposition(name),
        "Cache-Control": "no-store",
      },
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    return new Response(`Could not convert this CV to LaTeX. ${message}`, { status: 422 });
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}
