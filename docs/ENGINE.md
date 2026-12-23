# The career-ops engine

Job Desk does its job-search work (scanning portals, evaluating postings, tailoring CVs, the tracker) with [career-ops](https://github.com/career-ops-hq/career-ops), an open-source project. A copy of career-ops lives in this repo, in the `career-ops/` folder.

That folder is a git subtree: its files are committed here like the rest of the code, so a clone of Job Desk has everything, with no submodules or extra steps. The history also records which upstream commit the folder came from, which is how newer upstream work gets merged in later.

## How Job Desk uses it

`npm run engine:bundle` copies the engine's committed files from `career-ops/` into `src-tauri/engine-core/`, leaving out tests, docs and CI. It also installs the few npm packages the engine needs and copies Node.js into `src-tauri/node/`. Both folders are git-ignored. `npm run release` then packs them into the installer.

When the app runs, it uses the engine it was built with. The user's data folder (for example `Documents\JobDesk`) holds their people, CVs, reports and tracker, and never any code.

Personal data stays out of `career-ops/`. Its own `.gitignore` and Job Desk's keep `people/`, `cv.md`, `data/`, `reports/` and similar files out of git, and the bundle only takes committed files, so an uncommitted file can't end up in the installer either.

### How resumes hook in

The templates and the record of where each resume went are Job Desk's own. They hook into career-ops from `engine/` and change no file in `career-ops/`:

| File | What it does |
|---|---|
| `loader.mjs` | Loads career-ops' web code outside its web server. It sends imports of `web/src/lib/cv-draft-store.mjs` to `cv-draft-keep.mjs` and of `web/src/lib/tailored-cv-run.ts` to `tailored-run.mjs`. It also opens up four checks in `web/src/lib/cv-from-json.mjs` that career-ops doesn't export |
| `cv-draft-keep.mjs` | Keeps the words the AI wrote for a job in `output/latex/content/`, before career-ops deletes its draft |
| `tailored-run.mjs` | Finishes a tailoring run in the template that was picked. A web page template goes on to career-ops' own function. A LaTeX one is laid out straight from the words, after the same checks |
| `one-page.mjs` | Fills in `templates/one-page.tex`, the default. Classic is career-ops' `build-cv-latex.mjs`, and the web page templates come from its `cv-templates.mjs` |
| `resumes.mjs` | Lists the templates and keeps `data/resumes.json`: the default, the resume each job uses, the one it was sent with and the archived ones. It also points `pdf-index.tsv` at that resume, so assisted apply attaches the right file |
| `bridge.mjs` | Gives the `run` route the picked template and file name. After the `status` route it notes which resume an application went out with |

If upstream changes the career-ops files named here, a hook can break. After an update, run `node scripts/test-one-page.mjs` and `node scripts/test-resumes.mjs` (both need `npm run engine:deps`). Add `--latex` to either one to compile real resumes.

A new file in `engine/` also has to be listed under `resources` in `src-tauri/tauri.conf.json`, or the installer leaves it out.

## Building the installer

```
npm run engine:bundle   # engine and Node.js into src-tauri/
npm run release         # installers in src-tauri/target/release/bundle/
```

If `career-ops/package-lock.json` is committed, the bundle installs exactly those package versions. Upstream doesn't commit a lockfile and its `.gitignore` skips it, so adding one here takes `git add -f`. When upstream later changes its packages, the bundle says so; refresh the lockfile with `npm run engine:deps` and commit it.

To try an engine branch without bringing it into this repo, bundle from a separate checkout instead:

```
node scripts/bundle-engine.mjs --source C:/path/to/career-ops [--ref <branch>]
```

## Updating from upstream

```
npm run engine:status               # which upstream commit we have, how many are newer
npm run engine:update -- --dry-run  # what an update would bring in; changes nothing
npm run engine:update               # merge the latest upstream main
```

The update needs a clean working tree, so commit or stash your work first. It fetches upstream `main`, lists the new commits and the files they touch, points out any of those files that Job Desk has changed too, and then merges. You end up with two new commits:

- `Squashed 'career-ops/' changes from A..B`, which holds upstream's changes (with a list of the upstream commits in its message)
- `career-ops: update to B`, the merge into Job Desk

After that, run the two resume tests above, start the app (`npm run app`), check the parts that changed, then rebuild and push.

To take a tag or a particular commit instead of `main`, use `--ref`, for example `npm run engine:update -- --ref career-ops-v2.0.0`. A commit has to be given as its full 40-character sha.

Under the hood this does the same as `git subtree pull --prefix=career-ops https://github.com/career-ops-hq/career-ops.git main --squash`, which also works by hand. The script fetches first so it can show you what's coming, then merges exactly that commit.

Small, regular updates are easier than one big one after months: fewer files overlap, so fewer conflicts.

### The weekly check

Every Monday, GitHub runs `.github/workflows/engine-watch.yml`. It compares `career-ops/` with upstream and tries the merge in a throwaway copy. If there is anything new, it opens an issue labelled `engine-update` that lists the changes and any files that would conflict. Later runs refresh the same issue and close it once Job Desk has everything. The check never changes the code, so bringing an update in is still `npm run engine:update`.

To see the same report on your computer, run `npm run engine:watch`. To run the check on GitHub right away, open **Actions > Engine updates > Run workflow**.

## When an update conflicts

If upstream changed the same lines as Job Desk, git stops and the script lists the files. For each file:

1. Open it and find the blocks between `<<<<<<<` and `>>>>>>>`. The top half is Job Desk's version and the bottom half is upstream's. VS Code labels them Current and Incoming and has buttons to keep either one or both.
2. Keep what should stay (often a bit of both) and delete the marker lines.
3. Mark it as done: `git add <file>`.

When every file is done, finish with `git commit -m "career-ops: update to <sha>"`. The script prints the exact command. To give up and put everything back the way it was, run `git merge --abort`.

## Changing engine code

Edit the files in `career-ops/` and commit them here like any other change. It helps to keep engine changes in their own commits, with messages starting `career-ops:`, so they are easy to find later (`git log -- career-ops`) and easy to send upstream.

To see a change in the app, restart `npm run app`. It runs `career-ops/` directly once `npm run engine:deps` has been run. Without that it uses the last bundle, so run `npm run engine:bundle` first.

To run engine scripts or tests straight from `career-ops/`, install its packages once with `npm run engine:deps`. They go into `career-ops/node_modules/`, which git ignores.

## Sending fixes upstream

A fix that would help every career-ops user can go to upstream as a pull request, through the fork at [akashsaladi/career-ops](https://github.com/akashsaladi/career-ops):

1. Turn the Job Desk commit into a patch with paths relative to the engine folder. It prints the patch's file name:
   `git format-patch -1 <commit> --relative=career-ops -o ../patches`
2. In a checkout of the fork, make a branch from upstream `main` and apply the patch: `git am ../patches/<file>.patch`
3. Push the branch to the fork and open a pull request against career-ops-hq/career-ops.

When upstream merges it, the next `engine:update` brings the same change back, and git usually merges it without fuss. `git subtree push` doesn't work well with a squashed subtree, so stick to patches.

## Which engine the app runs

Before the engine moved into this repo, a data folder that was itself a career-ops checkout ran that checkout's code. Now the app always runs the engine it ships with, whatever the data folder is. That keeps every user on the code that was built and tested for their release, and means a data folder can't change which code runs.

## How the folder was added

The folder was added once with `git subtree add --prefix=career-ops https://github.com/career-ops-hq/career-ops.git <commit> --squash`, using the upstream commit that the fork's `feat/desktop-app` branch was based on. A second commit brought in Job Desk's own changes to the engine. `npm run engine:status` shows which upstream commit is in now.
