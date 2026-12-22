// What a tailored-CV run needs from cv.md, asked for BEFORE the AI starts.
//
// GET  /api/cv-preflight?n=<report>  -> { issues, cvHash, draft }
//   issues: every experience entry that would stop the run after the AI work
//   draft:  whether the AI's CV from an earlier failed run was kept for this
//           report, so it can be rebuilt without the AI (/api/cv-rebuild)
// POST /api/cv-preflight { cvHash, fixes: [{ index, dates, title? }] }
//   writes exactly what the user typed into cv.md (with a backup) and answers
//   with the issues that are left. Refused with 409 when cv.md changed since
//   the GET, so a stale form never overwrites an edit made meanwhile.
import { NextResponse } from "next/server";
import fs from "node:fs";
import path from "node:path";
import { careerOpsRoot, findReportFile } from "@/lib/career-ops";
import { resolveCodeRoot } from "@/lib/core/code-root.mjs";
import { unsafeDataRootMessage } from "@/lib/core/data-root.mjs";
import { atomicWriteWithBackup, resolveUserFileWriteTarget } from "@/lib/core/safe-write";
import { localISODate } from "@/lib/followups";
import { readJsonObject } from "@/lib/json-body";
import { resolvePdfPaths } from "@/lib/pdf-paths.mjs";
import { applyCvFixes, cvHash, findCvBlockers, loadPreflightCore } from "@/lib/cv-preflight.mjs";
import { loadCvDraft } from "@/lib/cv-draft-store.mjs";
import { readReportText } from "@/lib/cv-draft-report.mjs";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function dataRoot(): { ok: true, root: string } | { ok: false, response: Response } {
  try {
    return { ok: true, root: careerOpsRoot() };
  } catch (err) {
    const unsafe = unsafeDataRootMessage(err);
    if (!unsafe) throw err;
    return { ok: false, response: NextResponse.json({ error: unsafe }, { status: 400 }) };
  }
}

function readCv(root: string): { ok: true, text: string } | { ok: false, response: Response } {
  try {
    return { ok: true, text: fs.readFileSync(path.join(root, "cv.md"), "utf8") };
  } catch (err) {
    const missing = (err as NodeJS.ErrnoException).code === "ENOENT";
    return {
      ok: false,
      response: NextResponse.json(
        { error: missing ? "Add your CV first: drop it on the home page." : "Couldn't read cv.md." },
        { status: missing ? 400 : 500 },
      ),
    };
  }
}

export async function GET(req: Request) {
  const data = dataRoot();
  if (!data.ok) return data.response;
  const cv = readCv(data.root);
  if (!cv.ok) return cv.response;
  const core = await loadPreflightCore(resolveCodeRoot(process.cwd(), process.env));
  const n = new URL(req.url).searchParams.get("n") ?? "";
  let draft: { savedAt: number } | null = null;
  if (n) {
    const paths = resolvePdfPaths(n, localISODate(), data.root, findReportFile);
    if (paths.ok) {
      const loaded = loadCvDraft({ dataRoot: data.root, reportNum: paths.paths.reportNum, reportText: readReportText(data.root, paths.paths.reportFile) });
      if (loaded.ok) draft = { savedAt: loaded.savedAt };
    }
  }
  return NextResponse.json({ issues: findCvBlockers(cv.text, core), cvHash: cvHash(cv.text), draft });
}

const MAX_BODY_BYTES = 64 * 1024;

export async function POST(req: Request) {
  const body = await readJsonObject<{ cvHash?: unknown; fixes?: unknown }>(req, { maxBytes: MAX_BODY_BYTES });
  if (!body) return NextResponse.json({ error: "bad json" }, { status: 400 });
  const data = dataRoot();
  if (!data.ok) return data.response;
  let target: string;
  try {
    target = resolveUserFileWriteTarget(path.join(data.root, "cv.md"));
  } catch {
    return NextResponse.json({ error: "Couldn't find where to save cv.md." }, { status: 500 });
  }
  const cv = readCv(path.dirname(target));
  if (!cv.ok) return cv.response;
  if (typeof body.cvHash !== "string" || body.cvHash !== cvHash(cv.text)) {
    return NextResponse.json({ error: "Your CV changed since this form opened. Close it and try again." }, { status: 409 });
  }
  const core = await loadPreflightCore(resolveCodeRoot(process.cwd(), process.env));
  const applied = applyCvFixes(cv.text, core, body.fixes as { index: number; dates?: string; title?: string }[], localISODate());
  if (!applied.ok) return NextResponse.json({ error: applied.error, index: applied.index }, { status: 422 });
  try {
    atomicWriteWithBackup(target, applied.text);
  } catch {
    return NextResponse.json({ error: "Couldn't save cv.md." }, { status: 500 });
  }
  return NextResponse.json({ ok: true, issues: findCvBlockers(applied.text, core), cvHash: cvHash(applied.text) });
}
