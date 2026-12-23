# Apply Helper

Step 1 is built: it fills Greenhouse, Lever and Ashby forms, and **you** press Submit.

## Install it (once, about 5 minutes)

1. Get the code and install [Node 22](https://nodejs.org). In the `extension` folder run `npm ci`,
   then `npm run build`. This makes the folder `extension/dist`.
2. In Chrome, open `chrome://extensions` and turn on **Developer mode** (top right).
3. Click **Load unpacked** and choose the `extension/dist` folder.
4. Click the puzzle icon in the toolbar and pin **JobScoop Apply Helper**.
5. Click its icon, then **Settings**. Import your `profile.yaml`, choose your resume PDF, and fill
   the empty boxes. Each box saves by itself.

After an update: run `npm run build` again, then press the reload arrow on `chrome://extensions`.

## Use it

1. Open a job's application form and wait until it shows.
2. Click the JobScoop icon, then **Fill this form**.
3. Green is filled, yellow is "please check", red needs you. Click a question in the panel to jump to it.
4. Type the missing answers. **Save answer** keeps one for next time.
5. Read the whole form, then press Submit on the page yourself.

## Good to know

- Your details, resume and answers stay in this browser. The helper sends nothing anywhere.
- The job site does its own sending, as when you type by hand: Ashby saves answers while the form is
  being filled, Lever and Greenhouse upload the resume when it is attached, and city boxes look up
  the city. So press Fill only on jobs you mean to apply to.
- It never answers gender, race, caste, disability, age or similar questions, and never ticks agreements.
- Work permission is answered only when the question names one country, and is always "please check".

## How well it fills (live forms, 2026-12-24, made-up details, sending blocked, nothing submitted)

| System | Forms | Required questions filled |
|---|---|---|
| Greenhouse (one inside a company's own site) | 5 | 32 of 59 |
| Lever | 3 | 24 of 51 |
| Ashby | 4 | 23 of 40 |

The basics (name, email, phone, resume, links, city) are filled; what is left is mostly each company's
own questions. Run it again with `npm run test:live -- <job link>`.

**Weak spots.** Sending was blocked in the tests, so a finished resume upload has not been seen: make
sure the file's name shows on the page. Clicking the toolbar icon on a company's own site was not
tested automatically either, as tests cannot click it. Tick-box lists are left to you.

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

## Step 2: auto mode (starts after step 1 works and is merged)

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

3. AI drafts for open questions from the user's own projects, and the resume tailored to the job.
4. For helper mode too: a queue of about 10 chosen jobs opened one by one. The tracker marked as applied.
5. Keka and Zoho Recruit forms, then others.
