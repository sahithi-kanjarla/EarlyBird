# Research: reference repos (PRD section 10)

Read on 2026-12-21: README, file tree, and for the closest project its scraper source.
These repos are for ideas only. Licenses decide what we may reuse (see `THIRD_PARTY.md`).

| Repo | License | Use for | Reuse code? |
|---|---|---|---|
| feashliaa/job-board-aggregator | MIT (code), **CC BY-NC 4.0 (data/)** | pipeline architecture | code: yes, with attribution. Company lists: **no** |
| SimplifyJobs/Summer2027-Internships, New-Grad-Positions | none | data shape, contribution flow | no |
| yc-oss/api | none (public API) | company discovery | call the API at run time; do not vendor a copy |
| AienTech/dossier | **AGPL-3.0** | product ideas | **no** |
| srbhr/Resume-Matcher | Apache-2.0 | JD vs resume scoring | yes, with attribution |
| santifer/career-ops | MIT | personal workflow, employer registry | yes, with attribution (check the registry data separately) |
| speedyapply/JobSpy | MIT | job schema only | no (its approach is board scraping) |
| yashisrani/List-of-OpenSource-Programs | Apache-2.0 | Opportunities seed data | data: yes, with attribution |
| deepanshu1422/List-Of-Open-Source-Internships-Programs | none | Opportunities ideas | no; link to it only |
| cncf/mentoring | Apache-2.0 | LFX / CNCF program data | yes, with attribution |
| unclecode/crawl4ai | Apache-2.0 | fallback page extraction (Phase 4) | use as a library |
| firecrawl/firecrawl | **AGPL-3.0** | fallback extraction | run as a separate local service only; never copy code |

## feashliaa/job-board-aggregator (closest match)

Python ETL over 9 ATS platforms, daily GitHub Actions, gzipped JSON chunks, vanilla JS
front end with client-side filters. About 1M jobs from 20k companies.

Learn:
- **Separate worker counts per ATS** (30 for Greenhouse and Lever, 5 for Ashby) and one shared
  rate limiter for strict hosts.
- **A dead-slug list** so 404 boards are not retried every run.
- **Gzipped chunks + a manifest,** loaded by a Web Worker so the page renders fast.
- **Data in a separate repo/branch,** force-pushed each run so git history never grows. We
  should do the same (Phase 4).
- Company discovery from Common Crawl's index by matching ATS URL patterns (Phase 4).
- Workable publishes one hourly XML feed of every customer's jobs (Phase 4 candidate).
- A daily trend log (`trends/daily.jsonl`) is a cheap health signal.

Avoid:
- It **rotates fake browser User-Agents**. We send one honest `JobScoop/<version>`.
- Its Ashby fetcher uses `jobs.ashbyhq.com/api/non-user-graphql`, which robots.txt
  disallows. We use the public posting API.
- It keeps jobs up to 30 days and has no freshness or `first_seen_at` logic. Freshness is
  our core feature.
- Its **company lists are CC BY-NC 4.0**, so we cannot copy them into an MIT repo. We build our
  own list.

## SimplifyJobs (Summer2027-Internships, New-Grad-Positions)

One `.github/scripts/listings.json` (18k entries) drives generated READMEs. Fields:
`id, company_name, title, url, locations[], terms[], date_posted, date_updated (epoch s),
active, is_visible, sponsorship, category, source`. Contributions come in through GitHub
issue forms (new / edit / bulk mark inactive), and a workflow turns an approved issue into
a commit.

Learn: issue forms for "add a company" and "report a closed job" (Phase 11). An `active`
flag instead of deleting rows. A `sponsorship` field is worth considering for US roles.
Avoid: no license, so no data reuse. Many links go through Simplify's own tracking.

## yc-oss/api

Daily-refreshed static JSON of YC companies, built from YC's public Algolia index.
`companies/hiring.json` has 1,469 companies with `name, slug, website, team_size, stage,
batch, all_locations, regions, industries, isHiring, one_liner`.

Learn: a ready discovery source for Phase 1 (website and team size give our company id
and the hidden-startup signals). It has **no ATS field**, so we still detect the ATS from
each website. Values are strings (`"team_size": "58"`), so parse them.
Avoid: no license, so fetch it live rather than committing a copy.

## AienTech/dossier (AGPL, ideas only, no code)

Self-hosted job search + tailored resume and cover letter + tracker, with pluggable LLMs.
Ideas we share: drafts use only profile facts and show gaps, never invented. A daily agent
scores new postings and keeps the best, without sending anything. A "just track it" mode
needs no AI. Export and delete everything.
Different from us: it pulls jobs from aggregator APIs (JSearch, Adzuna). We only use
company careers systems.

## srbhr/Resume-Matcher (Apache-2.0)

Master resume, tailoring, cover letter, ATS-style keyword scoring with highlighted gaps,
local LLMs. Useful for Phase 3 (skills overlap and gaps) and Phase 7 (keyword coverage
note). If we adapt code, credit it in `THIRD_PARTY.md`.

## santifer/career-ops (MIT)

An AI-CLI workflow: scores each job 1-5 against the CV, tailors the resume, drafts answers,
never submits ("You press Submit"). It has a **code check that blocks a PDF whose numbers
or facts appear nowhere in the CV**, which is a good idea for Phase 7. It also has an
`employers/boards/{ats}/*.ndjson` registry of job boards with a review process: a possible
discovery source for Phase 4, after checking the license on that data.

## speedyapply/JobSpy (schema only)

Its `JobPost` fields line up with ours. Worth borrowing:
`salary_source` (direct vs parsed vs estimated), `interval`, `min_amount/max_amount`,
`is_remote`, `job_level`. Its scraping of LinkedIn, Indeed and others is exactly what we do not do.

## Opportunities seed data

- **yashisrani/List-of-OpenSource-Programs (Apache-2.0):** clean YAML in `data/programs.yml`,
  `competitions.yml` and `timeline.yml`, with issue forms for adding programs and reporting
  stale info. Best seed for Phase 6.
- **cncf/mentoring (Apache-2.0):** LFX, GSoC and CNCF term pages. Good for dates.
- **deepanshu1422 list:** no license and partly promotional. Link to it only.

## Crawl4AI and Firecrawl (Phase 4 fallback)

- **Crawl4AI** is Apache-2.0 and runs locally as a Python library. Its README now pushes a
  hosted cloud with credits; we would use only the self-hosted library.
- **Firecrawl's whole repo is AGPL-3.0.** If we use it, we run "Firecrawl Local" as a separate
  process and talk to it over HTTP. No code copied.
- Prefer JSON-LD `JobPosting` first. The crawlers are a last resort.

## Decisions this research led to

1. Ashby through the public posting API only. Greenhouse list without content, then
   descriptions for new ids. ETag caching everywhere.
2. Honest User-Agent; no rotation.
3. Build our own company list (yc-oss live + a curated starter list). Do not copy the
   aggregator's CC BY-NC lists or Simplify's unlicensed data.
4. Plan for a separate data branch (Phase 4) so frequent data commits do not bloat history.
5. Keep the repo public so GitHub Actions minutes are unlimited.

# Comparable job tools (piece 5, 2026-12-22)

Hopin was read on its own site; the others through web search over their public and help
pages. Most comparison pages are written by a competitor, so feature claims are only roughly
reliable.

| Tool | Does well | Limits | What we took |
| --- | --- | --- | --- |
| [Teal](https://www.tealhq.com/tools/job-tracker) | A [checklist for each stage](https://help.tealhq.com/en/articles/9530119-job-tracker-guidance) of an application; highlights the skills a job names | The free plan shows only the top keywords | Next steps on every tracker card; **all** the skills a job names, with yours ticked |
| [Hopin](https://hopinjobs.com/) | For Indian students: finds "hidden" jobs in LinkedIn and X posts minutes after posting, applies from your own Gmail when you tap, asks for referrals, keeps every application in one list | An app or WhatsApp chat, not a site; you can't see how it finds or picks posts | The Hiring posts page, and a short "Today for you" list with drafts you send yourself. Not auto-apply: a non-goal |
| [Huntr](https://huntr.co/product/job-tracker) | A clear board; [metrics](https://help.huntr.co/en/articles/10042709-maps-and-metrics) of how the search is going; contacts per job | Free plan is capped at about 100 jobs | Applied this week, total and answered, on the Tracker |
| [Simplify](https://simplify.jobs/blog/best-job-application-trackers-2026) | Fills in application forms; the user reviews and submits | Needs a browser extension | Nothing: an extension is a project of its own, and auto-apply is a non-goal |
| [Jobright](https://jobright.ai/compare/simplify) | Scores every job against the profile; rewrites the resume | Paid for most AI features; the score is not explained much | Already ours: scores with reasons and gaps, and tailoring that never invents |

**Where JobScoop differs:** careers pages only, a date and source on every job, no account, no
limits, and it says plainly what you don't match.

**Ideas for later:** contacts per tracked job; a small browser extension that saves a job from
any careers page.
