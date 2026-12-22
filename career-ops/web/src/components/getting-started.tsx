"use client";

import { useEffect, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowRight, Check, RefreshCw } from "lucide-react";
import { cn } from "@/lib/cn";
import { buttonVariants } from "@/components/ui/button";
import { useT } from "@/components/i18n-provider";
import { QuickEvaluate } from "@/components/quick-evaluate";

type StepId = "ai" | "cv" | "evaluate" | "tailor" | "apply" | "track";
type GuideState = {
  steps: { id: StepId; done: boolean }[];
  current: StepId | null;
  doneCount: number;
  profileMissing: boolean;
};
type GuideJob = { n: string; company: string; role: string; score: string; status: string } | null;

function Code({ children }: { children: React.ReactNode }) {
  return <code className="rounded bg-surface-hover px-1.5 py-0.5 font-mono text-[0.85em] text-foreground">{children}</code>;
}

function Action({ href, children, primary }: { href: string; children: React.ReactNode; primary?: boolean }) {
  return (
    <Link href={href} className={cn(buttonVariants({ variant: primary ? "primary" : "outline", size: "sm" }))}>
      {children}
      {primary && <ArrowRight className="size-3.5" />}
    </Link>
  );
}

// The beginner's walkthrough: the six steps from setup to a sent application,
// each ticked off from what is on disk, ending on a real job of their own.
export function GettingStarted({ state, installedClis, job }: { state: GuideState; installedClis: string[]; job: GuideJob }) {
  const t = useT();
  const router = useRouter();
  const [checking, startCheck] = useTransition();
  const recheck = () => startCheck(() => router.refresh());

  // Steps finish in other pages or other apps (Config, the CLI, the company's
  // site), so look again whenever the window comes back into view.
  useEffect(() => {
    const onFocus = () => {
      if (document.visibilityState === "visible") router.refresh();
    };
    window.addEventListener("focus", onFocus);
    document.addEventListener("visibilitychange", onFocus);
    return () => {
      window.removeEventListener("focus", onFocus);
      document.removeEventListener("visibilitychange", onFocus);
    };
  }, [router]);

  const jobHref = job ? `/pipeline/${encodeURIComponent(job.n)}` : null;
  const jobLine = job ? `${job.company} · ${job.role}${job.score ? ` · ${job.score}` : ""}` : "";

  const content: Record<StepId, { title: string; body: React.ReactNode; actions?: React.ReactNode }> = {
    ai: {
      title: t("Connect your AI assistant"),
      body: (
        <>
          <p>{t("Job Desk uses an AI that runs on your own laptop to read job posts and write tailored CVs. Install Claude Code, open PowerShell and type")} <Code>claude</Code> {t("once to sign in. Then choose it under Config → AI CLI.")}</p>
          <p className="text-xs">
            {installedClis.length > 0
              ? t("Found on this laptop: {names}", { names: installedClis.join(", ") })
              : t("No AI CLI found on this laptop yet.")}
          </p>
        </>
      ),
      actions: <Action href="/config" primary>{t("Open Config")}</Action>,
    },
    cv: {
      title: t("Add your CV"),
      body: (
        <>
          <p>{t("Every job is matched against your CV, and nothing is added that isn't in it. Paste your CV or drop the PDF on the Today page, or type it in the CV editor.")}</p>
          {state.profileMissing && (
            <p className="rounded-md border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-xs">
              {t("Your profile (target roles, location, pay) isn't set yet, so scores use general defaults. Open PowerShell in your career-ops folder, type")} <Code>claude</Code> {t("and say \"set up my profile\".")}
            </p>
          )}
        </>
      ),
      actions: (
        <>
          <Action href="/" primary>{t("Add my CV")}</Action>
          <Action href="/cv">{t("CV editor")}</Action>
        </>
      ),
    },
    evaluate: {
      title: t("Evaluate your first job"),
      body: (
        <>
          <p>{t("Find a job you like on a company's careers page or LinkedIn, copy its link, and paste it below. Job Desk checks the posting is still open, scores how well it fits your CV from 1 to 5, and writes a report. It takes a few minutes and uses your AI plan.")}</p>
          {job && <p className="text-xs">{t("Your job: {job}", { job: jobLine })}</p>}
        </>
      ),
    },
    tailor: {
      title: t("Read the report, then make a tailored CV"),
      body: (
        <p>{t("Open the job. The report shows the score, what matches, what's missing and whether the posting looks genuine. Below 4.0 out of 5 it's usually better to skip it. If it's worth applying, press Generate PDF: you get a one-page CV reordered for this job, using only what's in your CV.")}</p>
      ),
      actions: jobHref ? <Action href={jobHref} primary>{t("Open the job")}</Action> : undefined,
    },
    apply: {
      title: t("Apply, yourself"),
      body: (
        <p>{t("The apply checklist gives you the tailored CV, answers to copy into the form, and the posting link. You fill in and send the form on the company's site; Job Desk never submits anything for you. Afterwards, set the job's status to Applied.")}</p>
      ),
      actions: jobHref ? <Action href={`${jobHref}/apply`} primary>{t("Open the apply checklist")}</Action> : undefined,
    },
    track: {
      title: t("Keep it up to date"),
      body: (
        <p>{t("Pipeline lists every job and its status, and Follow-ups tells you when to nudge a company that hasn't replied. When you hear back, change the status: Responded, Interview, Offer or Rejected. That's the whole loop; start again at step 3 for the next job.")}</p>
      ),
      actions: (
        <>
          <Action href="/pipeline" primary>{t("Open Pipeline")}</Action>
          <Action href="/followups">{t("Follow-ups")}</Action>
        </>
      ),
    },
  };

  const total = state.steps.length;
  return (
    <div className="mx-auto max-w-3xl px-4 py-6 sm:px-6 sm:py-8 max-sm:pb-24">
      <p className="font-mono text-xs uppercase tracking-widest text-muted">{t("// Getting started")}</p>
      <h1 className="mt-2 text-3xl font-medium tracking-tight text-foreground">{t("From a job link to a sent application")}</h1>
      <p className="mt-3 text-sm text-muted">
        {t("Six steps, done once with a real job of yours. Each step ticks itself off when it's done.")}
      </p>

      <ol className="mt-5 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted" aria-label={t("The workflow")}>
        {[t("Find a job"), t("Evaluate"), t("Tailor CV"), t("Apply"), t("Track")].map((label, i, all) => (
          <li key={label} className="flex items-center gap-2">
            <span className="rounded-full border border-border px-2 py-0.5">{label}</span>
            {i < all.length - 1 && <ArrowRight className="size-3" aria-hidden />}
          </li>
        ))}
      </ol>

      <div className="mt-6 flex items-center gap-3">
        <div className="h-2 flex-1 overflow-hidden rounded-full bg-surface-hover" role="progressbar" aria-valuemin={0} aria-valuemax={total} aria-valuenow={state.doneCount}>
          <div className="h-full rounded-full bg-brand transition-all" style={{ width: `${(state.doneCount / total) * 100}%` }} />
        </div>
        <span className="text-xs text-muted">{t("{done} of {total} done", { done: state.doneCount, total })}</span>
        <button type="button" onClick={recheck} disabled={checking} className={cn(buttonVariants({ variant: "ghost", size: "sm" }))}>
          <RefreshCw className={cn("size-3.5", checking && "animate-spin")} />
          {t("Check again")}
        </button>
      </div>

      {state.current === null && (
        <p className="mt-6 rounded-2xl border border-brand/30 bg-brand-soft px-5 py-4 text-sm text-brand-text">
          {t("You've done the whole loop. For the next job, paste its link on the Today page.")}
        </p>
      )}

      <ol className="mt-6 space-y-3">
        {state.steps.map((step, i) => {
          const c = content[step.id];
          const current = step.id === state.current;
          const waitingForJob = (step.id === "tailor" || step.id === "apply") && !job;
          // Finished steps fold to their title, except the CV step while the profile is still missing.
          const open = !step.done || current || (step.id === "cv" && state.profileMissing);
          return (
            <li
              key={step.id}
              className={cn(
                "rounded-2xl border bg-surface/50 p-5",
                current ? "border-brand/50 shadow-lg" : "border-border",
              )}
            >
              <div className="flex items-start gap-4">
                <span
                  className={cn(
                    "mt-0.5 flex size-7 shrink-0 items-center justify-center rounded-full text-xs font-semibold",
                    step.done ? "bg-brand text-brand-foreground" : current ? "border-2 border-brand text-brand-text" : "border border-border text-muted",
                  )}
                  aria-label={step.done ? t("Done") : t("Step {n}", { n: i + 1 })}
                >
                  {step.done ? <Check className="size-4" /> : i + 1}
                </span>
                <div className="min-w-0 flex-1">
                  <h2 className={cn("text-base font-medium", step.done && !open ? "text-muted" : "text-foreground")}>{c.title}</h2>
                  {open && (
                    <div className="mt-2 space-y-2 text-sm leading-relaxed text-muted">
                      {c.body}
                      {waitingForJob && <p className="text-xs">{t("Do step 3 first: this step uses that job.")}</p>}
                    </div>
                  )}
                  {open && c.actions && (
                    <div className="mt-3 flex flex-wrap gap-2">{c.actions}</div>
                  )}
                  {step.id === "evaluate" && open && (
                    <div className="mt-4">
                      <QuickEvaluate />
                      <p className="mt-2 text-xs text-muted">{t("When the evaluation finishes, press Check again.")}</p>
                    </div>
                  )}
                </div>
              </div>
            </li>
          );
        })}
      </ol>

      <p className="mt-8 text-xs text-muted">
        {t("You can come back here any time from Getting started in the sidebar.")}
      </p>
    </div>
  );
}
