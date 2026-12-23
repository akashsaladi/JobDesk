<div align="center">

# Job Desk

**Find openings, tailor your resume and track applications on Windows, macOS and Linux, with an Android app that syncs over your own Wi-Fi.**

[![Download](https://img.shields.io/badge/Download-latest%20release-2EA44F?logo=github&logoColor=white)](https://github.com/akashsaladi/JobDesk/releases/latest)
[![Platform](https://img.shields.io/badge/Platform-Windows%20%7C%20macOS%20%7C%20Linux%20%7C%20Android-0078D6)](#download)
[![Build](https://github.com/akashsaladi/JobDesk/actions/workflows/build.yml/badge.svg)](https://github.com/akashsaladi/JobDesk/actions/workflows/build.yml)
[![Tauri](https://img.shields.io/badge/Tauri-2-24C8DB?logo=tauri&logoColor=white)](https://tauri.app/)
[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](LICENSE)
[![React](https://img.shields.io/badge/React-19-61DAFB?logo=react&logoColor=black)](https://react.dev/)
[![TypeScript](https://img.shields.io/badge/TypeScript-5.9-3178C6?logo=typescript&logoColor=white)](https://www.typescriptlang.org/)
[![Rust](https://img.shields.io/badge/Rust-stable-000000?logo=rust&logoColor=white)](https://www.rust-lang.org/)

[Download](#download) •
[Overview](#overview) •
[How it works](#how-it-works) •
[Build from source](#quick-start-build-from-source) •
[Project structure](#project-structure) •
[Team](#team)

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="design/brand-kit/JobDesk-Brand-Kit/dark/brand/horizontal.png">
  <img src="design/brand-kit/JobDesk-Brand-Kit/light/brand/horizontal.png" width="50%" alt="Job Desk">
</picture>

</div>

---

## Table of contents

- [Overview](#overview)
- [Key results](#key-results)
- [How it works](#how-it-works)
- [Download](#download)
- [Quick start (build from source)](#quick-start-build-from-source)
- [Usage](#usage)
- [Project structure](#project-structure)
- [Output files](#output-files)
- [Documentation](#documentation)
- [Troubleshooting](#troubleshooting)
- [Contributing](#contributing)
- [Team](#team)
- [Acknowledgements](#acknowledgements)
- [License](#license)

---

## Overview

Job Desk brings the [career-ops](https://github.com/career-ops-hq/career-ops) engine to the desktop. Each person gets a separate folder for their profile, saved postings, application tracker and documents. You review each application and submit it yourself.

- **Find jobs** by following companies, searching job sites, syncing Haveloc or pasting a posting. Company scans can also run on their own, from hourly to daily. Filter by source and posting date, or sort by closing time.
- **Save a job** with **⋯ → Move to My jobs**. Choose **Check fit** for a score and a report. You can still use saved Haveloc postings for practice after the deadline.
- **Prepare an application** with a tailored resume, a cover letter and a check of PDF readability and keyword coverage. For Haveloc, open the posting and upload the resume there.
- **Edit and review files** in the built-in LaTeX editor and PDF reader. The resume shelf keeps drafts together, and My files opens documents from your data folder.
- **Track progress** through interviews, follow-ups and deadlines. Practice interview answers and save examples from your own experience.
- **Use your phone** to read reports and resumes, change a job's status and start work on the computer. The phone keeps a copy, so it also works away from home.

The computer does the scoring, the writing and the LaTeX. The phone needs a computer to pair with and can't run the engine by itself.

## Key results

| Release detail | Value |
|---|---|
| Computers | Windows 10 and 11 (x64, and ARM on Windows 11), macOS 11 or newer (Apple and Intel chips), Linux (x64 and ARM) |
| Phones | Android 7 or newer |
| Bundled runtime | Node.js and career-ops, in every desktop build |
| Startup | Five-second splash while the app loads, with a static option under reduced motion |
| Storage | One local folder per profile. A paired phone keeps a copy of the jobs, reports and resumes of the profiles you open on it |
| Checked on every build | The packaged engine and app on all six desktop builds, and a phone paired with the Linux app |

## How it works

```mermaid
flowchart LR
    A["Job Desk window<br/>(React)"] -->|invoke| B["Tauri shell<br/>(Rust)"]
    B -->|one process per person| C["Engine bridge<br/>(Node.js)"]
    C --> D["career-ops engine"]
    D --> E["Configured assistant"]
    D --> F["people/&lt;name&gt;/<br/>cv.md, tracker, reports, PDFs"]
    P["Android app<br/>(most of the same screens, offline copy)"] <-->|encrypted, same Wi-Fi| B
```

The desktop window starts a separate engine process for each active profile. The engine reads the profile and tracker from disk. When you request a fit report or a draft, the configured assistant can send relevant profile and posting text to its provider.

Scans read company career pages and job sites directly. If you tick **Include the CareerOps hiring map**, your search filters (such as job titles and country) and dates go to career-ops.org, but your resume doesn't. Automatic scans are off until you choose how often, and they only run while Job Desk is open.

A paired phone talks straight to the computer over the local network. The QR code carries a one-time key, and the phone then gets its own key, which you can remove in Settings. If a job's status changed on both sides while they were apart, the phone asks which one to keep.

## Download

Get the file for your device from the [latest release](https://github.com/akashsaladi/JobDesk/releases/latest), under **Assets**.

| Your device | File ends in |
|---|---|
| Windows 10 or 11 (most PCs) | `_windows_x64-setup.exe` |
| Windows 11 on ARM | `_windows_arm64-setup.exe` |
| Mac with an Apple chip (M1 or newer) | `_macos_apple-silicon.dmg` |
| Mac with an Intel chip | `_macos_intel.dmg` |
| Ubuntu, Debian, Mint | `_linux_x64.deb` or `_linux_arm64.deb` |
| Fedora, openSUSE | `_linux_x64.rpm` or `_linux_arm64.rpm` |
| Other Linux distributions | `_linux_x64.AppImage` or `_linux_arm64.AppImage` |
| Android phone or tablet | `_android.apk` |

The desktop installers aren't signed with a paid certificate, so Windows and macOS warn you the first time. Compare the download with `SHA256SUMS.txt` on the release page if you want to be sure of it.

- **Windows:** in the SmartScreen window, choose **More info**, then **Run anyway**. The installer runs under your Windows account and downloads WebView2 if needed.
- **macOS:** drag Job Desk to Applications and open it. When macOS blocks it, go to **System Settings > Privacy & Security** and choose **Open Anyway**.
- **Linux:** run `sudo apt install ./<file>.deb` or `sudo dnf install ./<file>.rpm` (`sudo zypper install` on openSUSE). For the AppImage, run `chmod +x <file>.AppImage` and open it.

On first launch, choose your existing data folder or create a new one in `Documents/JobDesk`, then add your profile and resume. Sign in to a supported assistant for scoring and writing. LaTeX resumes also need MiKTeX (Windows), BasicTeX (macOS) or TeX Live (Linux), which the Setup screen can install.

To update, close Job Desk and install the newer version over it. Keep your existing data folder selected.

### Add your phone

1. Open the APK on the phone and let your browser or file app install it.
2. On the computer, open **Settings**, turn on **Use Job Desk on your phone** and choose **Add a phone**.
3. On the phone, choose **Scan the code** while both are on the same Wi-Fi.

The two sync whenever they share a network and Job Desk is open on the computer. A job status you change elsewhere waits on the phone until then. Other changes need the computer.

## Quick start (build from source)

You need Node.js 22.19 or newer (the builds use 24), stable Rust and the [Tauri prerequisites](https://tauri.app/start/prerequisites/) for your system. The commands are the same in PowerShell, macOS Terminal and a Linux shell.

```bash
git clone https://github.com/akashsaladi/JobDesk.git
cd JobDesk
npm ci
npm run engine:deps
npm run app
```

To package an installer for the system you are on, run the following from the repository root.

```bash
npm run engine:bundle
npm run release
```

The bundle script uses the committed engine in `career-ops/` and the local Node.js runtime. The installers appear in `src-tauri/target/release/bundle/`.

For the Android app, install JDK 17, the Android SDK and the NDK, set `ANDROID_HOME` and `NDK_HOME`, add the Rust Android targets and run `npx tauri android build --apk`. Without a signing key the APK comes out unsigned, and Android won't install it.

Pushing a version tag such as `v0.3.0` builds every package on GitHub. The tag has to match the version in `src-tauri/tauri.conf.json`. When every check passes, the packages go into a draft release.

## Usage

<a id="how-to-use"></a>

In **Find jobs**, star a posting to shortlist it. Select **Check all shortlisted** to evaluate the group. Open a job in **My jobs** to make a tailored resume or draft a cover letter.

| Command | What it does |
|---|---|
| `npm run app` | Starts the app in development, with hot reload |
| `npm run dev` | Starts only the web screens on http://localhost:1420 (no engine) |
| `npm run build` | Type-checks and builds the screens into `dist/` |
| `npm run engine:bundle` | Puts the engine and Node.js into `src-tauri/` for a release |
| `npm run engine:status` | Shows which career-ops version is in the repo and how many newer upstream changes there are |
| `npm run engine:update` | Brings in the newest career-ops changes (see [docs/ENGINE.md](docs/ENGINE.md)) |
| `npm run release` | Builds the installer |
| `node scripts/smoke-engine.mjs` | Tests the bundled engine with a throwaway profile |
| `node scripts/test-screens.mjs` | Tests finding jobs and the AI account screen in a hidden browser |

Shortcuts in the app (on a Mac, use `⌘` in place of `Ctrl`):

| Keys | Where | What it does |
|---|---|---|
| `Ctrl K` | anywhere | Search for any screen or job |
| `Alt ←` | anywhere | Go back |
| `Ctrl J` | LaTeX editor | Show the cursor's line in the PDF |
| Double-click the PDF | LaTeX editor | Jump to that line in the source |
| `Ctrl` + wheel, or pinch | PDF reader | Zoom in and out |
| `Ctrl P` | PDF reader | Print |
| `Esc` | PDF reader | Close it |

**Engine idle time:** a person's engine stops after 3 minutes without work and starts again on the next request. Set `JOBDESK_ENGINE_IDLE_MS` to change it.

---

## Project structure

```
JobDesk/
├── README.md              ← you are here
├── package.json           ← scripts and web dependencies
├── index.html
├── src/                   ← the screens (React + TypeScript)
│   ├── App.tsx            ← layout, navigation, person switcher
│   ├── state.tsx          ← data folder, people, jobs
│   ├── engine.ts          ← talks to the engine
│   ├── phone.ts           ← on a phone: connection, offline copy, waiting changes
│   ├── pages/             ← Home, Find jobs, My jobs, Job, Resume shelf, Editor, ...
│   └── ui/                ← shared parts: forms, PDF reader, cover letter dialog
├── engine/                ← Node.js side, shipped inside the installer
│   ├── bridge.mjs         ← one per person; runs career-ops routes and libraries
│   ├── loader.mjs         ← lets career-ops' web code load outside its web server
│   ├── latex.mjs          ← builds and compiles LaTeX resumes
│   ├── cover.mjs          ← "Write with AI" cover letters
│   └── ...
├── career-ops/            ← the career-ops engine, kept in step with upstream (git subtree)
├── src-tauri/             ← Rust shell: windows, engine processes, installer config
│   ├── src/sync/          ← the encrypted link between phone and computer
│   └── gen/android/       ← Android project
├── docs/ENGINE.md         ← how the engine is kept up to date
├── scripts/
│   ├── bundle-engine.mjs  ← copies the engine and Node.js for a release
│   ├── check-packages.sh  ← opens and tests each desktop package
│   ├── check-phone.mjs    ← pairs the APK with the desktop app and uses both
│   └── engine-update.mjs  ← engine:status and engine:update
└── design/                ← brand kit and early mockups
```

---

## Output files

Everything is written into the person's own folder, `people/<name>/`, by career-ops:

| File | What it contains |
|---|---|
| `reports/NNN-company-date.md` | Fit report for a job, with the job description archived |
| `output/*.pdf` | Tailored resumes and cover letters |
| `output/latex/*.tex` | LaTeX source of each resume, editable in the app |
| `data/applications.md` | The tracker |

---

## Documentation

| Document | Who it is for |
|---|---|
| [Engine maintenance](docs/ENGINE.md) | Updating and packaging the bundled engine |
| [career-ops README](https://github.com/career-ops-hq/career-ops#readme) | How the engine scores jobs and writes resumes |
| [`design/brand-kit/JobDesk-Brand-Kit/README.md`](design/brand-kit/JobDesk-Brand-Kit/README.md) | Logos, colours and fonts |

---

## Troubleshooting

| Problem | Fix |
|---|---|
| "No AI assistant is installed" | Install Claude Code (Setup offers it on first launch), sign in once, then restart Job Desk |
| LaTeX resume won't compile | Install MiKTeX, BasicTeX or TeX Live, restart Job Desk, then use "Rebuild from my resume" in the editor |
| "Fact check failed" | A line isn't backed by your `cv.md`. Add the fact to `cv.md` if it's true, or let the app rebuild the resume |
| Deleted a resume by mistake | Open the Recycle Bin or Trash and restore it |
| A change made outside the app doesn't show | Press **Reload** on My jobs |
| The phone can't reach the computer | Put both on the same Wi-Fi, keep Job Desk open and allow it through the firewall (port 47615, or the next free one up to 47624, TCP and UDP) |
| It still can't, on college or guest Wi-Fi | Those networks often keep devices apart. Connect the computer to the phone's hotspot |
| Android refuses to update the app | The new APK must come from the same releases page. An APK you built yourself has another key |

---

## Contributing

[Open an issue](https://github.com/akashsaladi/JobDesk/issues) with your system and its version, steps to reproduce the problem and the result you expected. Remove personal details from screenshots and logs.

For a pull request, run `npm run build` and test the affected screen with `npm run app`. Include the steps you tested. Keep profiles, resumes and application data out of the commit.

## Team

| Name | Role | GitHub |
|---|---|---|
| **Harsha Siva Akash Saladi** | Developer | [@akashsaladi](https://github.com/akashsaladi) |

---

## Acknowledgements

- [career-ops](https://github.com/career-ops-hq/career-ops) by Santiago Fernández de Valderrama (MIT): the engine Job Desk runs on
- [Tauri](https://tauri.app/), [React](https://react.dev/), [CodeMirror](https://codemirror.net/), [PDF.js](https://mozilla.github.io/pdf.js/) and [Mammoth](https://github.com/mwilliamson/mammoth.js) (for Word files), [snow](https://github.com/mcginty/snow) (the encrypted phone link)
- Geist fonts by Vercel

---

## License

MIT. See [LICENSE](LICENSE). The career-ops engine in `career-ops/` keeps its own MIT license ([career-ops/LICENSE](career-ops/LICENSE)).
