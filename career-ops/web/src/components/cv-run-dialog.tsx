"use client";

// Asks for everything a tailored-CV run needs in ONE form, before any AI work:
// the dates (or title) of each job cv.md is missing them for, which AI tool to
// use when several are installed, and, when the AI already wrote this CV in a
// run that failed later, whether to rebuild it without the AI.

import { useId, useRef, useState } from "react";
import Link from "next/link";
import { Loader2, Sparkles, X } from "lucide-react";
import { Modal } from "@/components/ui/modal";
import { useT } from "@/components/i18n-provider";
import { persistCliId } from "@/lib/saved-cli";
import { cn } from "@/lib/cn";

export type CvIssue = {
  id: string;
  kind: "experience-dates" | "experience-title";
  index: number;
  company: string;
  title: string | null;
  needs: ("title" | "dates")[];
  message: string;
};
export type CvPreflight = { issues: CvIssue[]; cvHash: string; draft: { savedAt: number } | null };
export type CliChoice =
  | { state: "ok"; id: string }
  | { state: "choose"; options: { id: string; name: string }[] }
  | { state: "missing" }
  | { state: "unknown" };

const inputCls =
  "w-full rounded-md border border-border bg-surface/60 px-3 py-2 text-sm outline-none transition-colors placeholder:text-faint focus:border-brand/50 focus-visible:ring-2 focus-visible:ring-brand/40";

export function CvRunDialog({
  company,
  preflight,
  cli,
  onClose,
  onStart,
}: {
  company: string;
  preflight: CvPreflight | null;
  cli: CliChoice;
  onClose: () => void;
  onStart: (mode: "ai" | "rebuild") => void;
}) {
  const t = useT();
  const id = useId();
  const firstRef = useRef<HTMLInputElement>(null);
  const issues = preflight?.issues ?? [];
  const draft = preflight?.draft ?? null;
  const [answers, setAnswers] = useState<Record<number, { dates: string; title: string }>>({});
  const [cliPick, setCliPick] = useState(cli.state === "choose" ? cli.options[0]?.id ?? "" : "");
  const [busy, setBusy] = useState<"ai" | "rebuild" | null>(null);
  const [error, setError] = useState<{ text: string; index?: number } | null>(null);

  const answer = (index: number) => answers[index] ?? { dates: "", title: "" };
  const setAnswer = (index: number, field: "dates" | "title", value: string) =>
    setAnswers((a) => ({ ...a, [index]: { ...answer(index), [field]: value } }));

  const go = async (mode: "ai" | "rebuild") => {
    setError(null);
    setBusy(mode);
    try {
      if (issues.length && preflight) {
        const res = await fetch("/api/cv-preflight", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            cvHash: preflight.cvHash,
            fixes: issues.map((issue) => ({
              index: issue.index,
              dates: answer(issue.index).dates,
              title: issue.needs.includes("title") ? answer(issue.index).title : undefined,
            })),
          }),
        });
        const data = (await res.json().catch(() => ({}))) as { error?: string; index?: number; issues?: CvIssue[] };
        if (!res.ok) {
          setError({ text: data.error || t("Couldn't save your CV. Try again."), index: data.index });
          return;
        }
        if (data.issues?.length) {
          setError({ text: t("Some jobs still have no dates. Close this and open your CV page to check them.") });
          return;
        }
      }
      if (mode === "ai" && cli.state === "choose") {
        if (!cliPick) {
          setError({ text: t("Pick the AI tool to use.") });
          return;
        }
        persistCliId(cliPick);
      }
      onStart(mode);
    } catch {
      setError({ text: t("Couldn't reach career-ops. Try again.") });
    } finally {
      setBusy(null);
    }
  };

  const aiBlocked = cli.state === "missing";
  const savedOn = draft ? new Date(draft.savedAt).toLocaleString() : "";

  return (
    <Modal
      isOpen
      onClose={onClose}
      labelledBy={`${id}-title`}
      initialFocusRef={issues.length ? firstRef : undefined}
      overlayClassName="bg-black/50 backdrop-blur-none"
      panelClassName="max-w-lg p-5 shadow-xl"
    >
      <div className="flex items-start justify-between gap-4">
        <div>
          <h2 id={`${id}-title`} className="font-display text-lg">{t("Before your {company} CV is made", { company })}</h2>
          <p className="mt-0.5 text-sm text-muted">{t("Everything needed, asked once, before any AI work starts.")}</p>
        </div>
        <button type="button" onClick={onClose} aria-label={t("Close")} className="rounded p-1 text-faint transition hover:text-foreground">
          <X className="size-4" />
        </button>
      </div>

      <form
        className="mt-4 space-y-4"
        onSubmit={(e) => {
          e.preventDefault();
          void go(draft ? "rebuild" : "ai");
        }}
      >
        {issues.length > 0 && (
          <section className="space-y-3">
            <h3 className="text-sm font-medium">{t("Your CV is missing")}</h3>
            {issues.map((issue, i) => (
              <div key={issue.id} className={cn("rounded-md border p-3", error?.index === issue.index ? "border-red-500/50" : "border-border")}>
                <p className="text-sm">{issue.message}</p>
                <div className="mt-2 grid gap-2">
                  {issue.needs.includes("title") && (
                    <label className="block text-xs font-medium text-muted">
                      {t("Job title")}
                      <input
                        ref={i === 0 ? firstRef : undefined}
                        required
                        value={answer(issue.index).title}
                        onChange={(e) => setAnswer(issue.index, "title", e.target.value)}
                        className={cn(inputCls, "mt-1")}
                      />
                    </label>
                  )}
                  <label className="block text-xs font-medium text-muted">
                    {t("Dates")}
                    <input
                      ref={i === 0 && !issue.needs.includes("title") ? firstRef : undefined}
                      required
                      placeholder={t("Aug 2026 - Dec 2026, or 2024 - Present")}
                      value={answer(issue.index).dates}
                      onChange={(e) => setAnswer(issue.index, "dates", e.target.value)}
                      className={cn(inputCls, "mt-1")}
                    />
                  </label>
                </div>
              </div>
            ))}
            <p className="text-xs text-faint">{t("Saved into cv.md exactly as you type it, with a backup of the old file.")}</p>
          </section>
        )}

        {cli.state === "choose" && (
          <fieldset className="space-y-2">
            <legend className="text-sm font-medium">{draft ? t("If you start over, which AI tool should write it?") : t("Which AI tool should write it?")}</legend>
            {cli.options.map((option) => (
              <label key={option.id} className="flex items-center gap-2 text-sm">
                <input type="radio" name={`${id}-cli`} value={option.id} checked={cliPick === option.id} onChange={() => setCliPick(option.id)} />
                {option.name}
                {option.id === "claude" && <span className="text-xs text-faint">{t("(recommended)")}</span>}
              </label>
            ))}
            <p className="text-xs text-faint">{t("Remembered for next time. You can change it in Config.")}</p>
          </fieldset>
        )}

        {aiBlocked && (
          <p className="text-sm text-red-600 dark:text-red-400">
            {t("No AI tool is installed on this computer.")}{" "}
            <Link href="/config" className="underline">{t("Open Config for install links")}</Link>
          </p>
        )}

        {draft && (
          <section className="rounded-md border border-emerald-500/30 bg-emerald-500/5 p-3 text-sm">
            <p>
              {t("The AI already wrote this CV ({when}), but a check stopped it before the PDF. Rebuild it from that draft: no AI run, no token cost.", { when: savedOn })}
            </p>
          </section>
        )}

        {error && <p role="alert" className="text-xs text-red-500">{error.text}</p>}

        <div className="flex flex-wrap justify-end gap-2 pt-1">
          <button type="button" onClick={onClose} className="rounded-md px-3 py-2 text-sm text-muted transition hover:text-foreground">
            {t("Cancel")}
          </button>
          {draft && (
            <button
              type="button"
              disabled={busy !== null || aiBlocked}
              onClick={() => void go("ai")}
              className="rounded-md border border-border px-3 py-2 text-sm text-muted transition hover:text-foreground disabled:opacity-60"
            >
              {busy === "ai" && <Loader2 className="mr-1.5 inline size-3.5 animate-spin" />}
              {t("Start over with AI")}
            </button>
          )}
          <button
            type="submit"
            disabled={busy !== null || (!draft && aiBlocked)}
            className="inline-flex items-center gap-1.5 rounded-md bg-brand px-3 py-2 text-sm font-medium text-brand-foreground transition-colors hover:bg-brand-200 disabled:pointer-events-none disabled:opacity-60"
          >
            {busy === (draft ? "rebuild" : "ai") ? <Loader2 className="size-3.5 animate-spin" /> : !draft && <Sparkles className="size-3.5" />}
            {draft ? t("Rebuild without AI") : issues.length ? t("Save and generate") : t("Generate")}
          </button>
        </div>
      </form>
    </Modal>
  );
}
