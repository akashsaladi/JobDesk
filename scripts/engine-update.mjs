#!/usr/bin/env node
// Brings new career-ops commits from upstream into career-ops/ (a git subtree).
//
//   npm run engine:update                    merge the latest upstream main
//   npm run engine:update -- --dry-run       show what would come in, change nothing
//   npm run engine:update -- --ref <ref>     a branch, tag or full commit sha instead of main
//   npm run engine:status                    which upstream commit is in, how far behind
//
// --repo <url or path> fetches from somewhere other than career-ops-hq/career-ops.
// --no-fetch (status only) skips asking upstream. See docs/ENGINE.md.
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { APP, PREFIX, UPSTREAM, git, tryGit, lastMerge, short } from "./engine-subtree.mjs";

const USAGE = `Usage:
  npm run engine:update                   bring in the latest upstream main
  npm run engine:update -- --dry-run      only show what would come in
  npm run engine:update -- --ref <branch|tag|full sha> [--repo <url>]
  npm run engine:status [-- --no-fetch]`;

const args = process.argv.slice(2);
const KNOWN = new Set(["--status", "--dry-run", "--no-fetch", "--ref", "--repo", "--help", "-h"]);
for (let i = 0; i < args.length; i++) {
  if (!KNOWN.has(args[i])) stop(`Unknown option: ${args[i]}\n\n${USAGE}`);
  if (args[i] === "--ref" || args[i] === "--repo") i++;
}
if (args.includes("--help") || args.includes("-h")) { console.log(USAGE); process.exit(0); }
const mode = args.includes("--status") ? "status" : args.includes("--dry-run") ? "dry-run" : "update";
const ref = opt("--ref", "main");
const repo = opt("--repo", UPSTREAM);
const list = (s) => (s ? s.split("\n").filter(Boolean) : []);
const indent = (lines, max = Infinity) => lines.slice(0, max).map((l) => `  ${l}`).join("\n") + (lines.length > max ? `\n  ...and ${lines.length - max} more` : "");

try {
  main();
} catch (e) {
  stop(`${e.stderr?.toString().trim() || e.message}`);
}

function main() {
  if (tryGit(["rev-parse", "--is-inside-work-tree"]) !== "true") stop("This has to run inside the Job Desk git repo.");
  if (tryGit(["rev-parse", "--verify", "--quiet", `HEAD:${PREFIX}`]) === null) stop(notAdded());
  const last = lastMerge();
  if (!last) {
    stop("career-ops/ is in the repo, but git has no record of which upstream commit it came from\n" +
      "(no commit with a \"git-subtree-dir: career-ops\" line). Updates only work on a folder that was\n" +
      "added with `git subtree add --prefix=career-ops ... --squash`. See docs/ENGINE.md.");
  }

  if (mode === "status") return status(last);
  if (mode === "update") { needClean(); needSubtree(); }

  const fetched = fetchUpstream(last);
  if (!fetched) stop(`Could not fetch "${ref}" from ${repo}.\nCheck the internet connection, and that "${ref}" is a branch, tag or full commit sha there.`);
  const news = compare(last, fetched);
  if (!news) return;
  if (mode === "dry-run") {
    console.log(`\nNothing was changed. To bring these in: npm run engine:update${again()}`);
    return;
  }
  merge(last, fetched, news);
}

// engine:status
function status(last) {
  const online = !args.includes("--no-fetch");
  const fetched = online ? fetchUpstream(last, true) : null;
  const upDate = tryGit(["log", "-1", "--format=%cs", last.split]);
  const local = list(tryGit(["diff", "--name-only", "--no-renames", last.squash, `HEAD:${PREFIX}`]));
  console.log("Engine: career-ops/ (a git subtree of career-ops-hq/career-ops)");
  console.log(`  Upstream commit:   ${short(last.split)}${upDate ? ` (${upDate})` : ""}, merged in ${short(mergedBy(last.squash))} on ${tryGit(["log", "-1", "--format=%cs", mergedBy(last.squash)]) || last.date}`);
  console.log(`  Job Desk changes:  ${local.length ? `${local.length} file${local.length === 1 ? "" : "s"} differ from that upstream commit` : "none, it matches upstream exactly"}`);
  if (!online) return;
  const head = `  Upstream ${ref}:`;
  const label = head.length < 21 ? head.padEnd(21) : `${head} `;
  if (!fetched) { console.log(`${label}could not reach ${repo} (offline?)`); return; }
  const when = tryGit(["log", "-1", "--format=%cs", fetched]);
  if (fetched === last.split) { console.log(`${label}up to date`); return; }
  if (!have(last.split)) { console.log(`${label}latest is ${short(fetched)}${when ? ` (${when})` : ""}; can't count how far behind`); return; }
  if (isAncestor(fetched, last.split)) { console.log(`${label}${short(fetched)} is older than what career-ops/ has; nothing new`); return; }
  const n = count(last.split, fetched);
  console.log(`${label}${n} newer commit${n === 1 ? "" : "s"}, latest ${short(fetched)}${when ? ` (${when})` : ""}`);
  console.log(`\nTo look first: npm run engine:update -- --dry-run${again("")}\nTo bring them in: npm run engine:update${again()}`);
}

// What upstream has that career-ops/ doesn't. Returns the number of new commits (0: nothing to do).
function compare(last, fetched) {
  if (fetched === last.split) {
    console.log(`career-ops/ already has upstream ${ref} (${short(fetched)}). Nothing to update.`);
    return 0;
  }
  if (!have(last.split)) stop(`Upstream ${ref} does not contain ${short(last.split)}, the commit career-ops/ came from. Try --ref with the branch it came from.`);
  if (isAncestor(fetched, last.split)) {
    console.log(`Upstream ${ref} (${short(fetched)}) is older than what career-ops/ already has (${short(last.split)}). Nothing to update.`);
    return 0;
  }
  const n = count(last.split, fetched);
  const dropped = count(fetched, last.split);
  console.log(`\nUpstream ${ref} has ${n} new commit${n === 1 ? "" : "s"} (${short(last.split)} -> ${short(fetched)}):`);
  console.log(indent(list(git(["log", "--oneline", "--no-decorate", `${last.split}..${fetched}`])), 15));
  if (dropped) console.log(`\nHeads up: ${dropped} commit${dropped === 1 ? "" : "s"} career-ops/ came with ${dropped === 1 ? "is" : "are"} not on ${ref}; merging will take ${dropped === 1 ? "it" : "them"} back out.`);

  const changed = list(git(["diff", "--name-status", "--no-renames", last.split, fetched]));
  console.log(`\nFiles it changes in career-ops/ (${git(["diff", "--shortstat", last.split, fetched]).trim()}):`);
  console.log(indent(changed.map((l) => l.replace(/^(\w)\t/, `$1  ${PREFIX}/`)), 30));

  // Files Job Desk changed too: the ones git may need a hand with.
  const ours = new Set(list(git(["diff", "--name-only", "--no-renames", last.squash, `HEAD:${PREFIX}`])));
  const both = changed.map((l) => l.split("\t").pop()).filter((f) => ours.has(f));
  if (both.length) {
    console.log(`\nAlso changed in Job Desk, so these may need sorting out by hand when merging:`);
    console.log(indent(both.map((f) => `${PREFIX}/${f}`), 30));
  } else {
    console.log("\nNone of these files were changed in Job Desk, so the merge should go through on its own.");
  }
  return n;
}

function merge(last, fetched, news) {
  const before = git(["rev-parse", "HEAD"]);
  const tag = isSha(ref) || ref === "main" ? "" : ` (${ref})`;
  const msg = `career-ops: update to ${short(fetched)}${tag}`;
  console.log(`\nMerging into career-ops/ as "${msg}"...`);
  // Same as `git subtree pull --squash`, but merges exactly the commit fetched and shown above.
  const r = spawnSync("git", ["subtree", "merge", `--prefix=${PREFIX}`, fetched, "--squash", "-m", msg], { cwd: APP, stdio: "inherit" });
  const merging = tryGit(["rev-parse", "--verify", "--quiet", "MERGE_HEAD"]) !== null;
  const conflicts = list(tryGit(["diff", "--name-only", "--diff-filter=U"]));

  if (r.status === 0 && !merging) {
    const after = git(["rev-parse", "HEAD"]);
    if (after === before) { console.log("\nNothing changed."); return; }
    const what = isSha(ref) ? `upstream commit ${short(fetched)}` : `upstream ${ref} at ${short(fetched)}`;
    console.log(`\nDone. career-ops/ now has ${what} (${news} new commit${news === 1 ? "" : "s"}; ${git(["diff", "--shortstat", before, after]).trim()}).`);
    console.log(`The update is commit ${short(after)}.`);
    console.log("Next:\n  1. Try it:  npm run app\n  2. Ship it: npm run engine:bundle, then npm run release\n  3. Push:    git push");
    console.log(`Changed your mind? Before pushing, this puts everything back:  git reset --hard ${short(before)}`);
    return;
  }
  if (merging && conflicts.length) {
    stop(`The update stopped: these files were changed both upstream and in Job Desk,\nand git could not combine them on its own:\n${indent(conflicts)}\n\n` +
      "To finish the update:\n" +
      "  1. Open each file and find the blocks between <<<<<<< and >>>>>>>.\n" +
      "     The top half is Job Desk's version, the bottom half is upstream's (in VS Code: Current / Incoming).\n" +
      "     Keep what should stay (often a bit of both) and delete the marker lines.\n" +
      "  2. Mark each fixed file as done:   git add <file>\n" +
      `  3. Finish the update:              git commit -m "${msg}"\n\n` +
      "To back out instead and leave everything as it was:\n" +
      "  git merge --abort");
  }
  if (merging) {
    stop(`The merge stopped before it was committed. Finish it with:\n  git commit -m "${msg}"\nor back out with:\n  git merge --abort`);
  }
  stop(`git subtree stopped with an error (see above). ${git(["rev-parse", "HEAD"]) === before ? "Nothing was changed." : "Check git log and git status."}`);
}

// Fetch ref into FETCH_HEAD and return its commit. Telling git which upstream commit we
// already have (--negotiation-tip) keeps it from downloading the whole history again.
function fetchUpstream(last, quiet = false) {
  if (!quiet) console.log(`Fetching ${ref} from ${repo}...`);
  const run = (extra, silent) => spawnSync("git", ["-C", APP, "fetch", "--no-tags", "--quiet", ...extra, repo, ref], { stdio: ["ignore", "inherit", silent ? "ignore" : "inherit"] }).status === 0;
  // If the hint trips git up, the plain fetch runs and shows any error.
  const ok = (have(last.split) && run([`--negotiation-tip=${last.split}`], true)) || run([], quiet);
  return ok ? tryGit(["rev-parse", "--verify", "--quiet", "FETCH_HEAD^{commit}"]) : null;
}

function needClean() {
  if (tryGit(["rev-parse", "--verify", "--quiet", "MERGE_HEAD"]) !== null) {
    stop("A merge is still in progress. Finish it with git commit, or back out with git merge --abort, then run this again.");
  }
  const dirty = list(git(["status", "--porcelain", "--untracked-files=no"]));
  if (dirty.length) stop(`Commit or stash these changes first; the update needs a clean working tree:\n${indent(dirty, 15)}`);
}

function needSubtree() {
  const r = spawnSync("git", ["subtree"], { encoding: "utf8" });
  if (!/git subtree/.test(`${r.stdout}${r.stderr}`)) stop("This Git has no `git subtree` command. Git for Windows includes it: install or update Git, then try again.");
}

function notAdded() {
  const here = fs.existsSync(path.join(APP, PREFIX));
  return here
    ? "career-ops/ is here but not committed yet. Commit it first (see docs/ENGINE.md)."
    : "career-ops/ is not in this repo yet, so there is nothing to " + (mode === "update" ? "update" : "check") + ".\n" +
      "It gets added once, from a clean working tree, with:\n" +
      `  git subtree add --prefix=${PREFIX} ${UPSTREAM} <commit> --squash\n` +
      "See docs/ENGINE.md, \"How the folder was added\".";
}

// The same options again, for the "run this next" hints.
function again(lead = " --") {
  const q = (v) => (/\s/.test(v) ? `"${v}"` : v);
  const extra = [...(ref === "main" ? [] : ["--ref", q(ref)]), ...(repo === UPSTREAM ? [] : ["--repo", q(repo)])];
  return extra.length ? `${lead} ${extra.join(" ")}` : "";
}

// The commit on the main line that merged a squash in (falls back to the squash itself).
function mergedBy(squash) {
  return list(tryGit(["rev-list", "--reverse", "--ancestry-path", "--merges", `${squash}..HEAD`]))[0] || squash;
}

function isSha(s) { return /^[0-9a-f]{40}$/i.test(s); }
function have(sha) { return tryGit(["cat-file", "-e", `${sha}^{commit}`]) !== null; }
function isAncestor(a, b) { return spawnSync("git", ["-C", APP, "merge-base", "--is-ancestor", a, b]).status === 0; }
function count(from, to) { return Number(git(["rev-list", "--count", `${from}..${to}`])); }

function opt(k, d) {
  const i = args.indexOf(k);
  if (i < 0) return d;
  const v = args[i + 1];
  if (!v || v.startsWith("-")) stop(`${k} needs a value.\n\n${USAGE}`);
  return v;
}

function stop(msg) {
  console.error(`\n${msg}\n`);
  process.exit(1);
}
