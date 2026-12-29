# Contributing to Job Desk

For bugs, [open an issue](https://github.com/akashsaladi/JobDesk/issues) with your OS, app version, steps to reproduce, and what you expected. Please remove names, contact details, job links and pairing codes from logs and screenshots.

## Run the app

You need Node.js 22.19 or newer (the GitHub builds use 24), stable Rust and the [Tauri prerequisites](https://tauri.app/start/prerequisites/) for your system. The commands are the same in PowerShell, macOS Terminal and a Linux shell.

```bash
git clone https://github.com/akashsaladi/JobDesk.git
cd JobDesk
npm ci
npm run engine:deps
npm run app
```

Choose a separate data folder with a sample profile for development. Keep personal files and signing keys out of commits.

## Check a change

Run `npm run build` and exercise the changed screen with `npm run app`. Pick the relevant tests below. The screen tests need a Chromium browser and the LaTeX tests need pdfLaTeX.

| Command | What it does |
|---|---|
| `npm run app` | Starts the app in development, with hot reload |
| `npm run dev` | Starts the web screens without the desktop engine |
| `npm run build` | Type-checks and builds the screens into `dist/` |
| `npm run engine:deps` | Installs what the career-ops engine needs. Once per checkout |
| `npm run engine:bundle` | Puts the engine and Node.js into `src-tauri/` for a release |
| `npm run engine:status` | Shows which career-ops version is in the repo and how many newer upstream changes there are |
| `npm run engine:update` | Brings in the newest career-ops changes (see [docs/ENGINE.md](docs/ENGINE.md)) |
| `npm run release` | Builds the installer |
| `node scripts/smoke-engine.mjs` | Tests the bundled engine with a throwaway profile |
| `node scripts/test-screens.mjs` | Tests job search, account settings and resume screens in a hidden browser |
| `node scripts/test-one-page.mjs` | Tests the Simple template. Add `--latex` to compile it too |
| `node scripts/test-resumes.mjs` | Tests choosing a template and which resume each job uses, with a test assistant. `--latex` and `--browser` run the parts that make PDFs |
| `node scripts/test-tex-words.mjs` | Checks that a word clicked in the PDF is found in the LaTeX |
| `node scripts/test-requirements.mjs` | Checks what is read from postings about who can apply. Needs `engine:deps` |
| `node scripts/test-directory.mjs` | Checks the employer list and following an employer. Needs `engine:deps` |
| `node scripts/test-report-view.mjs` | Checks how a job report is sorted and worded |
| `node scripts/test-compare.mjs` | Checks what is shown when jobs are compared side by side |
| `node scripts/test-haveloc.mjs` | Checks how campus jobs from Haveloc are read and saved, with a made-up portal |
| `node scripts/test-followups.mjs` | Checks which follow-ups are due, coming up or already sent |
| `node scripts/test-targets.mjs` | Checks that fit checks go by the jobs the person chose. Needs `npm run engine:deps` once |
| `node scripts/test-run-times.mjs` | Checks the local record of how long AI runs take |
| `node scripts/sample-people.mjs <new folder>` | Makes a data folder with two made-up people to try the app with |
| `node scripts/test-phone-queue.mjs` | Checks offline status changes |
| `node scripts/template-previews.mjs` | Makes the template pictures again after a layout change |
| `node scripts/readme-shots.mjs --list` | Lists the sample screenshots. Omit `--list` to regenerate them with Chrome or Edge and pdfLaTeX |

Open a pull request from your branch. Describe the user-visible change, the systems you tried and the tests you ran. Use sample data in any screenshots.

## Project structure

```text
JobDesk/
├── src/                   React screens, also used by the phone app
│   ├── App.tsx            layout, navigation, person switcher
│   ├── state.tsx          data folder, people, jobs
│   ├── engine.ts          talks to the engine
│   ├── update.ts          looks for new versions and installs them
│   ├── resumes.ts         which resume each job uses, and what the shelf shows
│   ├── phone.ts           on a phone: connection, offline copy, waiting changes
│   ├── pages/             Home, Find jobs, My jobs, Job, Resume shelf, Editor and the rest
│   └── ui/                shared parts: forms, PDF reader, template and cover letter dialogs
├── engine/                Node.js side, shipped inside the installer
│   ├── bridge.mjs         one per person; runs career-ops routes and libraries
│   ├── loader.mjs         lets career-ops' web code load outside its web server
│   ├── latex.mjs          builds and compiles LaTeX resumes
│   ├── one-page.mjs       fills in the default template, templates/one-page.tex
│   ├── tailored-run.mjs   makes a resume in the template that was picked
│   ├── own-resume.mjs     resumes people write themselves: new, copy, rename, pictures
│   ├── resumes.mjs        lists the templates and which resume each job uses
│   └── cover.mjs          cover letters
├── career-ops/            the career-ops engine, a git subtree. Change it upstream, not here
├── src-tauri/             Rust shell: windows, engine processes, installers
│   ├── src/sync/          the encrypted link between phone and computer
│   └── gen/android/       Android project
├── scripts/               tests, packaging and release checks
├── docs/                  engine notes and the README's pictures
└── design/                brand kit and early mockups
```

A new file in `engine/` also has to be listed under `resources` in `src-tauri/tauri.conf.json`, or the installer leaves it out.

A person's engine stops after 3 minutes without work and starts again on the next request. Set `JOBDESK_ENGINE_IDLE_MS` to change that.

### Files the app writes

Everything goes into the data folder, under `people/<name>/`.

| File | What it contains |
|---|---|
| `cv.md`, `config/profile.yml` | The profile every resume is made from |
| `reports/NNN-company-date.md` | Fit report for a job, with the job description kept in it |
| `output/*.pdf` | Resumes and cover letters |
| `output/latex/*.tex` | Source of each LaTeX resume |
| `output/latex/content/*.json` | The words of each resume, for laying it out in another template |
| `data/applications.md` | The list of jobs and their status |
| `data/resumes.json` | The default template, which resume each job uses and was sent with, and which ones are archived |

## Package the app

To package an installer for the system you are on, run the following from the repository root.

```bash
npm run engine:bundle
npm run release
```

The bundle script uses the committed engine in `career-ops/` and the local Node.js runtime. The installers appear in `src-tauri/target/release/bundle/`.

For the Android app, install JDK 17, the Android SDK and the NDK, set `ANDROID_HOME` and `NDK_HOME`, add the Rust Android targets and run `npx tauri android build --apk`. Without a signing key the APK comes out unsigned, and Android won't install it.

Pushing a version tag such as `v0.3.7` builds every package on GitHub. The tag has to match the version in `src-tauri/tauri.conf.json`, and `CHANGELOG.md` needs a section for it, because the release page and the note inside the app both show that text. When every check passes, the packages go into a draft release.

### Updates inside the app

The release job signs each package and writes `latest.json`, which installed apps read from the newest published release. A draft reaches nobody. The app installs a package only when its signature matches the public key in `src-tauri/tauri.conf.json` and names the same version. The private key is a GitHub Actions secret (`TAURI_SIGNING_PRIVATE_KEY`) with a copy kept offline. If it were lost or replaced, installed apps would refuse every later update.

Each desktop build also updates itself for real with `scripts/check-update.mjs`: the packaged app gets a damaged package first, which it must refuse, and then a good one. Builds without the key skip that test, so your own fork builds as before.

See the [build workflow](.github/workflows/build.yml) for the Android targets, signing steps and emulator checks.
