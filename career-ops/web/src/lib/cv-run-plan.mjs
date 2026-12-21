// What the "Generate tailored CV" button decides before it starts anything,
// and how a failed CV run is explained. Plain .mjs so node --test can import
// the real rules (tests/lib/cv-run-plan.test.mjs).

import { pickUsableCli } from "./cli-pick.mjs";

/**
 * Which AI tool a run would use, by the rule /api/run applies (pickUsableCli):
 * the saved one while installed, else the remembered one, else the only one.
 * With two or more installed and none of those, the user has to pick; the
 * options list Claude Code first, the CLI career-ops works best with.
 *
 * @param {string | null} saved - the Config choice (localStorage)
 * @param {unknown} clis - /api/clis `clis`
 * @param {string | null} remembered - /api/clis `remembered`
 * @returns {{ state: "ok", id: string } | { state: "choose", options: { id: string, name: string }[] } | { state: "missing" } | { state: "unknown" }}
 */
export function cliChoiceFor(saved, clis, remembered) {
  if (!Array.isArray(clis)) return { state: "unknown" };
  const list = clis.filter((c) => c && typeof c === "object" && typeof c.id === "string" && c.id);
  const pick = pickUsableCli(saved, list, remembered);
  if (pick.id) return { state: "ok", id: pick.id };
  const installed = list.filter((c) => c.installed === true);
  if (!installed.length) return { state: "missing" };
  const options = installed
    .map((c) => ({ id: c.id, name: typeof c.name === "string" && c.name ? c.name : c.id }))
    .sort((a, b) => Number(b.id === "claude") - Number(a.id === "claude"));
  return { state: "choose", options };
}

/**
 * Whether the button can start the AI run straight away, or has to ask first.
 *
 * @param {{ issues: unknown[], draft: unknown } | null} preflight - null when the check could not run
 * @param {ReturnType<typeof cliChoiceFor>} cli
 */
export function needsAsking(preflight, cli) {
  if (cli.state === "choose" || cli.state === "missing") return true;
  if (!preflight) return false;
  return preflight.issues.length > 0 || Boolean(preflight.draft);
}

const FAILURES = [
  {
    test: /incomplete experience entr|is missing dates/i,
    text: "A job on your CV has no dates, so the finished CV couldn't be checked against cv.md.",
    fix: "cv",
  },
  {
    test: /Configured locked_section '([^']+)' not found in cv\.md/i,
    text: "Your profile locks a CV section that cv.md doesn't have. Fix cv.locked_sections in Config, or add that section to your CV.",
    fix: null,
  },
  {
    test: /Locked section '([^']+)' was modified/i,
    text: "The AI changed a section you locked, so the CV was refused. Generate it again.",
    fix: null,
  },
  {
    test: /Fact check failed/i,
    text: "The CV had a claim your cv.md doesn't back up, so it was blocked rather than sent out.",
    fix: null,
  },
  {
    test: /page budget|Overflow draft/i,
    text: "The CV came out longer than your page limit. Shorten cv.md or raise cv.max_pages, then generate it again.",
    fix: null,
  },
  {
    test: /Choose an installed CLI|none is chosen|not found on this machine/i,
    text: "Several AI tools are installed and none is chosen yet. Pick one when you generate the CV (Claude Code is recommended).",
    fix: "cli",
  },
];

/**
 * A plain-language reason for a failed CV run, and whether the generate dialog
 * can fix it in place. Unknown reasons are returned as they are.
 *
 * @param {string} reason - the run's last status line
 * @returns {{ text: string, fix: "cv" | "cli" | null, known: boolean }}
 */
export function explainPdfFailure(reason) {
  const raw = String(reason ?? "");
  const hit = FAILURES.find((f) => f.test.test(raw));
  return hit ? { text: hit.text, fix: /** @type {"cv"|"cli"|null} */ (hit.fix), known: true } : { text: raw, fix: null, known: false };
}
