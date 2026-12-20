<div align="center">

# Job Desk

**A fast Windows desktop app for a careful job search, built on the career-ops engine**

[![Tauri](https://img.shields.io/badge/Tauri-2-24C8DB?logo=tauri&logoColor=white)](https://tauri.app/)
[![React](https://img.shields.io/badge/React-19-61DAFB?logo=react&logoColor=black)](https://react.dev/)
[![TypeScript](https://img.shields.io/badge/TypeScript-5.9-3178C6?logo=typescript&logoColor=white)](https://www.typescriptlang.org/)
[![Rust](https://img.shields.io/badge/Rust-stable-000000?logo=rust&logoColor=white)](https://www.rust-lang.org/)

[Overview](#overview) •
[How it works](#how-it-works) •
[Quick start](#quick-start) •
[Project structure](#project-structure) •
[Team](#team)

<img src="design/brand-kit/JobDesk-Brand-Kit/light/brand/horizontal.png" width="50%" alt="Job Desk logo">

</div>

---

## Table of contents

- [Overview](#overview)
- [Key results](#key-results)
- [How it works](#how-it-works)
- [Quick start](#quick-start)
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

[career-ops](https://github.com/santifer/career-ops) is a job search system that runs inside an AI coding CLI: it checks job postings, scores how well they fit, writes tailored resumes and cover letters, and keeps a tracker. It works well, but you drive it by typing commands in a terminal. Job Desk puts the same engine behind a normal desktop app, so finding, checking and applying to jobs is a few clicks.

What it has:

- **Jobs and tracker**: paste a job link, get a fit report and a score, and see every job by stage (to apply, waiting for reply, interviews).
- **Tailored resumes**: a resume per job from your own `cv.md`, as a PDF, with a LaTeX editor that compiles on your laptop and shows a live preview.
- **Cover letters**: "Write with AI" from the job's report and your answers to a few questions, checked against your resume before the PDF is made.
- **Several people**: a switcher for separate job searches (yours, a friend's) that never mix, one folder each.
- **Follow-ups, interview prep and insights**: the rest of the career-ops modes, as screens.

> **Bottom line:** Job Desk prepares applications. It never submits one: you review and press Submit yourself. Every fact in a resume or letter has to be in your own files, and career-ops' fact check refuses anything that isn't.

---

## Key results

| | |
|---|---|
| Installer size | about 36 MB, with the engine and Node.js inside |
| Needs on a new laptop | nothing else for jobs and PDFs; MiKTeX only for LaTeX resumes |
| Tested on | Windows 11 |

macOS and Linux builds should work through Tauri but have not been tested.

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

## Quick start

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

---

## Usage

| Command | What it does |
|---|---|
| `npm run app` | Starts the app in development, with hot reload |
| `npm run dev` | Starts only the web screens on http://localhost:1420 (no engine) |
| `npm run build` | Type-checks and builds the screens into `dist/` |
| `node scripts/bundle-engine.mjs --source <career-ops>` | Puts the engine and Node.js into `src-tauri/` for a release |
| `npm run release` | Builds the installer |

In the app, `Ctrl K` opens a search for any screen or job, and `Alt ←` goes back.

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
│   └── ui/                ← shared parts: forms, PDF viewer, cover letter dialog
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
| "No AI assistant is installed" | Install Claude Code from the Setup screen, then sign in once |
| LaTeX resume won't compile | Install MiKTeX, restart Job Desk, then use "Rebuild from my resume" in the editor |
| "Fact check failed" | A line isn't backed by your `cv.md`. Add the fact to `cv.md` if it's true, or let the app rebuild the resume |
| A change made outside the app doesn't show | Press **Reload** on My jobs |

---

## Team

| Name | Role | GitHub |
|---|---|---|
| **Harsha Siva Akash Saladi** | Developer | [@akashsaladi](https://github.com/akashsaladi) |

---

## Acknowledgements

- [career-ops](https://github.com/santifer/career-ops) by Santiago Fernández de Valderrama (MIT): the engine Job Desk runs on
- [Tauri](https://tauri.app/), [React](https://react.dev/), [CodeMirror](https://codemirror.net/) and [PDF.js](https://mozilla.github.io/pdf.js/)
- Geist fonts by Vercel

---

## License

No license file yet: all rights reserved for now. The career-ops engine inside the installer keeps its own MIT license.
