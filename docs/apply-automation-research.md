# How other tools automate applying (2026-12-24)

Research only. Nothing here is built. Read through web search, not by opening each site, so
treat vendor claims as claims. Many pages on this topic are written by companies that sell
auto-apply.

## What others do

| Tool | Fills the form | Presses Submit | Tailors the resume |
| --- | --- | --- | --- |
| Simplify | yes, several pages | no, you do | not confirmed |
| Huntr | yes, on 9 hiring systems | no, you do | not confirmed |
| Teal | not confirmed | not confirmed | yes, with a tracker |
| Jobright | yes | not confirmed | yes |
| LazyApply | yes | yes, in bulk | not confirmed |
| Resume Matcher (Apache-2.0) | no | no | yes, on your own machine |
| Reactive Resume (MIT) | no | no | builder only |

Sources: [autofill extensions compared](https://resumeoptimizerpro.com/blog/autofill-job-applications-chrome-extension),
[AI tools compared](https://tsenta.com/blog/best-ai-tools-customize-resume-handle-applications-2026),
[open source builders](https://resumematcher.fyi/blog/open-source-resume-builders/).

## What goes wrong with full auto-apply

- **Accounts.** LinkedIn says tools that automate its site can get an account restricted or shut
  down ([prohibited software](https://www.linkedin.com/help/linkedin/answer/a1341387),
  [automated activity](https://www.linkedin.com/help/linkedin/answer/90586)).
- **Spam checks.** Greenhouse sells detection of bots and mass applications, and Ashby has a
  spam check that each employer can tighten. We found nothing certain about Lever
  ([overview](https://jobscan.co/blog/auto-apply-job-tools)).
- **Wrong answers.** Screening questions about work permission, notice period or years are
  statements you make. A guess there is a false statement in your name.

## Recommendation

1. **Keep the Apply Helper as it is: it fills, you read, you press Submit.** This is also what
   the most used tools do. It keeps you safe from bans and from wrong answers.
2. **Spend effort before Submit, not on it.** The biggest gains are, in order:
   attach the tailored resume for that job to the form; reuse your saved answers to repeated
   questions; mark the application in the Tracker after you submit.
3. **Make tailoring easy to start.** Today it needs two files. A short form, or reading a resume
   PDF in the browser, would help new users most.
4. **Leave auto mode off.** If it is ever built, keep the rules in `apply-helper.md`: only jobs
   you picked, only answers you saved, a small daily limit, never on LinkedIn, and stop at any
   captcha, login or unknown question.
