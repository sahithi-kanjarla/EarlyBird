# Apply Helper

It makes a resume for each job, fills the application form, and keeps a copy of what you sent.
**You** read the form and press Submit, unless you choose "Submit for me". It works on Greenhouse, Lever, Ashby, Keka
and Zoho Recruit forms.

## Update from the first version (do this once)

The helper now has a fixed id, so JobScoop can be sure it talks to the right extension. Chrome sees
it as a new extension, so your details do not move by themselves:

1. In the **old** helper open **Settings** and press **Download a copy**.
2. Get the new code. In the `extension` folder run `npm ci`, then `npm run build`.
3. On `chrome://extensions` press **Remove** on the old helper. Press **Load unpacked** and choose
   the `extension/dist` folder.
4. Open the new helper's **Settings**. Under **Your data** choose the file you downloaded, then
   choose your resume PDF again and fill the new boxes (state, PIN code, skills, where you find jobs).

Later updates are easy: `npm run build`, then the reload arrow on `chrome://extensions`.

## Install it the first time (about 5 minutes)

1. Get the code and install [Node 22](https://nodejs.org). In the `extension` folder run `npm ci`,
   then `npm run build`. This makes the folder `extension/dist`.
2. In Chrome, open `chrome://extensions` and turn on **Developer mode** (top right).
3. Click **Load unpacked** and choose the `extension/dist` folder.
4. Click the puzzle icon in the toolbar and pin **JobScoop Apply Helper**.
5. Click its icon, then **Settings**. Import your `profile.yaml`, choose your resume PDF, and fill
   the empty boxes. Each box saves by itself.
6. In JobScoop, on the **Profile** page, press **Import files** and choose `projects.yaml` (and your
   `resume-template.tex` if you have one). No AI key is needed.

## Way 1: start from a job in JobScoop

1. Open a job and press **Tailor resume**. JobScoop reads the full job description and makes a
   one-page PDF from your own projects.
2. Read **What changed**: your lines on the left, this resume on the right. Above it is what the job
   asks for that you do not have. Nothing is ever added for you.
3. Want a cover letter too? Open that tab, replace the [brackets], and tick the box.
4. Press **Use this resume**. The application form opens.
5. Click the JobScoop icon, then **Fill this form**. It attaches the resume made for this job. Your name, email, phone,
   links, college and course dates come from your JobScoop profile, into any box that is still empty in the helper's settings.
6. Green is filled, yellow is "please check", red needs you. Click a question to jump to it.
7. **Written questions** ("Why do you want to work here?"): with AI turned on, the answers are written straight on the
   form, marked yellow. Keep the JobScoop tab open meanwhile. Read each one and change what is not you. They use only
   your own projects; when your profile does not say enough, the box stays empty and JobScoop tells you.
   Without AI, **Write the answers in JobScoop** opens the questions there. Those you tick as true are used for this job.
8. Read the whole form and press Submit yourself. Then press **Yes, mark as applied**.

In the **Tracker**, **What you sent** shows the resume, letter, answers and job description, also after
the job closes. A closed job says **Job closed**. **Export** saves all of it in one file. That file
holds your resumes and answers, so keep it private.

**Only want the resume?** Press **Just download** instead of **Use this resume**. No form opens and nothing is
marked as applied. The resume and letter stay in the **Tracker**, under **Resumes you made**.

**My resume rules** (in the same window) are switches for every resume: use a project or job always, never, or when it
fits; put the sections in your order; turn a section off. They only choose from your own lines. The resume is always
exactly one page. If what you marked "Always" cannot fit, it says so instead of making two pages.

**Old files.** To save space, the resume PDF is removed 30 days after a rejection, or after 6 months without a reply.
The Tracker tells you at least a week before, and **Keep for good** stops it. All the text stays: the job, link,
description, answers, letter and the words of the resume.

## Way 2: you already have a form open

Click the JobScoop icon, then **Fill this form**. It uses the resume made for that job if there is one,
otherwise your common resume. The panel says which one before you fill.

Want it to start by itself? Turn on **Start by itself** in Settings. It then fills when a form opens
while the panel is open. It is off at first, because some sites save what is typed before you submit.

## Way 3: a group of jobs

**The quick way:** on the **Jobs** page tick up to 10 jobs, press **Fill applications**, then **Start filling** in the small
window. Jobs without a box are on systems the helper cannot fill; **Show only jobs with a box** hides them.

Or from your saved jobs:

1. In JobScoop open **Tracker**, then **Apply to a group**. Tick saved jobs. Or add **favourite companies**:
   their good matches come ticked, for you to check. Up to 10 at a time.
2. Press **Fill applications**. Every job gets its own resume, in your own words. A job that is closed or cannot be read
   is left out, with the reason. Want to see the resumes first? Press **Look at the resumes first**.
3. A small window opens and asks who presses Submit. Choose, then press **Start filling**:

**I'll review and submit** (the first choice, every time). The helper fills every form and leaves it open. It never
presses Submit. Look at each form, submit it yourself, then press **I submitted it** in the window. Only then does it
go to your Tracker. Written questions are answered on the forms by your AI, marked yellow, while the JobScoop tab is open. If a site wants a login, or its own apply button first, do that; the helper then fills the form.

**Submit for me.** The helper presses Submit on the forms it is sure about. Companies may flag applications sent by a
tool, and may turn them down for it. The first time, read what it does and turn it on. Before each submit you get
10 seconds, with **Cancel** in the window and on the form. **Stop** ends the run. At the end you see what was
**Sent** and what **Needs you**, with the reason.

It sends a form only when all of this is true:

- Every required question is answered from your details, or by an answer you saved or approved, and it still reads right on the page.
- Nothing is marked "please check". If an answer is right every time, press **Always right** next to it once, in the side panel.
- No captcha, login, code, agreement or required personal question.
- You have not applied to this job or role before, and are not at interview stage with the company.
- It is under your limits: 10 a day, 2 per company in 30 days, and a match of 60 or more. You can make these stricter in the window.

If it cannot see whether a form was sent, it says so and never tries again. Check your email.

**Expect most forms to need you at first.** On the question lists of 48 real Greenhouse forms, with a made-up
student and no saved answers, 7 could finish alone, 2 more after **Always right**, and 39 needed the user. (Lever
and Ashby could not be read here.) Many ask about work permission, notice period or something of their
own. The more answers you save and approve, the more can finish alone.

**Keka and Zoho Recruit** always ask for letters from a picture, so you always press Submit there. The first time,
Chrome asks if the helper may open that one company's address. On a page you opened yourself, click the JobScoop
icon first, as on any company's own site.

## If the site wants an account

Press **Fill this form** on the login page. It fills only your name, email and phone. You type the
password (or let Chrome do it), copy the email code, accept the terms and press the button. When the
form shows, the helper goes on by itself. It never reads, asks for or keeps passwords or codes.

## Good to know

- Your details, resume and answers stay in this browser. The helper sends nothing anywhere.
- The job site does its own sending, as when you type by hand: Ashby saves answers while the form is
  being filled, Lever and Greenhouse upload the resume when it is attached, and city boxes look up
  the city. So press Fill only on jobs you mean to apply to.
- It never answers personal or legal questions (gender, race, caste, disability, age, criminal record,
  citizenship, family at the company and similar), and never ticks agreements. What you answer there is not copied.
- Experience: "Have you used Python?" is yes only if Python is in your skills. "3+ years?" is answered
  from your total years. Anything else is left to you. It never says yes just to pass.
- Work permission is answered only when the question names one country, or JobScoop knows the job is in
  India. It is always "please check".
- Course dates: when a site reads your resume and guesses January to December, the helper puts your own months back.
  It needs them once, like “Aug 2022 - Jun 2026”, under Education in your resume on the Profile page. It never guesses a month.
- A saved answer that may be about one company is "please check".

## How well it fills

**Finding the right answer (2026-12-24).** The questions of 24 Greenhouse forms picked at random, read
through Greenhouse's public API, with a made-up student's details. These forms were not used while
improving the rules. They are mostly US jobs, many far from tech.

| | Required questions answered |
|---|---|
| First version | 131 of 237 (55%) |
| Now, form opened directly | 141 of 237 (59%) |
| Now, for a job JobScoop knows is in India | 148 of 237 (62%) |
| Left on purpose: personal, legal or agreement | 18 |

All 105 written answers it marked green were right (the other 18 green ones are the resume). **Fills well:** name, email, phone, resume, letter, links, city,
state, PIN code, college, degree, graduation year, start date, work permission. **Fills badly:** each
company's own questions, "why us", yes/no questions about travel or office days, tick-box lists. Saved answers and
approved answers help there, and those were empty in this test.

**Keka and Zoho Recruit, on one live form of each (2026-12-24, made-up details, sending blocked).** Filled: name, email,
phone, current employer, links, notice period, experience and expected pay in rupees. Left to you: gender, date of birth, the
agreement, the captcha, menus such as job title, and Zoho's country code (it says which one to pick).

**On live forms (first version, sending blocked, nothing submitted):** Greenhouse 32 of 59, Lever 24 of 51,
Ashby 23 of 40. The new version has not been run on live forms: see below.

## Still to check on a real laptop

The cloud this was built in cannot open the job sites, so these need one look on yours:

- Fill 2 or 3 live forms of each system without submitting: `npm run test:live -- <job link>`.
- After a fill, the tailored resume's name shows on the page, so the upload finished.
- **Yes, mark as applied** after one real application you want to send.
- Keka: that the resume upload finishes. Sending was blocked in the test, so the upload was too.
- Keka and Zoho Recruit at other companies: only Scimplify (Keka) and CheQ (Zoho) could be opened here.
- Chrome's question about a company's address, when you press **Start filling**. Tests cannot click it.
- "Submit for me": press **Start** on one job you want, and watch it. Check that it says **Sent** only when the site does. The
  words it looks for ("Thank you for applying" and similar) were not checked on the three systems' real pages.
- Auto apply with a company that shows its Greenhouse form on its own site: it opens the same form on Greenhouse.
- A company that shows its Greenhouse form on its own site: click the icon there first.

## For developers

- `shared/`: which job a page is about, and the checks on every message between site and helper.
- `npm test`, `npm run test:browser` (saved forms), `npm run test:flow` (web app, helper and a practice
  form together), `npm run test:auto` (real submits, only on the practice form). Run `npm run build` in `web/` first. All offline.
- A fork: `JOBSCOOP_SITE=https://you.github.io/JobScoop/ npm run build`.
- New: Chrome may ask for one Keka or Zoho Recruit company address at a time (`optional_host_permissions`). The other manifest entries are `key` (the fixed id) and `externally_connectable`
  (only the JobScoop page may send the helper messages). What could go wrong and what stops it:
  [apply-security.md](apply-security.md).

# The plan

A Chrome extension that fills job application forms from the user's own profile. The user checks
the form and presses Submit. Agreed with the owner on 2026-12-23. On 2026-12-24 the owner added a
second, optional **auto mode** that submits by itself: step 2 below. Step 1 has no submit code at all.

## What other tools do, and what we take

| Tool | How it works | What we take |
|---|---|---|
| [Simplify Copilot](https://help.simplify.jobs/articles/2415391-using-copilot-to-autofill-applications) | Extension fills the form from a profile, the user submits. Saves answers to new questions and reuses them | Saved answers. Its own help warns that reused answers can name an old company, so we mark those for checking |
| [FormFilla](https://github.com/AhmadHassan-BTed/FormFilla) (MIT) | Extension, no AI: scans fields, scores each against the profile, writes values in a way React accepts | One scanner and matcher for all sites, with small per-site parts; native value setter plus `input`/`change` events; files through `DataTransfer` |
| [ai-job-pilot](https://github.com/summitsingh/ai-job-pilot) (MIT) | Drives Chrome from outside: patterns first, at most one AI call per form, reads every field back | Patterns before AI; read every field back after filling; unknown means skip |
| [OfferOS](https://github.com/averatec0773/offeros) (Apache-2.0) | Side panel lists each field and its status, stops at Submit | The side panel with a status per field |
| LazyApply, Sonara and similar | Apply to many jobs with no review | Nothing. [Users rate LazyApply poorly](https://au.trustpilot.com/review/lazyapply.com) |

Hiring systems now look for bot-like applications ([Ashby](https://www.ashbyhq.com/product-updates/introducing-fraudulent-candidate-detection-and-management-to-help-you-focus-on-legitimate-candidates),
[Greenhouse](https://www.greenhouse.com/blog/how-real-talent-protects-candidates-and-companies-from-fraud-in-hiring),
[Lever](https://www.lever.co/blog/from-chaos-to-clarity-to-connection-how-lever-s-spring-2026-release-puts-the-human-back-in-hiring)),
one more reason a person reviews and submits.

Repos above are for ideas. Anything adapted from them needs a line in `THIRD_PARTY.md`.

## What real forms ask (read live 2026-12-23)

- 37 Greenhouse forms: about 14 questions each, 11 required. First name, last name, email, phone and
  resume on all 37; cover letter on 29; LinkedIn on 26; website on 13. Then notice period, expected
  pay, visa, graduation year, current employer. Questions of any job, without opening the page:
  `GET https://boards-api.greenhouse.io/v1/boards/{slug}/jobs/{id}?questions=true`.
- Lever (3 forms): `<job link>/apply`, plain HTML: `name`, `email`, `phone`, `location`, `org`,
  `urls[LinkedIn]`, `urls[GitHub]`, `urls[Portfolio]`, `resume`, `cards[...]` for the company's own
  questions, `surveysResponses[...]` for the survey. hCaptcha code on the page.
- Ashby (2 pages): drawn by JavaScript, reCAPTCHA code on the page. The fields are not studied yet.
- Some companies put the Greenhouse form inside their own site (Navan, Rubrik).

## Step 1 (built)

A Manifest V3 extension in `extension/`, TypeScript, its own `package.json`, no server, no AI.

1. **Settings page.** Import `profile.yaml` (format: `profile.example/profile.yaml`), choose a resume
   PDF, and fill in what the profile lacks: email, phone, college, notice period, expected pay, work
   permission per country, current employer. Export and delete everything.
2. **Side panel.** Opens when the user clicks the extension. A Fill button, then every question with
   its status: filled, please check, needs you.
3. **Filling.** One scanner and matcher, with small parts for Greenhouse (own pages and inside other
   sites), Lever and Ashby. Exact rules first; a weak match is "please check", no match is left empty.
   Every field is read back after filling. It never overwrites what the user typed.
4. **Saved answers.** When the user answers a new question, the panel offers to save it for next time.
   A saved answer that is reused is "please check", above all if it names a company.
5. **Colours on the form:** green filled, yellow please check, red needs you.

### Never (step 1)

- Press Submit, solve or touch a captcha, or create an account.
- Guess. No profile fact means an empty field.
- Tick consent, NDA, privacy or arbitration boxes, or answer gender, caste, race, disability, veteran
  or similar questions.
- Send anything anywhere: data stays in `chrome.storage.local`. No analytics, no remote code.
- Act without a click, or ask for access to all sites. Only the three systems' hosts, plus
  `activeTab` for forms inside a company's own page.

### Done when

- Offline tests on trimmed saved forms for all three systems, including one inside a company's site.
- Filled on at least 3 live forms of each system with made-up details, **never submitted**, with the
  share of required fields filled written here.
- `docs/apply-helper.md` has an install guide a beginner can follow (build or download, then
  `chrome://extensions`, Developer mode, Load unpacked). No Chrome Web Store: it charges a fee.
- CI runs its lint, tests and build.

## Step 2: auto mode (built; the dry run and first real job are the owner's)

| | Helper mode (default) | Auto mode (the user turns it on) |
|---|---|---|
| Choose jobs | user | user, by adding them to a list |
| Fill | extension | extension |
| Submit | user | extension |
| Laptop and Chrome open | yes | yes |

It submits a form only when all of this is true. Otherwise it leaves the form open, filled, and says why:

- The user put this job on the list. It never picks jobs itself.
- Every required question is answered from the profile or an answer the user saved for that same
  question, and was read back correctly. One "please check" or "needs you" stops it.
- No captcha asks for anything. It never solves or works around one.
- No required consent, NDA or arbitration box, and no required personal question (gender, caste,
  disability and similar). Those are always the user's.
- This job was not applied to before, and today's count is under the limit (10 by default).
- Also: under the limit per company, at or above the lowest match, and not at interview stage there.

Before each submit: a 10-second countdown with Cancel. One form at a time, and a Stop button that ends
the run. After it: read the page to see if it was accepted, save what was sent (answers, resume name,
time, link) in the browser, and never retry a submit whose result is unclear.

Turning it on shows plainly what it does, and that companies may flag automatic applications.

### Testing it, in this order

1. **Practice form:** a fake application page in the repo, where it really presses Submit. Covers each
   stop rule, a rejected form and an unclear result.
2. **Dry run** on real jobs: everything except Submit, with a list of what it would have sent. Automated
   tests and cloud sessions stop here: they never submit to a real company.
3. **One real job** the owner picks and wants, run by the owner on their own laptop.
4. **A small batch** of 3 to 5 such jobs.

Done when: every stop rule has a test, the dry run's answers are right on at least 10 real forms, and
the owner's one real application is confirmed as received. The share of forms that could finish alone
is written here.

## Later steps (not now)

3. Other hiring systems.
