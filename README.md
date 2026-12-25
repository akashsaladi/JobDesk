<div align="center">

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="design/brand-kit/JobDesk-Brand-Kit/dark/brand/horizontal.png">
  <img src="design/brand-kit/JobDesk-Brand-Kit/light/brand/horizontal.png" width="300" alt="Job Desk">
</picture>

# Job Desk

**Find jobs, see how well they fit, make a resume for each one and keep track of where you applied.**<br>
A free, open source app for Windows, macOS, Linux and Android.

[![Release](https://img.shields.io/github/v/release/akashsaladi/JobDesk?label=Release&color=2EA44F)](https://github.com/akashsaladi/JobDesk/releases/latest)
[![Platform](https://img.shields.io/badge/Platform-Windows%20%7C%20macOS%20%7C%20Linux%20%7C%20Android-0078D6)](#download)
[![Build](https://github.com/akashsaladi/JobDesk/actions/workflows/build.yml/badge.svg?branch=main)](https://github.com/akashsaladi/JobDesk/actions/workflows/build.yml)
[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](LICENSE)

[Website](https://saladi.dev/jobdesk) · [Download](#download) · [Features](#features) · [Phone app](#add-your-phone) · [Privacy](#privacy) · [Help](#troubleshooting) · [Contribute](CONTRIBUTING.md)

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/images/hero-dark.webp">
  <img src="docs/images/hero-light.webp" width="900" alt="Job Desk's Home screen: the next job to apply to, a box to check a new job, and jobs that close soon">
</picture>

</div>

Job Desk keeps a whole job search in one place. It reads company career pages for new openings, scores each job against your resume, writes a version of the resume for the ones you like and remembers which company got which version. You read everything first and press Submit yourself.

Your files stay in a folder on your computer. Scoring and writing use an AI assistant you sign in to with your own account.

<sub>Every picture here shows a made-up person and made-up companies.</sub>

## Features

### Find jobs and check the fit

Follow companies, search across job sites, paste a link or a LinkedIn alert, or sync Haveloc if your college uses it. Say whether you want internships, full-time jobs or both. Jobs outside your field are left out, and your computer can notify you when a new one turns up. **Check fit** gives a job a score out of 5 and a report on what matches, what is missing and what the pay looks like.

| Find jobs | Fit report |
|---|---|
| ![New openings in the inbox, with a match label and a Check fit button on each](docs/images/find-jobs.webp) | ![A job scored 4.7 out of 5, with each requirement marked strong, partial or missing](docs/images/job-report.webp) |

### Pick how each resume looks

Job Desk asks which template to use each time, with your default already chosen. There are ten built in, two in LaTeX and eight web page designs. You can switch a resume to another template later without the AI writing it again.

<img src="docs/images/template-dialog.webp" width="800" alt="Choosing a template for a new resume. Simple is marked as the default, and each template shows a picture and its type">

### See where every resume went

Each resume is on the shelf once, with the companies you sent it to and how many times you used it. Old ones can go in the Archive.

<img src="docs/images/resume-shelf.webp" width="800" alt="The resume shelf. One resume was used 4 times, another was sent to two companies, and one is in the Archive">

### Write your own resume too

Press **New resume** on the shelf to start from a template, a blank page, a copy of one you have, or LaTeX code from Overleaf or anywhere else. Name it, rename it or duplicate it, give it your own label, and use it for any job. **Make it the main resume** puts any of them in the main one's place. To use a LaTeX file you have as your main resume, choose **Use my LaTeX file** on its card.

### A LaTeX editor, with the PDF beside it

The PDF updates when you pause, and the new one arrives through a drop of liquid glass so you can see it has changed. Double-click a word in the PDF to put the cursor on that word in the code. There are buttons for bold, links, lists, symbols, pictures and ready entries such as a project or a job, a spelling check, suggestions as you type a command, an outline of the sections, a word count, and older versions to go back to.

<img src="docs/images/latex-editor.webp" width="800" alt="LaTeX code on the left and the finished resume on the right">

### Apply and keep track

- **Apply with Job Desk** opens the real application form and types in the answers you checked. It never submits for you.
- Write cover letters, emails to recruiters and answers to form questions, then edit them before you use them.
- Follow each application from Applied to Offer, with follow-up dates and closing dates.
- Prepare for the interview of one job: its likely questions, practice interviews, timed tests and a few questions each day.

## Download

The easiest way is **[saladi.dev/jobdesk](https://saladi.dev/jobdesk)**, which picks the right file for your device.

You can also get it from the [latest release](https://github.com/akashsaladi/JobDesk/releases/latest), under **Assets**.

| Your device | File ends in |
|---|---|
| **Windows** 10 or 11 (most PCs) | `_windows_x64-setup.exe` |
| **Windows** 11 on ARM | `_windows_arm64-setup.exe` |
| **Mac** with an Apple chip (M1 or newer) | `_macos_apple-silicon.dmg` |
| **Mac** with an Intel chip | `_macos_intel.dmg` |
| **Ubuntu, Debian, Mint** | `_linux_x64.deb` or `_linux_arm64.deb` |
| **Fedora, openSUSE** | `_linux_x64.rpm` or `_linux_arm64.rpm` |
| **Other Linux** | `_linux_x64.AppImage` or `_linux_arm64.AppImage` |
| **Android** 7 or newer | `_android.apk` |

Windows and macOS warn you the first time, because the installers aren't signed with a paid certificate:

- **Windows:** choose **More info**, then **Run anyway**.
- **macOS:** drag Job Desk to Applications and open it. When it is blocked, go to **System Settings > Privacy & Security** and choose **Open Anyway**.

<details>
<summary>Linux commands and checksums</summary>

```bash
sudo apt install ./<file>.deb        # Ubuntu, Debian, Mint
sudo dnf install ./<file>.rpm        # Fedora
sudo zypper install ./<file>.rpm     # openSUSE
chmod +x <file>.AppImage && ./<file>.AppImage
```

`SHA256SUMS.txt` on the release page has the checksum of every file.
</details>

### Get started

1. Open Job Desk and choose where to keep your files. It suggests `Documents/JobDesk`.
2. Choose your resume (PDF, Word or LaTeX), check your details and pick the jobs you want.
3. [Choose an AI assistant](#choose-an-ai-assistant), then press **Install**, **Sign in** and **Test it**.
4. For the **Simple** and **Classic** templates, choose **Install** next to MiKTeX (BasicTeX on a Mac, TeX Live on Linux). It is free, about 150 MB on Windows, 210 MB on a Mac and up to 900 MB on Linux. The web page templates need Chrome, Edge, Brave or Chromium instead.

The **?** at the top of the app opens **Help**, which has the same steps with buttons and shows which ones are done.

<details>
<summary>An install button doesn't work</summary>

Open PowerShell on Windows, or Terminal on a Mac or Linux, and run the command yourself. Job Desk notices when it is done.

| What | Windows | macOS | Linux |
|---|---|---|---|
| Antigravity | `irm https://antigravity.google/cli/install.ps1 \| iex` | `curl -fsSL https://antigravity.google/cli/install.sh \| bash` | `curl -fsSL https://antigravity.google/cli/install.sh \| bash` |
| Codex | `irm https://chatgpt.com/codex/install.ps1 \| iex` | `curl -fsSL https://chatgpt.com/codex/install.sh \| sh` | `curl -fsSL https://chatgpt.com/codex/install.sh \| sh` |
| Claude Code | `irm https://claude.ai/install.ps1 \| iex` | `curl -fsSL https://claude.ai/install.sh \| bash` | `curl -fsSL https://claude.ai/install.sh \| bash` |
| LaTeX | `winget install --id MiKTeX.MiKTeX -e --source winget` | `brew install --cask basictex` | `sudo apt install texlive-latex-extra texlive-fonts-extra` |

Then run `claude`, `agy` or `codex` once to sign in.
</details>

### Update

Job Desk downloads a new version in the background, checks that it is genuine, and tells you when it is ready. Choose **Restart to update**: it closes for a moment and opens again by itself. On Android the note has a download button, and you install the APK yourself. You can look any time with **Settings > About > Check for updates**.

Versions before 0.3.7 can't do this yet. Close Job Desk and install the newer version over it once. Your files stay where they are.

### Choose an AI assistant

Job Desk uses one of these on your computer to score jobs and write resumes. It runs on your own account with its maker.

| Assistant | What you need | How to install it |
|---|---|---|
| Claude Code | A paid Claude plan | A button in Setup and Help |
| Antigravity | Works with a free Google account, with a daily limit | A button in Setup and Help |
| Codex | A ChatGPT account | A button in Setup and Help |
| Kimi, OpenCode, GitHub Copilot CLI, Qwen, Grok, Pi, Hermes, Oh My Pi | Their own accounts or keys | Install it yourself, then choose it in **Settings** |

Job Desk is tested most with Claude Code. Without an assistant you can still find jobs and keep track of them.

### Add your phone

1. Install the APK on the phone.
2. On the computer, open **Settings**, turn on **Use Job Desk on your phone** and choose **Add a phone**.
3. On the phone, choose **Scan the code** while both are on the same Wi-Fi.

The phone keeps a copy of your jobs, reports and resumes, so you can read them anywhere. If you change a job's status while you are out, the change is sent the next time both are on the same Wi-Fi. Every build tests pairing on an Android emulator. It hasn't been tested on a real phone yet, so please [say how it goes](https://github.com/akashsaladi/JobDesk/issues).

<p align="center">
  <img src="docs/images/phone-jobs.webp" width="260" alt="The list of jobs on a phone">
  &nbsp;&nbsp;
  <img src="docs/images/phone-job.webp" width="260" alt="A job and its fit report on a phone">
</p>

## Privacy

Job Desk has no account, no server of its own and no usage tracking. This is what leaves your computer, and when:

| When you | What is sent | Where |
|---|---|---|
| Check a job, or have something written | Your resume, your profile and the job posting | Your AI assistant's provider |
| Scan for jobs (automatic scans are off until you turn them on) | Ordinary page requests | Company career pages and job sites, and GitHub for lists of companies |
| Tick **Include the hiring map** | Job titles, country, job type and dates. Never your resume | career-ops.org |
| Use **Apply with Job Desk** | The answers and resume you approved | The employer's form |
| Pair a phone | Your jobs, reports and resumes, encrypted | Your own Wi-Fi only |
| Open Job Desk | A request for the newest version number, and another once a day while it stays open. You can turn this off in **Settings > About** | GitHub |

## How it works

```mermaid
flowchart LR
    A["Job Desk window<br/>(React)"] -->|invoke| B["Tauri shell<br/>(Rust)"]
    B -->|one process per person| C["Engine bridge<br/>(Node.js)"]
    C --> D["career-ops engine"]
    D --> E["Your AI assistant"]
    D --> F["people/&lt;name&gt;/<br/>resume, tracker, reports, PDFs"]
    P["Android app"] <-->|encrypted, same Wi-Fi| B
```

Job Desk is built on the [career-ops](https://github.com/career-ops-hq/career-ops) engine, which comes inside the installer. The AI writes the words of a resume, and Job Desk checks them against your profile and lays them out in the template you picked.

<a id="how-to-use"></a>

## Using it day to day

1. In **Find jobs**, star the openings you like and choose **Check all shortlisted**. Each check takes 2 to 4 minutes.
2. Open a job in **My jobs** and read the report. Below 4 out of 5, Job Desk tells you it is a weak fit.
3. Choose **Make tailored resume** and pick a template, or choose **Use one I have**.
4. Read the PDF, apply, and mark the job as applied. The shelf then shows the company under that resume.

The default template is in **Settings**, under **Resumes**.

<details>
<summary>Keyboard shortcuts</summary>

On a Mac, use `⌘` in place of `Ctrl`.

| Keys | Where | What it does |
|---|---|---|
| `Ctrl K` | anywhere | Search for any screen or job |
| `Alt ←` | anywhere | Go back |
| `Ctrl S` | LaTeX editor | Make the PDF again |
| `Ctrl J` | LaTeX editor | Show the cursor's line in the PDF |
| Double-click the PDF | LaTeX editor | Jump to that line in the code |
| `Ctrl` + wheel, or pinch | PDF reader | Zoom in and out |
| `Ctrl P` | PDF reader | Print |
| `Esc` | PDF reader | Close it |
</details>

## Troubleshooting

| Problem | Fix |
|---|---|
| No AI assistant is found | Open **Help** (the **?** at the top) and do step 1 |
| A resume won't compile | Install LaTeX from **Settings**, then choose **Rebuild** in the editor. Or pick a web page template, which doesn't need LaTeX |
| The fact check stops a resume | A line isn't backed by your profile. Add the fact there if it is true, or rebuild the resume |
| You deleted a resume by mistake | Restore it from the Recycle Bin or Trash |
| The phone can't reach the computer | Put both on the same Wi-Fi and keep Job Desk open. College and guest Wi-Fi often keep devices apart, so try the phone's hotspot |

<details>
<summary>More fixes</summary>

| Problem | Fix |
|---|---|
| A change made outside the app doesn't show | Press **Reload** on My jobs |
| The firewall blocks the phone | Allow port 47615, or the next free one up to 47624, TCP and UDP |
| Android refuses to update the app | The new APK must come from the same releases page. One you built yourself has another key |
| **Apply with Job Desk** can't open a form | It needs Chrome or Edge, and can't do Workday or pages behind a sign-in. Use **Apply on their site** |
</details>

Still stuck? [Report a problem](https://github.com/akashsaladi/JobDesk/issues/new?template=bug.yml). You need a free GitHub account, and everyone can read what you post.

## Build from source

You need Node.js 22.19 or newer, stable Rust and the [Tauri prerequisites](https://tauri.app/start/prerequisites/) for your system. The commands are the same on Windows, macOS and Linux.

```bash
git clone https://github.com/akashsaladi/JobDesk.git
cd JobDesk
npm ci
npm run engine:deps
npm run app
```

[CONTRIBUTING.md](CONTRIBUTING.md) has the tests, the project structure and how to package an installer or the Android app. [docs/ENGINE.md](docs/ENGINE.md) explains how the career-ops engine is kept up to date.

## Contributing

Bug reports and pull requests are welcome. Start with [CONTRIBUTING.md](CONTRIBUTING.md), and take personal details out of logs and screenshots before you post them.

## Team

Made by [Harsha Siva Akash Saladi](https://github.com/akashsaladi).

## Acknowledgements

- [career-ops](https://github.com/career-ops-hq/career-ops) by Santiago Fernández de Valderrama, the engine Job Desk runs on
- [Tauri](https://tauri.app/), [React](https://react.dev/), [CodeMirror](https://codemirror.net/), [PDF.js](https://mozilla.github.io/pdf.js/), [Mammoth](https://github.com/mwilliamson/mammoth.js) for Word files and [snow](https://github.com/mcginty/snow) for the encrypted phone link
- Geist Serif by Vercel

## License

[MIT](LICENSE). The career-ops engine in `career-ops/` keeps its [own MIT license](career-ops/LICENSE).
