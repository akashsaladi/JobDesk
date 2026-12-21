<div align="center">

# Job Desk

**A fast Windows desktop app for a careful job search, built on the career-ops engine**

[![Download](https://img.shields.io/badge/Download-Windows%20installer-2EA44F?logo=github&logoColor=white)](https://github.com/akashsaladi/JobDesk/releases/latest)
[![Platform](https://img.shields.io/badge/Platform-Windows%2010%20%7C%2011-0078D6)](#download)
[![Tauri](https://img.shields.io/badge/Tauri-2-24C8DB?logo=tauri&logoColor=white)](https://tauri.app/)
[![React](https://img.shields.io/badge/React-19-61DAFB?logo=react&logoColor=black)](https://react.dev/)
[![TypeScript](https://img.shields.io/badge/TypeScript-5.9-3178C6?logo=typescript&logoColor=white)](https://www.typescriptlang.org/)
[![Rust](https://img.shields.io/badge/Rust-stable-000000?logo=rust&logoColor=white)](https://www.rust-lang.org/)

[Download](#download) •
[Overview](#overview) •
[How it works](#how-it-works) •
[Build from source](#quick-start-build-from-source) •
[Project structure](#project-structure) •
[Team](#team)

<img src="design/brand-kit/JobDesk-Brand-Kit/light/brand/horizontal.png" width="50%" alt="Job Desk logo">

</div>

---

## Download

<div align="center">

### [Download Job Desk for Windows](https://github.com/akashsaladi/JobDesk/releases/latest)

</div>

On the download page, under **Assets**, click **`Job Desk_0.1.0_x64-setup.exe`** (about 35 MB).

Job Desk is only available for **Windows 10 and 11 (64-bit)** at the moment. There is no macOS or Linux version yet; those haven't been built or tested.

### Install it

1. Download `Job Desk_0.1.0_x64-setup.exe` from the link above.
2. Double-click the file you downloaded.
3. If a blue box says **"Windows protected your PC"**, click **More info**, then **Run anyway**. Windows shows this warning for installers that aren't code-signed, and this one isn't signed yet.
4. Follow the installer. It installs for your Windows user only, so you don't need an administrator password. If your PC is missing Microsoft Edge WebView2 (Windows 11 already has it), the installer downloads it, so stay online while it runs.
5. Open **Job Desk** from the Start menu.

### First launch

A Setup screen walks you through four short steps. You can change any of them later in **Settings**.

1. **Your folder:** where Job Desk keeps your data. It suggests `Documents\JobDesk`, or finds the folder you used before. You can pick another one, for example a folder that syncs to OneDrive.
2. **About you:** your name, email, country, the jobs you want and, if you like, your resume pasted from Word, a PDF or LinkedIn. You can add the resume later.
3. **Connect the AI:** Job Desk uses Claude Code to read job postings and write resumes. Click **Install** (takes about a minute), then **Sign in** and log in with your Claude account in the window that opens. You can skip this with **Later**, but the AI steps won't work until you do it.
4. **LaTeX (optional):** click **Install** to get MiKTeX (free, about 5 minutes) if you want Overleaf-style LaTeX resumes. Everything else works without it.

### What you need

- Windows 10 or 11, 64-bit
- An internet connection for the AI steps (and for the first install of Claude Code and MiKTeX)
- A Claude account that can use Claude Code, for the AI features. Claude Code needs a paid Claude plan (such as Pro or Max) or an Anthropic Console account; the free plan doesn't include it
- Optional: MiKTeX, for LaTeX resumes (Setup installs it for you)

You don't have to install anything else yourself: the career-ops engine and Node.js come inside the installer.

---

## Table of contents

- [Download](#download)
- [Overview](#overview)
- [Key results](#key-results)
- [How it works](#how-it-works)
- [Quick start (build from source)](#quick-start-build-from-source)
- [Usage](#usage)
- [Project structure](#project-structure)
- [Output files](#output-files)
- [Documentation](#documentation)
- [Troubleshooting](#troubleshooting)
- [Team](#team)
- [Acknowledgements](#acknowledgements)
- [License](#license)

---

## Overview

[career-ops](https://github.com/santifer/career-ops) is a job search system that runs inside an AI coding CLI: it checks job postings, scores how well they fit, writes tailored resumes and cover letters, and keeps a tracker. It works well, but you drive it by typing commands in a terminal. Job Desk puts the same engine behind a normal desktop app, so finding, checking and applying to jobs takes a few clicks.

What it has:

- **Jobs and tracker**: paste a job link, get a fit report and a score, and see every job by stage (to apply, waiting for reply, interviews).
- **Tailored resumes**: a resume per job from your own `cv.md`, as a PDF.
- **Resume shelf**: all your resumes in one place. Open one as a PDF or as LaTeX code, or delete the ones you don't need. Deleted resumes go to the Windows Recycle Bin, so you can get them back.
- **LaTeX editor**: compiles on your laptop with a live preview. Errors are underlined on the line they come from. Double-click the PDF to jump to that line in the source, and press `Ctrl J` to jump from the source to the PDF. It recompiles on its own 1.5 seconds after you stop typing, and keeps a version history you can look through and **Restore** from.
- **Built-in PDF reader**: resumes and cover letters open inside Job Desk instead of the browser. You can zoom with the buttons, `Ctrl` + mouse wheel or a two-finger pinch on the trackpad, select and copy text, and print.
- **Built-in file viewer**: Word documents (`.docx`), Markdown and text files, photos, spreadsheets saved as CSV, web pages, video and audio also open inside the app.
- **My files**: one screen that lists everything in your Job Desk folder, so you can find and open any file without digging through File Explorer.
- **Cover letters**: "Write with AI" from the job's report and your answers to a few questions, checked against your resume before the PDF is made.
- **Several people**: a switcher for separate job searches (yours, a friend's) that never mix, one folder each.
- **Follow-ups, interview prep and insights**: the rest of the career-ops modes, as screens.

> **Bottom line:** Job Desk prepares applications. It never submits one: you review and press Submit yourself. Every fact in a resume or letter has to be in your own files, and career-ops' fact check refuses anything that isn't.

---

## Key results

| | |
|---|---|
| Installer size | about 35 MB, with the engine and Node.js inside |
| Needs on a new laptop | nothing else for jobs and PDFs; MiKTeX only for LaTeX resumes |
| Tested on | Windows 11 |
| Available for | Windows 10 and 11 (64-bit) only; no macOS or Linux build yet |

---

## How it works

```mermaid
flowchart LR
    A["Job Desk window<br/>(React)"] -->|invoke| B["Tauri shell<br/>(Rust)"]
    B -->|one process per person| C["Engine bridge<br/>(Node.js)"]
    C --> D["career-ops engine"]
    D --> E["AI CLI<br/>(Claude Code)"]
    D --> F["people/&lt;name&gt;/<br/>cv.md, tracker, reports, PDFs"]
```

1. **Window:** the React screens ask for data or start a task.
2. **Tauri shell:** starts a small Node.js process for the person you're working as, so one person's run can never write into another person's folder.
3. **Engine bridge:** loads career-ops' own code and answers over stdin/stdout, one JSON line per message.
4. **career-ops:** does the real work: fit reports, tailored resumes, cover letters, the tracker. AI steps go through the AI CLI signed in on your laptop.
5. **Your data:** stays in your data folder, under `people/<name>/`. Nothing is uploaded except what the AI step needs.

---

## Quick start (build from source)

This part is for developers. If you only want to use Job Desk, [download the installer](#download) instead.

### Prerequisites

- Node.js 20 or newer
- Rust (stable) and the [Tauri 2 prerequisites](https://tauri.app/start/prerequisites/) for your system
- A [career-ops](https://github.com/santifer/career-ops) checkout, with `npm install` run in it
- Claude Code installed and signed in (the app's Setup screen can install it)
- Optional: [MiKTeX](https://miktex.org/) for LaTeX resumes

### 1. Clone the repository

```bash
git clone https://github.com/akashsaladi/JobDesk.git
cd JobDesk
```

### 2. Install dependencies

```bash
npm install
```

### 3. Run in development

```bash
npm run app
```

On first launch, Setup asks for your data folder. Pick your career-ops checkout (or a folder with a `people/` folder in it). A data folder that is a career-ops checkout runs its own engine code, so your local changes to career-ops show up straight away.

### 4. Build the installer

Windows (PowerShell):

```powershell
node scripts/bundle-engine.mjs --source "C:\path\to\career-ops"
npm run release
```

macOS / Linux:

```bash
node scripts/bundle-engine.mjs --source ~/path/to/career-ops
npm run release
```

`bundle-engine.mjs` copies the engine's committed files (never `people/` or any personal data) and Node.js into `src-tauri/`. The build takes 10 to 20 minutes the first time. The Windows installer lands in `src-tauri/target/release/bundle/nsis/`.

The only bundle target set up in `src-tauri/tauri.conf.json` is the Windows NSIS installer, and Setup's install buttons use PowerShell and winget, so macOS and Linux builds are untested and would need work before they're usable.

---

## Usage

| Command | What it does |
|---|---|
| `npm run app` | Starts the app in development, with hot reload |
| `npm run dev` | Starts only the web screens on http://localhost:1420 (no engine) |
| `npm run build` | Type-checks and builds the screens into `dist/` |
| `node scripts/bundle-engine.mjs --source <career-ops>` | Puts the engine and Node.js into `src-tauri/` for a release |
| `npm run release` | Builds the installer |

Shortcuts in the app:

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
│   ├── pages/             ← Home, Find jobs, My jobs, Job, Resume shelf, Editor, ...
│   └── ui/                ← shared parts: forms, PDF reader, cover letter dialog
├── engine/                ← Node.js side, shipped inside the installer
│   ├── bridge.mjs         ← one per person; runs career-ops routes and libraries
│   ├── loader.mjs         ← lets career-ops' web code load outside its web server
│   ├── latex.mjs          ← builds and compiles LaTeX resumes
│   ├── cover.mjs          ← "Write with AI" cover letters
│   └── ...
├── src-tauri/             ← Rust shell: windows, engine processes, installer config
├── scripts/
│   └── bundle-engine.mjs  ← copies the engine and Node.js for a release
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
| [career-ops README](https://github.com/santifer/career-ops#readme) | How the engine scores jobs and writes resumes |
| [`design/brand-kit/JobDesk-Brand-Kit/README.md`](design/brand-kit/JobDesk-Brand-Kit/README.md) | Logos, colours and fonts |

---

## Troubleshooting

| Problem | Fix |
|---|---|
| "Windows protected your PC" when installing | Click **More info**, then **Run anyway**. The installer isn't code-signed yet |
| "No AI assistant is installed" | Install Claude Code from the Setup screen, then sign in once |
| LaTeX resume won't compile | Install MiKTeX, restart Job Desk, then use "Rebuild from my resume" in the editor |
| "Fact check failed" | A line isn't backed by your `cv.md`. Add the fact to `cv.md` if it's true, or let the app rebuild the resume |
| Deleted a resume by mistake | Open the Windows Recycle Bin and restore it |
| A change made outside the app doesn't show | Press **Reload** on My jobs |

---

## Team

| Name | Role | GitHub |
|---|---|---|
| **Harsha Siva Akash Saladi** | Developer | [@akashsaladi](https://github.com/akashsaladi) |

---

## Acknowledgements

- [career-ops](https://github.com/santifer/career-ops) by Santiago Fernández de Valderrama (MIT): the engine Job Desk runs on
- [Tauri](https://tauri.app/), [React](https://react.dev/), [CodeMirror](https://codemirror.net/), [PDF.js](https://mozilla.github.io/pdf.js/) and [Mammoth](https://github.com/mwilliamson/mammoth.js) (for Word files)
- Geist fonts by Vercel

---

## License

No license file yet: all rights reserved for now. The career-ops engine inside the installer keeps its own MIT license.
