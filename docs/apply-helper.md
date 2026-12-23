# Apply Helper: plan

A Chrome extension that fills job application forms from the user's own profile. The user checks
the form and presses Submit. Agreed with the owner on 2026-12-23.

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

## Step 1 (this build)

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

### Never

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

## Later steps (not now)

2. AI drafts for open questions from the user's own projects, and the resume tailored to the job.
3. A queue of about 10 chosen jobs opened one by one, and the tracker marked as applied.
4. Keka and Zoho Recruit forms, then others.
