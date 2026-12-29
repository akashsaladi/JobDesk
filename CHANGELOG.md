# What changed

Older versions are described on the [releases page](https://github.com/akashsaladi/JobDesk/releases).

## 0.5.0

Find jobs is simpler and says what each posting asks for, and scores and reports say what they do and don't know.

### New

- **Student jobs.** A switch on Find jobs sorts the inbox by what each title and posting says: final year, third-year internships, internships or freshers. Jobs that don't say, or that nobody has read, are listed as "Not clear yet". Job Desk doesn't decide if you can apply.
- **What a job asks for.** Years of experience, degree, batch, college limits, pay, remote or on site and the closing date, each with the sentence it comes from. What the posting leaves out is listed too. **Read what jobs ask for** opens up to 25 postings on their job sites when you press it, without AI.
- **Compare jobs side by side.** Choose two to four in My jobs, or from the shortlist in Find jobs. You see the fit, the advice, your gaps, who can apply, pay, place and closing date in one table, with the postings' own words if you want them. It works without AI, and says "Not stated" or "Posting not read" where nothing is known.
- **News from Haveloc.** Job Desk notices when you have signed in and brings your eligible jobs in. It then looks every hour while it is open, and a notification tells you when a job is new or opens for applications. If you used Haveloc before, turn this on with one button on Find jobs.
- **One row for a role listed twice.** The other cities open under it.
- **Places to start** in Follow companies: 60 large employers in five groups. Nothing is followed until you choose it.

### Better

- Find jobs shows the scan, the search and the inbox first. The settings are folded away, and **Add a job** has the link, text, file and LinkedIn alert.
- The quick label is now "title match". It compares the title, place and pay, and never read the posting.
- Home no longer says to apply to a weak fit, and the score ring has the colour of the score.
- The job report starts with its advice, kept apart from your own status. Wide tables turn into cards in a small window. The unchanged report is one press away.
- Reports use words and colour instead of coloured marks. The original report keeps them.
- Dates read as "20 Dec 2026", and pages no longer shift sideways when a scroll bar appears.
- The employer list opens faster after the first time, and has Try again when it takes too long.

### Fixed

- The health check said everything was in place when it hadn't finished. It can also be closed while it runs.
- A check that stops on purpose was shown as done, and left the shortlist.
- Insights showed raw data with few applications, a bar for zero, and a 1% rate as 100%.
- Jobs that could not be added to the inbox were thrown away with "Added 0 jobs".
- Follow-ups no longer promises more replies. There was no source for it.
- **Fit checks go by the jobs you chose.** The engine's starter file named six AI jobs of its author as "your target roles", and everyone was partly scored against them. Job Desk now puts your own in, for old and new profiles. Anything you wrote there yourself stays as it is. Sample facts about languages, field and notice period are gone from new profiles too.
- **Follow-ups that are due show under Due now.** They were listed as "Sent", with "Nothing to follow up yet" above them.
- **Haveloc jobs show up again.** Haveloc changed its loading screen, and Job Desk read that screen as "no jobs". It now waits for the list, and says so when it can't read it. Jobs come in at once, newest first, and their full postings follow.
- **Applying in the Haveloc window works.** Links to a company's own form did nothing there, and "Are you sure?" questions were skipped. Such links now open in your browser. Looking for jobs happens in another, hidden window, so a form you are filling in stays put.
- **Check fit works on Haveloc jobs that just came in.** The AI was sent to Haveloc's page, where it isn't signed in, and saw nothing. Job Desk now reads the posting first in its own signed-in window. If it can't, it says why and starts no check. It waits until Haveloc has drawn the job, and no longer takes the right posting for another job's.
- A Haveloc deadline that moves is updated in the inbox.
- A job moved to My jobs without a check can be checked from its own page. Before, Job Desk said it was checked already.
- A posting for "2027 graduates" was listed under "Who it leaves out". The heading is now "Limits on who can apply".
- Pay keeps its period: "₹25,000 per month", not "₹25,000".
- Jobs in an older list without a link column get their link from the report.
- The health check speaks plainly. Commands and file names are folded away.

## 0.4.0

Interview prep is built around the job you pick, you choose the model your AI assistant uses, your resume comes first, and updates install without an installer window.

### New

- **Prepare for one job.** Pick a job in Interview prep and press **Prepare me for this job**. You see what the job asks for next to what your resume shows, what is missing, what to do tonight, likely questions and a practice test. It uses your AI plan once.
- **What to do next.** Interview prep shows what is ready for your next interview and the one thing to do now.
- **Questions for each day.** 160 questions with answers on machine learning, LLMs, Python, SQL, data structures, HR and more, plus one for each tool on your resume. What you find hard comes back sooner. Works without AI.
- **Practice that feels real.** Practise your resume and one project in depth, pick a friendly or tough interviewer, hear the questions, record yourself and listen back, get a hint, or try an answer again. You can get all the feedback at the end, which uses your AI plan once.
- **Practice tests and coding problems.** Timed aptitude, computer science, Python and machine learning tests, and a list of well known coding problems by pattern.
- **After an interview.** Note what they asked and how it went. Your progress and what to work on come from it.
- **Story ideas from your resume** for My stories, with the missing parts asked as questions.
- **Choose the model and the effort** for Claude Code, Codex and Antigravity in **Settings**.
- **Your resume comes first.** The first setup starts by asking for it, as a PDF, Word or LaTeX file, and fills in your name and email from it. A profile without a resume is asked for one when Job Desk opens, and again before a fit check, because every score compares the job with it. A LaTeX file becomes your main resume too.
- **Only jobs in your field.** Find jobs leaves out jobs in another field, such as an electrical job when you look for AI work, and jobs that ask for years of experience when you look for an internship. It says how many it left out, and **Show them** brings them back.
- **Internships, with one click.** Choose **Internships**, **Full-time jobs** or both on Find jobs. With internships on, searches also find titles like "AI Intern". The inbox can show only internships or only jobs.
- **Notifications for new jobs.** Set **Look for new jobs and tell me** on Find jobs. When a new job in your field turns up, your computer shows a notification, also while Job Desk is minimised. Job Desk has to be open for this.
- **Make any resume the main one.** Every resume on the shelf has **Make it the main resume**. The one before stays on the shelf, and applications you sent keep the resume they went out with.
- **The LaTeX editor asks what to open** when you start it from More tools: one of your resumes, a new one, or a file you have.

### Better

- **When an AI run fails, Job Desk says why:** a used up limit and when it resets, a sign-in that ended, a model your account doesn't have, or no internet. The note has a button that helps.
- **Prep guides are easier to study.** Parts you can open and close, the most important things first, and the likely questions with a button to practise them.
- Answers from Antigravity no longer have links to files on your computer in them, and its steps show while it works.
- **Updates like you know them from other apps.** Job Desk downloads a new version in the background and then asks. Choose **Restart to update**: it closes for a moment and opens again by itself, with no installer window.
- **Notes don't stay in the way.** Every note leaves the screen by itself. Esc closes them all, and the X closes one. They stay in the bell, with their buttons, and so does the progress of work that is still going on.

### Fixed

- A prep guide showed only the word "undefined".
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
