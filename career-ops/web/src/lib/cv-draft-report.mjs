// Shared by /api/run, /api/cv-rebuild and /api/cv-preflight: what ties a kept
// CV draft to its report, and the line the run log shows when one was kept.
import fs from "node:fs";
import path from "node:path";

/** Shown in the run log when a run fails after the AI work and its draft was kept. */
export const CV_DRAFT_KEPT_LABEL = "The AI's tailored CV was saved. Fix the problem below, then choose \"Rebuild without AI\".";

/**
 * The report a draft was tailored for, read the way the run names it
 * (PdfPaths.reportFile, relative to the data root). An unreadable report reads
 * as "", so a draft saved against a real report never matches it.
 *
 * @param {string} dataRoot
 * @param {string} reportFile
 */
export function readReportText(dataRoot, reportFile) {
  try {
    return fs.readFileSync(path.join(dataRoot, reportFile), "utf8");
  } catch {
    return "";
  }
}
