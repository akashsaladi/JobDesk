#!/usr/bin/env node
// Says what career-ops has that Job Desk's copy doesn't, and whether it would merge by
// itself. The merge is tried in a throwaway checkout; nothing here changes career-ops/.
//   node scripts/engine-watch.mjs          print the report
//   node scripts/engine-watch.mjs --post   keep one GitHub issue up to date with it
import { execFileSync, spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { APP, git } from "./engine-subtree.mjs";

const TITLE = "career-ops has updates";
const LABEL = "engine-update";
const post = process.argv.includes("--post");
const update = (at, ...args) => {
  const r = spawnSync(process.execPath, [path.join(at, "scripts", "engine-update.mjs"), ...args], { cwd: at, encoding: "utf8", maxBuffer: 64 << 20 });
  return { ok: r.status === 0, out: r.stdout, err: r.stderr.trim() };
};

const news = update(APP, "--dry-run");
if (!news.ok) { console.error(news.err || news.out); process.exit(1); }
const count = Number(/ has (\d+) new commit/.exec(news.out)?.[1] ?? 0);
const report = count ? describe() : "";
console.log(report || "career-ops/ is up to date.");
if (post) publish();

function describe() {
  const trial = tryMerge();
  const list = news.out.slice(news.out.indexOf("\nUpstream") + 1).split("\nNothing was changed.")[0].trim();
  // The list goes in a code block, so names and numbers in upstream's commit messages
  // don't notify anyone or link to the wrong issue.
  return `career-ops has ${count} change${count === 1 ? "" : "s"} that Job Desk doesn't have yet.

${trial}

To bring them in, run \`npm run engine:update\`, test the app and release a new version. The steps are in [docs/ENGINE.md](https://github.com/akashsaladi/JobDesk/blob/main/docs/ENGINE.md).

~~~~text
${list}
~~~~

This issue is refreshed every week and closes when Job Desk has everything.
`;
}

function tryMerge() {
  const dir = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "engine-watch-")), "copy");
  git(["worktree", "add", "--quiet", "--detach", dir, "HEAD"]);
  try {
    const r = update(dir);
    if (r.ok) return "**Merging:** it goes in without conflicts. It hasn't been tested with Job Desk yet.";
    const files = [...r.err.matchAll(/^ {2}(career-ops\/\S+)$/gm)].map((m) => m[1]);
    if (!files.length) throw new Error(`The trial merge failed:\n${r.err}`);
    return `**Merging:** ${files.length} file${files.length === 1 ? " was" : "s were"} changed in both places and need${files.length === 1 ? "s" : ""} sorting out by hand:\n\n${files.map((f) => `- \`${f}\``).join("\n")}`;
  } finally {
    git(["worktree", "remove", "--force", dir]);
    fs.rmSync(path.dirname(dir), { recursive: true, force: true });
  }
}

function publish() {
  const gh = (args, input) => execFileSync("gh", args, { cwd: APP, encoding: "utf8", input, stdio: ["pipe", "pipe", "inherit"] }).trim();
  const open = gh(["issue", "list", "--label", LABEL, "--state", "open", "--json", "number", "--jq", ".[0].number // empty"]);
  if (!count) {
    if (open) gh(["issue", "close", open, "--comment", "Job Desk now has everything from career-ops."]);
  } else if (open) {
    gh(["issue", "edit", open, "--title", `${TITLE} (${count})`, "--body-file", "-"], report);
  } else {
    gh(["label", "create", LABEL, "--description", "New work in career-ops to bring in", "--color", "0E8A9A", "--force"]);
    gh(["issue", "create", "--title", `${TITLE} (${count})`, "--label", LABEL, "--body-file", "-"], report);
  }
}
