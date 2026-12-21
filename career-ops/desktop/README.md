# Job Desk: setup guide for newcomers

Job Desk is a Windows app for [career-ops](https://github.com/career-ops-hq/career-ops), the open-source AI job search tool. You open it from the desktop like any program, and it shows your CV, the jobs you're tracking and your applications. Behind it, career-ops runs on your own laptop, so your CV and applications stay on your machine.

Job Desk comes from this fork of career-ops. It is not an official career-ops product.

## What you need

| | Why | Cost |
|---|---|---|
| A Windows 10 or 11 laptop | Job Desk is a Windows app | n/a |
| Internet for the first setup | Downloads the tools (about 1 GB in all) | n/a |
| A Claude subscription (for Claude Code) | The AI that scores jobs against your CV and writes tailored CVs and cover letters. Without it you can still keep your CV and tracker in Job Desk. | Your own plan |

The setup installs everything else (Node.js, Git, career-ops and the app).

## Set up a new laptop (one command)

1. Open **PowerShell**: press the Windows key, type `PowerShell`, press Enter.
2. Paste this line and press Enter:

   ```powershell
   irm https://raw.githubusercontent.com/akashsaladi/career-ops/main/desktop/setup.ps1 | iex
   ```

3. Answer the questions:
   - **Install Node.js / Git with winget?** Say yes. Windows may ask you to accept their licenses and allow the install.
   - **Your first name:** this names your folder, for example `priya` becomes `career-ops\people\priya`.
   - **Install Claude Code?** Say yes if you have a Claude subscription.
4. The Job Desk installer opens at the end. If Windows SmartScreen says it "protected your PC", click **More info → Run anyway** (the app isn't code-signed).

It takes 5-15 minutes, mostly downloads. You can run the same line again at any time: it updates what's there and skips what's done.

Everything goes into `C:\Users\<you>\career-ops`.

## First steps after setup

The first time Job Desk opens, it shows **Getting started**: six steps from connecting the AI to sending your first application, using a real job link of yours. Each step ticks itself off when it's done. Open it again any time from **Getting started** in the sidebar, or press **F1** (**Help → Getting started**).

In short:

1. **Sign in to Claude Code once.** In PowerShell type `claude` and follow the sign-in.
2. **Add your CV.** Open Job Desk. On a new setup its first screen says *"Drop your CV"*: paste your resume text, or drop the PDF and it reads it in. (For a PDF, first pick **Claude Code** under **Config → AI CLI**; pasted text needs nothing.) To also set your target roles, location and salary, start Claude in the folder:
   ```powershell
   cd "$HOME\career-ops"; claude
   ```
   and say *"set up my profile"*. It asks a few questions and fills in your files.
3. **Use Job Desk** from the desktop icon:
   - **New application:** paste a job link or description to get a fit score, a report and a tailored CV.
   - **Pipeline:** every job you've evaluated or applied to, with its status.
   - **Explore / Portals:** find new openings at companies you follow.

Job Desk never submits applications for you. You review and send each one yourself.

## Several people on one laptop

Each person gets a folder under `career-ops\people\`. Pick whose data you see from the **Person** menu at the top of the sidebar. To add someone, run the setup line again, answer **n** to "Keep it?", and give the new name.

Keep these folders private. They hold CVs, phone numbers and applications, and they're never uploaded to GitHub (`people/` is in `.gitignore`).

## Updating

Run the setup line again, or in PowerShell:

```powershell
cd "$HOME\career-ops"; git pull
```

Job Desk notices the change and rebuilds on its next start, which takes 2-3 minutes that one time.

## If something goes wrong

| Problem | Fix |
|---|---|
| "Node.js was not found" | Run the setup line again, or install Node.js LTS from nodejs.org |
| Job Desk asks for the career-ops folder | Pick `C:\Users\<you>\career-ops` |
| Stuck on "Preparing the app…" for over 10 minutes | **Help → Open server log** in Job Desk, and send the log to whoever set you up |
| Evaluations fail | Check that `claude` works in PowerShell and that you're signed in |

The log is at `%APPDATA%\Job Desk\logs\server.log`.

## For developers

The app is an Electron window around `web/`. It finds the checkout (saved choice, `~/career-ops`, or the folder above `desktop/`), runs `npm ci` and `next build` in `web/` when needed, starts `web/server.mjs start` on a free loopback port with the system Node, and stops it when the window closes. Links to other sites open in the default browser.

```powershell
cd desktop; npm install
```

```powershell
npm start
```

That runs the app from source. `npm run dist` builds an installer for this machine (it remembers this checkout); `npm run release` builds one without any local path, for publishing. Both write to `desktop/dist/`.
