// Shared bits for the scripts that work on career-ops/, the engine kept in this repo
// as a git subtree. See docs/ENGINE.md.
import { execFileSync } from "node:child_process";
import path from "node:path";

export const PREFIX = "career-ops";
export const UPSTREAM = "https://github.com/career-ops-hq/career-ops.git";
export const APP = path.resolve(import.meta.dirname, "..");

// git in the Job Desk repo. GIT_OPTIONAL_LOCKS=0 stops read-only commands such as
// `git status` from rewriting the index as a side effect.
export function git(args) {
  return execFileSync("git", ["-C", APP, ...args], {
    encoding: "utf8",
    maxBuffer: 256 * 1024 * 1024,
    stdio: ["ignore", "pipe", "pipe"],
    env: { ...process.env, GIT_OPTIONAL_LOCKS: "0" },
  }).trimEnd();
}

export function tryGit(args) {
  try { return git(args); } catch { return null; }
}

// The latest `git subtree ... --squash` record for career-ops/ reachable from ref:
//   squash  the squash commit (its tree is upstream's tree at `split`)
//   split   the upstream commit it brought in (its git-subtree-split line)
//   commit  the commit carrying the record, and `date` when it was made
export function lastMerge(ref = "HEAD") {
  const log = tryGit(["log", `--grep=^git-subtree-dir: ${PREFIX}/*$`, "--format=%H%x1f%cs%x1f%B%x1e", ref]) || "";
  for (const rec of log.split("\x1e")) {
    const [commit, date, body = ""] = rec.trim().split("\x1f");
    const field = (k) => body.match(new RegExp(`^${k}:[ \\t]*(\\S+)`, "m"))?.[1];
    if (field("git-subtree-dir")?.replace(/\/+$/, "") !== PREFIX) continue;
    const split = field("git-subtree-split");
    if (!split) continue;
    // A record with a mainline line is a rejoin merge; its second parent is the squash.
    const squash = field("git-subtree-mainline") ? tryGit(["rev-parse", `${commit}^2`]) : commit;
    return { squash, split, commit, date };
  }
  return null;
}

export const short = (sha) => tryGit(["rev-parse", "--short", sha]) || sha.slice(0, 7);
