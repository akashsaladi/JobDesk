"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { FileDown, Loader2, FileText, RotateCcw, SlidersHorizontal, TriangleAlert } from "lucide-react";
import { useJobs } from "@/components/jobs/job-store";
import { CostBadge } from "@/components/cost/cost-badge";
import { CvPdfFileActions } from "@/components/cv-pdf-file-actions";
import { pdfButtonState, pdfJobRefreshesReport, type PdfFailure } from "@/lib/pdf-button-state.mjs";
import { pipelineQuery } from "@/lib/pipeline-navigation.mjs";
import { useT } from "@/components/i18n-provider";
import { CvRunDialog, type CliChoice, type CvPreflight } from "@/components/cv-run-dialog";
import { cliChoiceFor, explainPdfFailure, needsAsking } from "@/lib/cv-run-plan.mjs";
import { readSavedCliId } from "@/lib/saved-cli";

const quietPill =
  "inline-flex items-center justify-center gap-1.5 rounded-full border border-border px-3 py-1 text-xs font-medium text-muted transition-colors hover:border-brand/40 hover:text-brand-text max-sm:min-h-[44px]";

// Fires the real career-ops `pdf` mode (worker kind "pdf") to generate an
// ATS-optimized CV tailored to THIS offer → output/cv-… + marks the tracker.
export function GeneratePdfButton({ n, company, onDisk }: { n: string; company: string; onDisk: boolean }) {
  const { jobs, startJob } = useJobs();
  const t = useT();
  const router = useRouter();
  const listQuery = pipelineQuery(useSearchParams().toString());
  useEffect(() => {
    const onDone = (event: Event) => {
      const detail = event instanceof CustomEvent ? event.detail : null;
      if (pdfJobRefreshesReport(detail, n)) router.refresh();
    };
    window.addEventListener("co-job-done", onDone);
    return () => window.removeEventListener("co-job-done", onDone);
  }, [n, router]);
  const jobQuery = listQuery ? `?${listQuery}` : "";
  const studioHref = `/pipeline/${encodeURIComponent(n)}/cv-studio${jobQuery}`;
  const viewHref = `/api/cv-pdf?n=${encodeURIComponent(n)}&company=${encodeURIComponent(company)}`;
  const job = useMemo(
    () => jobs.filter((j) => j.kind === "pdf" && j.input === n).sort((a, b) => b.startedAt - a.startedAt)[0],
    [jobs, n],
  );
  const start = (mode: "ai" | "rebuild") =>
    startJob({
      title: t("CV PDF · {company}", { company }),
      subtitle: mode === "rebuild" ? t("rebuilt from the AI draft, no AI run") : t("tailored for this role"),
      kind: "pdf",
      input: n,
      page: `/pipeline/${n}`,
      rebuild: mode === "rebuild",
    });
  const [checking, setChecking] = useState(false);
  const [ask, setAsk] = useState<{ preflight: CvPreflight | null; cli: CliChoice } | null>(null);
  // Check what the run will need BEFORE starting it: a CV gap found after the
  // AI work costs the whole run again. Start straight away when nothing is
  // missing; otherwise ask for all of it in one form.
  const generate = async () => {
    if (checking) return;
    setChecking(true);
    try {
      const [preflight, cli] = await Promise.all([fetchPreflight(n), fetchCliChoice()]);
      if (needsAsking(preflight, cli)) setAsk({ preflight, cli });
      else start("ai");
    } finally {
      setChecking(false);
    }
  };
  const dialog = ask && (
    <CvRunDialog
      company={company}
      preflight={ask.preflight}
      cli={ask.cli}
      onClose={() => setAsk(null)}
      onStart={(mode) => {
        setAsk(null);
        start(mode);
      }}
    />
  );

  const state = pdfButtonState(job, onDisk);

  if (state.kind === "running")
    return (
      <Link href={`/jobs/${state.jobId}${jobQuery}`} className="inline-flex items-center justify-center gap-1.5 rounded-full border border-brand/40 bg-brand-soft px-3 py-1 text-xs font-medium text-brand-text max-sm:min-h-[44px]">
        <Loader2 className="size-3.5 animate-spin" /> {t("Generating CV…")}
      </Link>
    );

  if (state.kind === "ready")
    return (
      <span className="inline-flex flex-wrap items-center gap-1">
        <a
          href={viewHref}
          target="_blank"
          rel="noreferrer"
          className="inline-flex items-center justify-center gap-1.5 rounded-full border border-emerald-500/40 bg-emerald-500/10 px-3 py-1 text-xs font-medium text-emerald-800 transition-colors hover:bg-emerald-500/15 dark:text-emerald-400 max-sm:min-h-[44px]"
        >
          <FileText className="size-3.5" /> {t("View tailored CV")}
        </a>
        <CvPdfFileActions viewHref={viewHref} className={quietPill} />
        <Link
          href={studioHref}
          className="inline-flex items-center justify-center gap-1.5 rounded-full border border-brand/40 bg-brand-soft px-3 py-1 text-xs font-medium text-brand-text transition-colors hover:bg-brand-soft/70 max-sm:min-h-[44px]"
        >
          <SlidersHorizontal className="size-3.5" /> {t("Review and customize")}
        </Link>
        <button
          onClick={generate}
          disabled={checking}
          title={t("Regenerate the tailored CV")}
          className="inline-flex items-center justify-center rounded-full p-1 text-faint transition-colors hover:text-brand-text max-sm:min-h-[44px] max-sm:min-w-[44px]"
        >
          {checking ? <Loader2 className="size-3 animate-spin" /> : <RotateCcw className="size-3" />}
        </button>
        <FailureNote failure={state.failure} jobQuery={jobQuery} onRetry={generate} />
        {dialog}
      </span>
    );

  // Point-of-action cost affordance: generating a tailored CV runs the user's
  // AI (spends tokens). Surface it right on the trigger so cost is never a
  // surprise — the community's #1 pain (mirrors Explore's token-honesty).
  return (
    <span className="inline-flex flex-wrap items-center gap-1.5">
      <button
        onClick={generate}
        disabled={checking}
        className="inline-flex items-center justify-center gap-1.5 rounded-full border border-border px-3 py-1 text-xs font-medium text-muted transition-colors hover:border-brand/40 hover:text-brand-text disabled:opacity-70 max-sm:min-h-[44px]"
        title={t("Generate an ATS-optimized CV tailored to this role")}
      >
        {checking ? <Loader2 className="size-3.5 animate-spin" /> : <FileDown className="size-3.5" />}
        {checking ? t("Checking your CV…") : t("Generate tailored CV (PDF)")}
      </button>
      <CostBadge kind="spend" size="xs" />
      <FailureNote failure={state.failure} jobQuery={jobQuery} onRetry={generate} />
      {dialog}
    </span>
  );
}

/** The kept-draft state and the cv.md gaps for report `n`; null when the check could not run. */
async function fetchPreflight(n: string): Promise<CvPreflight | null> {
  try {
    const res = await fetch(`/api/cv-preflight?n=${encodeURIComponent(n)}`, { signal: AbortSignal.timeout(8000) });
    if (!res.ok) return null;
    const data = (await res.json()) as Partial<CvPreflight>;
    if (!Array.isArray(data.issues) || typeof data.cvHash !== "string") return null;
    return { issues: data.issues, cvHash: data.cvHash, draft: data.draft ?? null };
  } catch {
    // The run's own gates still apply; a failed pre-check must not block it.
    return null;
  }
}

async function fetchCliChoice(): Promise<CliChoice> {
  try {
    // Probing every known CLI takes several seconds on Windows; a short limit
    // here turned into a run that failed at the same question a moment later.
    const res = await fetch("/api/clis", { signal: AbortSignal.timeout(30_000) });
    if (!res.ok) return { state: "unknown" };
    const data = (await res.json()) as { clis?: unknown; remembered?: unknown };
    return cliChoiceFor(readSavedCliId(), data.clis, typeof data.remembered === "string" ? data.remembered : null) as CliChoice;
  } catch {
    return { state: "unknown" };
  }
}

function FailureNote({ failure, jobQuery, onRetry }: { failure: PdfFailure; jobQuery: string; onRetry: () => void }) {
  const t = useT();
  if (!failure) return null;
  const explained = explainPdfFailure(failure.reason);
  return (
    <span role="alert" className="inline-flex max-w-md flex-wrap items-start gap-x-2 gap-y-1 text-xs text-red-700 dark:text-red-400">
      <TriangleAlert className="mt-0.5 size-3.5 shrink-0" />
      <span className="min-w-0 flex-1">
        {t("CV not generated. {reason}", { reason: t(explained.text) })}{" "}
        <Link href={`/jobs/${failure.jobId}${jobQuery}`} className="underline" title={t("Open the run log")}>
          {t("Details")}
        </Link>
      </span>
      {explained.fix && (
        <button type="button" onClick={onRetry} className="rounded-full border border-red-500/40 px-2 py-0.5 font-medium transition-colors hover:bg-red-500/10">
          {t("Fix and retry")}
        </button>
      )}
    </span>
  );
}
