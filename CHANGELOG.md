# What changed

Older versions are described on the [releases page](https://github.com/akashsaladi/JobDesk/releases).

## 0.3.8

This one fixes saving your resume in My profile. Please update.

### Fixed

- **Your resume can be saved again.** My profile answered "cv.md changed somewhere else" and saved nothing, for new and old profiles alike. Adding a project and importing a file had the same problem.

### New

- **Pick the jobs you want from a list.** The first setup has a page with about 50 kinds of job, and you can write your own. Searches look for these, with the other names each job goes by: "Software Engineer" also finds "SDE" and "Software Developer". Change them any time in **My profile > Job preferences**.
- **Give a file in the first setup.** Choose your resume as a PDF, Word or LaTeX file, or paste the text. When your AI assistant is ready, it can put it in order, and you check the result first.
- **Your own LaTeX file as the main resume.** On the resume shelf, choose **Use my LaTeX file**. It stays exactly as it looks.
- **Your own label on a resume.** Click the label on a card, such as "My own", and write what you like.
- **Report a bug** in Help opens a short form on GitHub, with your version filled in.
- **Settings shows which account Antigravity uses.** Antigravity has no way to ask for it, so this is the one from the last time it ran.
- The Windows installer has the Job Desk logo and the maker's name.

## 0.3.7

Job Desk now tells you when there is a new version, and installs it for you.

### New

- **Updates in the app:** when a new version is out, a note tells you and shows what changed. **Update now** downloads it, checks that it is genuine, installs it and opens Job Desk again. If you go on working during the download, it asks before it closes anything.
- **Your work comes first:** an update waits until the AI has finished, and saves what you typed in the LaTeX editor. Finish any other form you are filling in before you update.
- **On Android** the note has a download button. You open the file and choose Update yourself, as before.
- **Settings > About** has a switch to turn these checks off. The check asks GitHub for the newest version and sends nothing about you or your jobs.

### Good to know

- Job Desk 0.3.6 and older can't do this yet, so install 0.3.7 by hand once. Later versions come through the app.
- On Linux, the `.deb` and `.rpm` packages ask for your computer's password when they update.
