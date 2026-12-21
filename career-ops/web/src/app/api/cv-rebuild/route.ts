// Rebuild a tailored CV from the AI's kept draft, with no AI run.
//
// POST /api/cv-rebuild { input: "<report number>", ats?: boolean }
//
// A pdf run keeps the agent's envelope (cv-draft-store.mjs) before any gate can
// end it. When a gate then stops the run (an experience entry with no dates is
// the usual one), the user fixes cv.md and this route renders the same draft
// again: every gate runs against the cv.md on disk now, through the same
// build-and-render step the run uses (tailored-cv-run.ts), so a draft that no
// longer fits the CV is refused by those gates, not trusted. Dates the agent
// left empty are copied from the matching cv.md entry, never made up.
//
// The answer streams the same NDJSON events /api/run sends (status, text,
// error, done), so the run view shows it like any other run.
import fs from "node:fs";
import path from "node:path";
import { careerOpsRoot, findReportFile } from "@/lib/career-ops";
import { resolveCodeRoot } from "@/lib/core/code-root.mjs";
import { dataFolderMissingMessage, unsafeDataRootMessage } from "@/lib/core/data-root.mjs";
import { resolveCvTemplate, resolveUserTemplatesDir } from "@/lib/core/cv-template.mjs";
import { getProfilePath } from "@/lib/core/profile-path.mjs";
import { readPageFormatSetting } from "@/lib/core/page-format.mjs";
import { acquireTrackerWrite, releaseTrackerWrite } from "@/lib/core/run-registry";
import { localISODate } from "@/lib/followups";
import { readJsonObject } from "@/lib/json-body";
import { resolvePdfPaths } from "@/lib/pdf-paths.mjs";
import { clearCvDraft, fillMissingDates, loadCvDraft } from "@/lib/cv-draft-store.mjs";
import { readReportText } from "@/lib/cv-draft-report.mjs";
import { loadPreflightCore } from "@/lib/cv-preflight.mjs";
import { buildAndRenderTailoredCv, type TailoredCvEnvelope } from "@/lib/tailored-cv-run";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
// A render alone: generate-pdf.mjs with a cold Chromium is tens of seconds.
export const maxDuration = 300;

const DRAFT_MISSING: Record<string, string> = {
  none: "There is no saved AI draft for this CV. Generate it again.",
  stale: "The report changed since the AI wrote this CV, so the saved draft no longer fits. Generate it again.",
  expired: "The saved AI draft is more than 30 days old. Generate the CV again.",
  unreadable: "The saved AI draft could not be read. Generate the CV again.",
};

function json(body: unknown, status: number) {
  return new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
}

export async function POST(req: Request) {
  const body = await readJsonObject<{ input?: unknown; ats?: unknown }>(req, { maxBytes: 4096 });
  if (!body || typeof body.input !== "string") return json({ error: "input required" }, 400);
  let dataRoot: string;
  try {
    dataRoot = careerOpsRoot();
  } catch (err) {
    const unsafe = unsafeDataRootMessage(err);
    if (!unsafe) throw err;
    return json({ error: unsafe }, 400);
  }
  if (!fs.existsSync(dataRoot)) return json({ error: dataFolderMissingMessage(dataRoot) }, 400);
  if (!fs.existsSync(path.join(dataRoot, "cv.md"))) return json({ error: "Add your CV first: drop it on the home page." }, 400);

  const resolved = resolvePdfPaths(body.input, localISODate(), dataRoot, findReportFile);
  if (!resolved.ok) return json({ error: resolved.error }, 400);
  const pdfPaths = resolved.paths;
  const draft = loadCvDraft({ dataRoot, reportNum: pdfPaths.reportNum, reportText: readReportText(dataRoot, pdfPaths.reportFile) });
  if (!draft.ok) return json({ error: DRAFT_MISSING[draft.reason] ?? DRAFT_MISSING.unreadable }, 409);

  const codeRoot = resolveCodeRoot(process.cwd(), process.env);
  const core = await loadPreflightCore(codeRoot);
  let envelope = draft.envelope as TailoredCvEnvelope;
  let filled: { company: string; role: string; dates: string }[] = [];
  if (envelope.kind === "json" && envelope.payload) {
    const cvMd = fs.readFileSync(path.join(dataRoot, "cv.md"), "utf8");
    const result = fillMissingDates(envelope.payload, core.parseComplete(cvMd), core);
    envelope = { ...envelope, payload: result.payload };
    filled = result.filled;
  }
  const cvTemplate = await resolveCvTemplate(codeRoot, dataRoot);
  const userTemplatesDir = await resolveUserTemplatesDir(codeRoot, dataRoot);
  const pageFormat = await readPageFormatSetting(codeRoot, getProfilePath(dataRoot));

  // Rendering marks the tracker's PDF column: hold the same guard a pdf run holds.
  const writeToken = acquireTrackerWrite();
  const enc = new TextEncoder();
  let closed = false;
  let heartbeat: ReturnType<typeof setInterval> | undefined;
  let build: Promise<unknown> | null = null;
  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      const send = (event: Record<string, unknown>) => {
        if (closed) return;
        try {
          controller.enqueue(enc.encode(JSON.stringify(event) + "\n"));
        } catch {
          closed = true;
          if (heartbeat) clearInterval(heartbeat);
        }
      };
      const close = () => {
        releaseTrackerWrite(writeToken);
        if (heartbeat) clearInterval(heartbeat);
        if (closed) return;
        closed = true;
        try { controller.close(); } catch { /* the client is gone */ }
      };
      heartbeat = setInterval(() => send({ type: "keepalive" }), 10_000);
      send({ type: "status", label: "Rebuilding from the saved AI draft (no AI run)…" });
      for (const f of filled) {
        send({ type: "text", text: `Dates for "${f.role}" at ${f.company} taken from cv.md: ${f.dates}\n` });
      }
      build = buildAndRenderTailoredCv({
        envelope,
        pdfPaths,
        codeRoot,
        dataRoot,
        cvTemplate,
        userTemplatesDir,
        pageFormat,
        ats: body.ats === true,
        send,
        isClosed: () => closed,
        doneFields: () => ({ tokens: 0, costUsd: 0 }),
        failureNote: "The saved AI draft is still kept. Fix the problem below and rebuild again.",
      }).then((result) => {
        if (result === "done") clearCvDraft(dataRoot, pdfPaths.reportNum);
      }).finally(close);
    },
    cancel() {
      // The build keeps going to a consistent end; the guard is released then.
      closed = true;
      if (heartbeat) clearInterval(heartbeat);
      if (!build) releaseTrackerWrite(writeToken);
    },
  });

  return new Response(stream, {
    headers: {
      "Content-Type": "text/plain; charset=utf-8",
      "Cache-Control": "no-cache, no-transform",
      "X-Accel-Buffering": "no",
    },
  });
}
