// The Getting started page: which of the six beginner steps are done, worked
// out from what is already on disk (an AI CLI, cv.md, the tracker, the tailored
// PDF). Plain .mjs and no I/O, so `node --test` can check it.

// Tracker states that mean the application was sent, and the ones that mean
// the employer answered. Canonical names from templates/states.yml.
const SENT = new Set(["applied", "responded", "assessment", "interview", "offer", "hired", "rejected"]);
const ANSWERED = new Set(["responded", "assessment", "interview", "offer", "hired", "rejected"]);

export const STEP_IDS = /** @type {const} */ (["ai", "cv", "evaluate", "tailor", "apply", "track"]);

/** "**Applied** 2026-12-01" → "applied". */
export function statusKey(status) {
  return String(status ?? "")
    .replace(/[*_`]/g, "")
    .trim()
    .split(/\s+/)[0]
    .toLowerCase();
}

/**
 * The job the guide follows: the newest row that has been evaluated (a report
 * or a real score), by tracker number. Null when there is none yet.
 *
 * @template {{ n: string, score?: string, report?: string }} A
 * @param {A[]} applications
 * @returns {A | null}
 */
export function pickGuideJob(applications) {
  const evaluated = applications.filter((a) => {
    const score = String(a.score ?? "").trim();
    return Boolean(String(a.report ?? "").trim()) || (score !== "" && !/^n\/?a$/i.test(score) && score !== "—");
  });
  evaluated.sort((a, b) => Number(b.n) - Number(a.n));
  return evaluated[0] ?? null;
}

/**
 * @param {{
 *   cliInstalled: boolean,
 *   hasCv: boolean,
 *   profileMissing: boolean,
 *   job: { status?: string } | null,
 *   pdfReady: boolean,
 * }} facts
 */
export function gettingStartedSteps(facts) {
  const status = statusKey(facts.job?.status);
  const evaluated = Boolean(facts.job);
  const sent = evaluated && SENT.has(status);
  const done = {
    ai: facts.cliInstalled,
    cv: facts.hasCv,
    evaluate: evaluated,
    // A sent application had its CV sorted out, whether or not it was tailored here.
    tailor: evaluated && (facts.pdfReady || sent),
    apply: sent,
    track: evaluated && ANSWERED.has(status),
  };
  const steps = STEP_IDS.map((id) => ({ id, done: done[id] }));
  return {
    steps,
    current: steps.find((s) => !s.done)?.id ?? null,
    doneCount: steps.filter((s) => s.done).length,
    profileMissing: facts.hasCv && facts.profileMissing,
  };
}
