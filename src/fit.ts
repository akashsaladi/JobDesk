// What a fit score means, in one place, and which job to look at next.
// No React and no Tauri in here, so it can be tested in Node.

export type FitBand = { id: "good" | "fair" | "weak" | "none"; label: string; tone: string };

/** Below 4 out of 5 is a weak fit everywhere in the app; "fair" only has a milder colour. */
export function fitBand(score: number | null): FitBand {
  if (score == null || !Number.isFinite(score)) return { id: "none", label: "Not checked", tone: "var(--faint)" };
  if (score >= 4) return { id: "good", label: "Good fit", tone: "var(--ok)" };
  if (score >= 3.5) return { id: "fair", label: "Weak fit", tone: "var(--warn)" };
  return { id: "weak", label: "Weak fit", tone: "var(--bad)" };
}

const fitScore = (s: string | undefined) => {
  const m = /(\d+(?:\.\d+)?)\s*\/\s*5/.exec(s ?? "");
  return m ? Number(m[1]) : null;
};

/** The report said not to apply. SKIP counts in capitals only, so "skip level manager" doesn't. */
export const saysSkip = (notes: string | undefined) => /\bSKIP\b/.test(notes ?? "") || /\b(?:do not|don['’]t) apply\b/i.test(notes ?? "");

type Job = { status: string; score: string; notes?: string };
export type NextUp<T> = { job: T; kind: "good" | "second" | "skip" | "unchecked"; score: number | null };

/** The job to look at next, of those with no decision yet: a good fit first, then the best score, then one without a score. */
export function nextUp<T extends Job>(apps: readonly T[]): NextUp<T> | null {
  const rank = { good: 0, second: 1, skip: 2, unchecked: 3 };
  const all = apps.filter((a) => a.status === "Evaluated").map((job): NextUp<T> => {
    const score = fitScore(job.score);
    return { job, score, kind: saysSkip(job.notes) ? "skip" : score == null ? "unchecked" : score >= 4 ? "good" : "second" };
  });
  return all.sort((a, b) => rank[a.kind] - rank[b.kind] || (b.score ?? 0) - (a.score ?? 0))[0] ?? null;
}
