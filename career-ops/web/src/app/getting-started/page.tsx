import { doctorState, readApplications } from "@/lib/career-ops";
import { detectClis } from "@/lib/clis";
import { readCvDiskForRows } from "@/lib/read-cv-disk";
import { reportNumberFor } from "@/lib/apply-checklist.mjs";
import { gettingStartedSteps, pickGuideJob } from "@/lib/getting-started.mjs";
import { GettingStarted } from "@/components/getting-started";

export const dynamic = "force-dynamic"; // reads the user's files on every visit

export default async function GettingStartedPage() {
  const applications = readApplications();
  const { hasCv, missing } = doctorState();
  const clis = detectClis().filter((c) => c.installed).map((c) => c.name);
  const job = pickGuideJob(applications);

  let pdfReady = false;
  if (job) {
    const trackerMarked = (job.pdf ?? "").includes("✅");
    const disks = await readCvDiskForRows([
      { n: job.n, company: job.company, trackerMarked, reportNumber: reportNumberFor(job.n, job, null) },
    ]);
    pdfReady = disks[job.n]?.applyPdfReady ?? trackerMarked;
  }

  const state = gettingStartedSteps({
    cliInstalled: clis.length > 0,
    hasCv,
    profileMissing: missing.includes("config/profile.yml"),
    job,
    pdfReady,
  });

  return (
    <GettingStarted
      state={state}
      installedClis={clis}
      job={job ? { n: job.n, company: job.company, role: job.role, score: job.score, status: job.status } : null}
    />
  );
}
