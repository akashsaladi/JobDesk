# What changed

Older versions are described on the [releases page](https://github.com/akashsaladi/JobDesk/releases).

## 0.3.9

Your resume comes first now, Find jobs keeps to your field, and updates install without an installer window.

### New

- **Your resume comes first.** The first setup starts by asking for it, as a PDF, Word or LaTeX file, and fills in your name and email from it. A profile without a resume is asked for one when Job Desk opens, and again before a fit check, because every score compares the job with it. A LaTeX file becomes your main resume too.
- **Only jobs in your field.** Find jobs leaves out jobs in another field, such as an electrical job when you look for AI work, and jobs that ask for years of experience when you look for an internship. It says how many it left out, and **Show them** brings them back.
- **Internships, with one click.** Choose **Internships**, **Full-time jobs** or both on Find jobs. With internships on, searches also find titles like "AI Intern". The inbox can show only internships or only jobs.
- **Notifications for new jobs.** Set **Look for new jobs and tell me** on Find jobs. When a new job in your field turns up, your computer shows a notification, also while Job Desk is minimised. Job Desk has to be open for this.
- **Make any resume the main one.** Every resume on the shelf has **Make it the main resume**. The one before stays on the shelf, and applications you sent keep the resume they went out with.
- **The LaTeX editor asks what to open** when you start it from More tools: one of your resumes, a new one, or a file you have.

### Better

- **Updates like you know them from other apps.** Job Desk downloads a new version in the background and then asks. Choose **Restart to update**: it closes for a moment and opens again by itself, with no installer window.
- **Notes don't stay in the way.** Every note leaves the screen by itself. Esc closes them all, and the X closes one. They stay in the bell, with their buttons, and so does the progress of work that is still going on.

### Fixed

- The page of a job moved sideways when its report had long lines.

### Good to know

- The update from 0.3.8 to this version is still done by the old version, so its installer window shows one last time.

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
