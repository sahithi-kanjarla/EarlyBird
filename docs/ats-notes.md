# ATS notes: the hiring systems we read, and the ones we do not

Checked live on 2026-12-21 against 18 company slugs (16 live boards, about 2,800 jobs).
Trimmed real responses live in `pipeline/tests/fixtures/` and are checked by
`pipeline/tests/test_fixtures.py`. Re-record with:

```
uv run python -m pipeline.tools.record_fixtures
```

None of the three needs a key. All return JSON, all send an `ETag`, and a repeat request
with `If-None-Match` returns **304 Not Modified** (checked on Greenhouse and Ashby).

## Summary

| | Greenhouse | Lever | Ashby |
|---|---|---|---|
| List endpoint | `GET boards-api.greenhouse.io/v1/boards/{slug}/jobs` | `GET api.lever.co/v0/postings/{slug}?mode=json` | `GET api.ashbyhq.com/posting-api/job-board/{slug}?includeCompensation=true` |
| Response | `{"jobs": [...], "meta": {"total": n}}` | bare list `[...]` | `{"apiVersion": "1", "jobs": [...]}` |
| Job id | `id` (int) | `id` (UUID) | `id` (UUID) |
| Title | `title` | `text` | `title` |
| **Publish date** | `first_published` (ISO with offset) | `createdAt` (epoch **ms**) | `publishedAt` (ISO, UTC) |
| Other date | `updated_at` (changes on edits) | none | none |
| Description | `content` (only with `?content=true`; HTML, **entity-escaped**) | `description`, `descriptionPlain`, `lists[]`, `additional` | `descriptionHtml`, `descriptionPlain` |
| Locations | `location.name`, `offices[]` | `categories.location`, `categories.allLocations[]`, `country` | `location`, `secondaryLocations[]`, `address.postalAddress` |
| Remote | not given (infer from text) | `workplaceType`: onsite / hybrid / remote | `workplaceType`: OnSite / Hybrid / Remote / null, plus `isRemote` |
| Job type | not given (infer from title) | `categories.commitment` (free text) | `employmentType`: FullTime / Intern / Contract / Temporary / PartTime |
| Department | `departments[].name` | `categories.team`, `categories.department` | `department`, `team` |
| Salary | rarely; only inside `content` | `salaryDescription` (2 of 423 jobs) | `compensation.summaryComponents[]` (min, max, currency, interval) |
| Job page | `absolute_url` | `hostedUrl` | `jobUrl` |
| Apply link | `absolute_url` | `applyUrl` | `applyUrl` |
| Unknown slug | 404 `{"status":404,"error":"Job not found"}` | 404 `{"ok":false,"error":"Document not found"}` | 404 `Not Found` (plain text) |
| robots.txt | allows the API (`Disallow: /embed/` only) | `Crawl-delay: 1` | API host returns 401; `jobs.ashbyhq.com` disallows `/api/` |

## Greenhouse

- **Use `first_published` for freshness.** It is a real publish date. `updated_at` changes
  on any edit: for Stripe, 692 of 735 jobs had `updated_at` a day or more after
  `first_published`.
- **Skip descriptions in the list call.** The list without `?content=true` still has
  `first_published`, `title`, `location`, `absolute_url`, and is about 12x smaller
  (Discord: 18 KB vs 237 KB). Fetch a description only for new job ids with
  `GET /v1/boards/{slug}/jobs/{id}` (shape in `*.job.json`).
- `content` is HTML with entities escaped (`&lt;div&gt;`). Unescape it, then strip tags.
- **`absolute_url` host varies.** Possible hosts: `job-boards.greenhouse.io`,
  `boards.greenhouse.io`, `job-boards.eu.greenhouse.io` (EU accounts like Groww), or the
  company's own domain (Stripe: `stripe.com/jobs/...`). EU boards are still served by the
  same `boards-api.greenhouse.io` host.
- `GET /v1/boards/{slug}` returns `{"name": "Stripe", "content": ""}`: a cheap way to check
  a slug exists and get the display name.
- Slugs can be long and odd: Razorpay is `razorpaysoftwareprivatelimited`.
- New-ish fields seen: `application_deadline`, `ai_disclaimer`, `data_compliance`.

## Lever

- **`createdAt` is when the posting was created, not when it went live.** Evergreen
  postings can be years old: the oldest Palantir posting is about 17 years old. Lean on
  our own `first_seen_at` and repost detection more for Lever.
- No updated date at all.
- **Commitment is free text.** Seen: `Full-time`, `full time`, `Full Time Employee`,
  `Internship`, `Intern`, `Fixed-Term`, `consultant`, missing. Normalize it, and still
  check the title.
- Paging: `limit` and `skip` work (checked). Without them the whole board comes back in one
  response (Palantir: 315 jobs, 6 MB, 13 s), so the timeout must be generous.
- An unknown slug gives 404, but a company with no open roles gives **200 and `[]`**
  (Spotify). An empty list is not an error.
- EU accounts live on `api.eu.lever.co`. A US account there returns 404, so on a 404,
  try the EU host before marking a slug dead.
- `Crawl-delay: 1` in robots.txt: at most one request per second to Lever.

## Ashby

- **Use the public posting API** (`api.ashbyhq.com/posting-api/job-board/{slug}`). The
  GraphQL path some projects use (`jobs.ashbyhq.com/api/non-user-graphql`) is disallowed
  by robots.txt.
- **Descriptions always come with the list,** so responses are big (OpenAI: 904 jobs,
  15.6 MB). ETag + `If-None-Match` matter most here. The server also sends
  `Cache-Control: max-age=60`.
- `includeCompensation=true` adds structured salary. Many US roles have it.
- **`employmentType` is not fully trustworthy.** Ramp lists "Risk Strategy Intern" as
  `FullTime`. Classify job type from the title as well.
- `workplaceType` can be `null` (66 of 172 Notion jobs).
- `isListed` was `true` on every job seen. Still skip any job where it is `false`.

## Keka

Checked live 2026-12-21 (scimplify, bondada, dashtech, nhpl, perceptyne).

- One host per company: `https://<slug>.keka.com`. robots.txt: `Disallow: /`,
  `Allow: /careers`. Everything we call is under `/careers`.
- Job list: `GET /careers/api/jobs/default/active` returns a JSON array (works for both
  the plain Keka page and custom-designed career portals; the portal's own call is
  `/careers/api/embedjobs/default/active/<portal id>` with the same shape).
- Fields: `id`, `title`, `description` (HTML), `excerpt`, `departmentName`,
  `jobLocations[]` (`name`, `city`, `state`, `countryName`), `jobType` (number, meaning
  not documented: classify from the title), `experience`, `salaryRange`
  (`minimum`, `maximum`, `currency`; zeros mean not shown), `salaryRangeFormat`,
  `publishedOn` (ISO, UTC, 1-7 fraction digits), `publishedSinceDays`, `skillNames`.
- Job page: `/careers/jobdetails/<id>`.
- Tenants: Common Crawl's newest crawl shows about 200; the 14 before it add about 550 more. Any
  page of a `<slug>.keka.com` host counts as a lead, and the board itself decides.
- Unknown slug: 302 to `/careers/Content/TenantNotFound.html` ("Invalid Tenant", 200).
- No ETag. A big board is about 1 MB, so the 12-hour schedule matters.

**Application form** (read live 2026-12-24, scimplify): `/careers/applyjob/<id>`, plain HTML `form#jobApplicationForm`.
`firstName`, `lastName`, `email`, `mobilePhone.countryCode` + `.number`, `gender`, `workExperience.years`,
`currentSalary.amount`, `expectedSalary.amount` (rupees; the page adds commas), `standardFields.availability.answer`
(days), resume `input[data-field-identifier=resume]` (drawn twice; uploaded and read when chosen), `candidateConsent`, and a
picture captcha (`#captcha`) on every form. The jobs API answers browsers (CORS `*`).

## Darwinbox (skipped)

Checked 2026-12-21 (1mg, noventiq). The page calls `/ms/candidateapi/job/alljobs`, which
answers 422 "not allowed" in a normal browser and a Cloudflare challenge to scripts.
Not usable without getting around a bot check, which we do not do.

## Workable

Checked live 2026-12-22 (seekho, sakana-ai, semios; hubspot-1 has a board with no jobs).

- `GET https://apply.workable.com/api/v1/widget/accounts/<slug>?details=true` returns
  `{"name", "description", "jobs": [...]}`. `details=true` adds each job's `description`
  (HTML). robots.txt on `apply.workable.com` allows everything.
- Job fields: `shortcode` (id), `title`, `employment_type` ("Full-time", "Temporary", ...),
  `experience` ("Internship", ...), `telecommuting` (bool), `department`, `function`,
  `url` / `shortlink` (`https://apply.workable.com/j/<shortcode>`), `application_url`,
  `published_on` and `created_at` (**a bare date, no time**: stored as noon UTC that day),
  `country`, `state`, `city` (sometimes a full street address), `locations[]`
  (`country`, `countryCode`, `city`, `region`, `hidden`).
- The account `name` is the company's display name (used to guess its website).
- Unknown slug: 404, body `Not Found`.
- **Throttling is the main problem.** After a few 404s Workable answers 429 "Too many
  requests for resources that do not exist (404). You are temporarily throttled" with
  `Retry-After: 0`, for several minutes, and then also for slugs that exist. From the
  cloud session (shared outgoing addresses) even one request every 20 seconds hit 429
  after six calls. So: one request every 2 seconds at most, and after a 429 the whole
  host pauses 60 s (more on each retry). A 429 is an error that is retried on a later
  run, never "gone". No ETag.

## Gem

Checked live 2026-12-23 (rootly: 12 jobs, unsiloed-ai: 3, gem: 1). Found on 18 YC websites.

- `GET https://api.gem.com/job_board/v0/<slug>/job_posts/` returns a JSON list: `id`, `title`,
  `absolute_url` (`https://jobs.gem.com/<slug>/<id>`), `content` (HTML, whole text),
  `first_published_at` (used), `updated_at` (moves on edits, not used), `employment_type`,
  `location.name`, `location_type` (`in_office`, `hybrid`, `remote`), `offices[]`, `departments[]`.
- Unknown slug: 404. No ETag. The API host answers 403 for robots.txt, which RFC 9309 reads as
  no rules; `jobs.gem.com` has none either (404).

## Amazon

Checked live 2026-12-23 (2,004 jobs in India). `ats: amazon`, one company.

- `GET https://www.amazon.jobs/en/search.json?normalized_country_code[]=IND&sort=recent&result_limit=100&offset=N`
  returns `jobs[]`: `id_icims`, `title`, `job_path`, `city`, `posted_date` ("December 23, 2026", a
  day with no time), `job_category`, `is_intern`, and the text in `description`,
  `basic_qualifications` and `preferred_qualifications`.
- robots.txt only closes `/internal`. We read India jobs of the last 30 days, 15 pages at most.

## Eightfold

Checked live 2026-12-23 on 11 companies (Microsoft, NVIDIA, PayPal, Qualcomm, Citi...). The slug is
the careers host; the company's id is the `domain` parameter.

- `GET https://<host>/api/pcsx/search?domain=<company>&location=India&sort_by=timestamp&start=N`:
  `data.positions[]`, 10 a page: `id`, `name`, `locations[]`, `postedTs` (seconds), `department`,
  `workLocationOption`, `positionUrl`.
- `GET https://<host>/api/pcsx/position_details?position_id=<id>&domain=<company>`: the text, in
  `data.jobDescription`. Asked once, only for new software, data and AI jobs.
- Added 2026-12-23 after a live answer with India jobs: Lam Research, Applied Materials, Vodafone,
  Amdocs, Eaton, GlobalFoundries, UKG, Lumen, AstraZeneca. "PCSX is not enabled" (403): NetApp, Bayer,
  Amgen, BCG, Albemarle. No India jobs: Ford, John Deere, Trimble, Starbucks. STMicroelectronics
  ignores the place filter and gave only France.
- robots.txt closes the site but says `Allow: /api/pcsx`. Netflix and HSBC use an older API that
  is not allowed there, so they are not read. We read the last 30 days, 40 pages at most.

## Kula

Checked live 2026-12-23 (cashfree: 44 jobs, clevertap: 31, sarvam-ai: none). Used by Indian
startups (Acko, Plum, inFeedo, Avoma and others appear in Common Crawl).

- `GET https://careers.kula.ai/<slug>` is one page of about 0.5 MB with every open job. The data
  sits in `self.__next_f.push([1,"..."])` scripts: join their strings, then read each
  `{"id":...,"account_id":...,"title":...}` object.
- Fields: `id`, `title`, `launch_at` (publish date, ISO UTC), `listed`, `on_career_page`, and in
  `ats_job`: `job_description` (HTML), `workplace` (`office`), `employment_type` (`full_time`,
  `internship`), `ats_department.name`, `offices[].location` ("Bengaluru, Karnataka, India").
- Long descriptions are rows of their own, `1f:T18da,<text>`, where `18da` is the length in bytes
  (hex), and the job says `"$1f"`.
- Job page: `/<slug>/<id>-<title-slug>` (it also has JSON-LD). Unknown slug: 404.
- robots.txt allows the pages and disallows `/api/`, so the API is not used.

## Oracle Recruiting

Checked live 2026-12-23 on Oracle's own site (447 jobs in India). The slug is host and site number:
`eeho.fa.us2.oraclecloud.com/CX_45001`, as in the link
`https://<host>/hcmUI/CandidateExperience/en/sites/<site>/...`.

- List: `GET /hcmRestApi/resources/latest/recruitingCEJobRequisitions?onlyData=true&expand=requisitionList.secondaryLocations&finder=findReqs;siteNumber=<site>,limit=100,offset=N,sortBy=POSTING_DATES_DESC,location=India`.
  `items[0].requisitionList[]`: `Id`, `Title`, `PostedDate` (a day), `PrimaryLocation`,
  `PrimaryLocationCountry` ("IN"), `secondaryLocations[]` (`Name`, `CountryCode`).
- Text: `recruitingCEJobRequisitionDetails?...&finder=ById;Id="<id>",siteNumber=<site>`:
  `ExternalDescriptionStr`, `ExternalResponsibilitiesStr`, `ExternalQualificationsStr`. One request
  per job, so only for new software, data and AI jobs. The first fetch of Oracle took 74 s.
- No robots.txt (404). JPMorgan's site refused us earlier and is not read.

## Teamtailor

Checked live 2026-12-23 (career: 13 jobs, sullyai: 2).

- `GET https://<slug>.teamtailor.com/jobs.rss?per_page=200`: `title`, `description` (HTML),
  `pubDate` (with time), `link`, `remoteStatus` (`none`, `onsite`, `hybrid`, `fully`),
  `tt:locations/tt:location` (`tt:city`, `tt:country`), `tt:department`.
- robots.txt closes `/app/`, `/messages/` and `/jobs/internal/` only. Unknown slug: 404.
- Mostly Nordic companies; only those with a job open to India are listed.

## Workable's public feed (discovery only)

Checked live 2026-12-23. `GET https://www.workable.com/boards/workable.xml` gives every open
Workable job: 172,545 jobs, 145 MB packed. It answers 403 "compressed download required" without
`Accept-Encoding: gzip` (our client always sends it), which is why a HEAD looked empty.

- 4,124 jobs were in India, 1,226 of them from the last 30 days, at 194 companies.
- Each job has the company's name and website but not its board slug. A job link
  (`apply.workable.com/j/<code>`) redirects to `/<slug>/j/<code>`.
- `discover --source workable` reads it once a day and makes a lead of each company with an India
  job from the last 45 days. The jobs themselves still come from the company's own board. So one
  request finds what thousands of throttled slug checks could not.

## Checked on 2026-12-23 and not used

| System | What happened |
|---|---|
| TurboHire (Flipkart, Ola, Tata Motors) | robots.txt: `Disallow: /` for everyone but Googlebot |
| RippleHire (Mphasis, Tata Steel, CitiusTech) | robots.txt redirects to a login, so we cannot tell what is allowed; the careers page redirects to an address with a token |
| JOIN (join.com) | the jobs sitemap is a Cloudflare block page, and its customers are small European firms |
| iCIMS | the India portals seen in Common Crawl (Aon, Principal, Hexagon, Paychex) could not be reached from the machine used, so nothing is known yet |
| BambooHR | `/careers/list` answers and robots.txt allows it, but the one board tried had no jobs, so its fields are unchecked, and few of its 3,167 companies in Common Crawl look Indian |
| PyjamaHR | robots.txt allows `jobs.pyjamahr.com`, but it has no company list and Common Crawl refused more requests that day |
| Zwayam, SpringRecruit | no company pages in the newest Common Crawl |
| Darwinbox | bot check, see above |

## Checked on 2026-12-24 and not used

| System | What happened |
|---|---|
| Trakstar Hire (was Recruiterbox) | `GET https://jsapi.recruiterbox.com/v1/openings?client_name=<slug>&limit=100` answers JSON without a key and robots.txt allows it. But most of the 206 boards the catalog places in India are adverts left behind by companies that stopped using it years ago, and the answer has no posting date to tell them apart. A handful look alive (Exotel, Easebuzz, FarMart, Cybrilla, CrelioHealth) |
| GoHire | `https://jobs.gohire.io/<token>` lists the jobs in HTML and robots.txt allows it. Of 168 boards in India 158 have open jobs, 416 in all; only 37 job pages give a date we can read, and 1 of those is from the last month |
| Breezy HR | `https://<slug>.breezy.hr/json` answers JSON with `published_date` and robots.txt allows it. All 5,320 boards of the catalog were read once (42,827 jobs): about 15 were recent software or data jobs in India or open worldwide. Too few for a reader now; the first to add if more is wanted |
| Uber | robots.txt closes `/api/`, which the job search needs |
| Bluesky, Mastodon | see docs/hiring-posts.md |

**One Oracle server, many doors.** A server (`abcd.fa.us2.oraclecloud.com`) often has several sites
(`CX`, `CX_1`, `CampusHiring`) that list the same jobs: a first check of the catalog gave 277 "companies"
that were really far fewer. `check` now compares the job ids and lists each employer once.

## Phenom

Checked live 2026-12-23 on 333 sites from the career-ops list: 325 answered, 73 had jobs in India
(Adobe, Cisco, HPE, GE HealthCare...). The slug is the careers host. How the two questions work was
learned from freehire's notes (MIT); the code is our own.

- `POST https://<host>/widgets` with `{"ddoKey": "refineSearch", "jobs": true, "from": N, "size": 100,
  "sort": {"order": "desc", "field": "postedDate"}, "selected_fields": {"country": ["India"]}}`:
  `refineSearch.data.jobs[]`: `jobSeqNo`, `title`, `locale`, `type`, `category`, `multi_location[]`,
  `postedDate` (nearly always midnight, so a day). `sortBy: "Most recent"` does **not** sort.
- The same address with `{"ddoKey": "jobDetail", "jobSeqNo": ...}`: the text, in
  `jobDetail.data.job.description`. Asked once, only for new software, data and AI jobs.
- Job page: `/<country>/<lang>/job/<jobSeqNo>` from `locale` (`en_GLOBAL` is `/global/en/`). A wrong
  locale silently opens the home page.
- robots.txt is each company's own and is checked before every site; the usual one closes `/apply`
  and `/jobcart`, not `/widgets` or job pages. Many jobs stay listed for a year or more, so we read
  the last 30 days, 10 pages at most.

## SuccessFactors (not read yet)

Checked live 2026-12-23 on the 1,631 sites of the career-ops list: 1,611 answered, 152 list jobs in
India at `/search/?locationsearch=India&sortColumn=referencedate&sortDirection=desc` (plain HTML, a
different layout per company; 1,159 answered without the usual list). Their first pages had about 66
titles near the user's roles, mostly at factories, pharma and service firms, so no reader was
written. SAP's own site closes `?q=` in robots.txt.

## Rippling and Dover (skipped)

Checked 2026-12-23. **Rippling** (`ats.rippling.com`) answers our client with a Cloudflare
challenge page (403), like Workday. **Dover** (`app.dover.com`) loads its jobs from `/api/`,
which its robots.txt disallows.

## Hiring systems on Indian startup sites

From the check of 405 startup websites on 2026-12-22 and 2026-12-23: Keka (4), Zoho Recruit
(3), Darwinbox (3), Kula (1), TurboHire (1), Rippling (1), Gem (1). Keka and Zoho are read.
Darwinbox sits behind a bot check. Kula is read since 2026-12-23.

## Plain job lists (careers pages without job data)

`pipeline/fetchers/joblist.py`, `ats: careers_list`. The page is accepted only when titles
that name a role link to pages that repeat the title and read like a job post. See the hand
check in docs/careers-pages.md.

## Recruitee

Checked live 2026-12-22 (bunq, channable, lenskartcareers; livestorm is a 404).

- One host per company: `https://<slug>.recruitee.com`. `GET /api/offers/` returns
  `{"offers": [...]}`. robots.txt only disallows `/v/` (some hosts redirect robots.txt to
  the company's own careers domain).
- Offer fields: `id`, `title`, `slug`, `status` ("published"), `published_at` and
  `created_at` / `updated_at` (`"2026-12-15 10:26:39 UTC"`), `careers_url` and
  `careers_apply_url` (often on the company's own domain: `careers.bunq.com`,
  `jobs.channable.com`), `location`, `city`, `country`, `locations[]`, `remote`,
  `hybrid`, `on_site` (bools), `employment_type_code` (`fulltime_permanent`,
  `fulltime_fixed_term`, `temporary`, ...), `department`, `description` and `requirements`
  (HTML), `salary` (`min`, `max` as strings, `period`, `currency`; nulls when hidden),
  `company_name`, and the whole application form (`open_questions`).
- Unknown slug: 404 `{"error":"Not Found"}`.
- No ETag and responses are big (Lenskart: 90 offers, 1.3 MB) because each offer carries
  its application form. The 12-hour schedule for quiet boards matters here.

## Freshteam

Checked live 2026-12-22 (ninjacart: 23 jobs, kwtsteel: 20, amberstudent: none;
joinditto, travclan and tazapay no longer exist). All requests go through GitHub Actions
because the dev container cannot reach these hosts.

- One host per company: `https://<slug>.freshteam.com`. robots.txt is
  `Allow: /jobs`, `Allow: /.well-known/assetlinks.json`, `Disallow: /`, so the JSON API
  (which needs a key anyway) is out. We read only `/jobs` and the job pages under it.
- The list page `/jobs` links every job as `/jobs/<id>/<title-slug>` (id: 12 characters
  such as `1d8yS9-LquXv`). Its layout depends on the company's theme (ninjacart and
  kwtsteel look nothing alike), so only the links are read from it.
- Each job page carries a schema.org `JobPosting`: `title`, `url`, `description` (HTML,
  entity-escaped **inside** the JSON string, so the block must be parsed before it is
  unescaped), `datePosted` (`"2025-08-30 06:16:29 UTC"`; **not used**, see below), `employmentType`
  (`FULL_TIME`, `INTERN`, `CONTRACTOR`...), `remote` (`"true"`/`"false"` as a string),
  `hiringOrganization.name` (the legal name, e.g. "63 Ideas Infolabs Private Limited
  (Ninjacart)"), `jobLocation.address` with the city in `addressRegion` and the state
  in `addressLocality` (swapped).
- One request per job: a 23-job board took 12 s at our 0.5 s pacing (remotestar-team,
  107 jobs, about a minute). A board is read in full (up to 300 jobs) or counted as an
  error, never cut short, because a job missing from a run is marked closed.
- `datePosted` is not a publish date everywhere. On 16 of 18 boards it looked real
  (ninjacart's jobs date from August 2025), but on cashflo-talent and remotestar-team
  some jobs carried a time a few minutes before each of two fetches an hour apart (25 of
  36 and 48 of 107 jobs "posted" in the last 24 hours). We can't tell those from real
  dates, so it is not used; a job's age comes from when we first saw it, and jobs from a
  board's first fetch show "date unknown".
- Some linked job pages carry no JobPosting (mesh: one of two). They are skipped. A board
  where more than a tenth of the job pages fail to load counts as an error.
- Unknown slug: 200 with a small page "We couldn't find ... claim it now". No jobs:
  200 with "No jobs found" and no job links. No ETag.

## Zoho Recruit

Checked live 2026-12-22 (cheq.zohorecruit.in: 7 jobs, drinkprime.zohorecruit.in: 19,
3coresystems.zohorecruit.com: 54, etmoney.zohorecruit.in: none).

- A company's careers site is `https://<name>.zohorecruit.com` (also `.in` and `.eu`;
  the same name can exist on more than one), so our slug is the **whole host**.
- robots.txt allows `/jobs`, `/jobs/*`, `/careers`, `/forms/*` and a few portal paths,
  then (after a blank line) `Disallow: /`. Python's `urllib.robotparser` ends the group
  at the blank line and so allowed everything; RFC 9309 does not, which is why
  `pipeline/robots.py` exists. Under the RFC the JSON API the page itself calls,
  `/recruit/v2/public/Job_Openings`, is **disallowed**, so we don't use it.
  `/recruit/downloadrssfeed` and `/recruit/sitemapfeed` answer with a login page.
- `GET /jobs/Careers` (about 1.7 MB, mostly script, no ETag) carries every published
  job as JSON in `<input type="hidden" value="[...]" id="jobs">` (entity-escaped).
  Fields: `id`, `Posting_Title`, `Job_Opening_Name`, `City`, `State`, `Country`,
  `Job_Type` ("Full time", "Internship", "Contract"), `Remote_Job` (bool),
  `Date_Opened` (`"2026-06-19"`; missing on some sites, e.g. cheq), `Job_Description`
  (HTML), `Work_Experience`, `Industry`, `Currency`, `Publish`.
- `Date_Opened` is the day the recruiter opened the position, which can be before the
  day it went on the careers site. That can only make a new job look older (a missed
  "fresh" tag), never make an old one look new, so we use it as the posted date.
- `<input ... id="meta">` has `org_info.company_name` and `org_info.website`.
- Job page: `https://<host>/jobs/Careers/<id>/<Title-With-Dashes>?source=CareerSite`.
- Unknown name: 200 with a small error page that has no `jobs` input.
- **Application form** (read live 2026-12-24, cheq): same address, drawn after pressing a button each company names itself.
  Fields are `.crc-form-row.crc-rec-form_<id>` with a label and an `<input>` that has no useful name; menus are
  `crux-picklist-component`; the phone's country is a menu (`.flag-drop-code`); the resume box is inside the `<form>`, a
  second "autofill" box above it is not. A picture captcha is on the form. Browsers may not read the job list (no CORS).
- Catalog check of 2026-12-24: 4,617 boards asked, one a second (about 2 hours). 2,863 had no job
  open to India, 814 none for our readers, 468 were empty, 283 gone, 11 already listed, 178 fit (176 added,
  two were listed already). Most of these boards give no posting date.

## SmartRecruiters (skipped: robots.txt)

Checked 2026-12-22. The public Posting API works without a key
(`GET api.smartrecruiters.com/v1/companies/<Company>/postings`; BoschGroup 4,965 jobs,
Equinox 776), but `api.smartrecruiters.com/robots.txt` says:

```
User-agent: LinkedInBot
Allow: /v1/companies/
User-agent: *
Disallow: /
```

Every crawler except LinkedIn's is asked to stay away, so we do not use it. The careers
pages (`careers.smartrecruiters.com/<Company>`) are allowed by robots.txt but list only
the first few jobs in HTML and load the rest from the same API, so reading them would be
a way around the API's robots.txt. If SmartRecruiters ever allows other crawlers, the
fetcher is small: `content[]` with `id`, `name`, `releasedDate` (ISO), `location`,
`typeOfEmployment`, `experienceLevel`, `ref`.

## Workday (skipped: bot check)

Checked 2026-12-22 (NVIDIA `nvidia/wd5/NVIDIAExternalCareerSite`, Salesforce
`salesforce/wd12/External_Career_Site`, Workday `workday/wd5/Workday`).

- The career site calls `POST https://<tenant>.<wdN>.myworkdayjobs.com/wday/cxs/<tenant>/<site>/jobs`
  with `{"appliedFacets": {}, "limit": 20, "offset": 0, "searchText": ""}`. `limit` above 20
  is refused (400), `total` is only on the first page (capped at 2000), jobs come newest
  first with only relative dates ("Posted Today", "Posted 30+ Days Ago"); a job's own
  page adds `startDate` (a day) and the description. Site ids are not case-sensitive. An
  unknown site gives 404. robots.txt allows the site paths.
- **But the hosts sit behind Cloudflare bot management.** Our Python client (httpx, honest
  User-Agent) gets HTTP 429 with a JavaScript challenge page (`window._cf_chl_opt`) on
  every request, robots.txt included, while curl from the same machine is let through.
  Getting past it would mean pretending to be another client, which is getting around a
  bot check. Like Darwinbox, Workday is skipped. Revisit if Workday offers a public feed.

## JSON-LD `JobPosting` (careers pages)

For a company whose website links no supported hiring system, `check` looks at its own
careers page (`/careers`, `/jobs`, or the first careers links on the homepage; same
domain only) for schema.org `JobPosting` objects in `<script type="application/ld+json">`.
They may sit on the careers page itself (often in an `ItemList` or `@graph`) or on each job
page it links to (up to 30 per run; 10 while checking a lead). Such a company gets
`ats: careers_page` and the page address as its slug (`acme.com/careers`).

- Fields used: `title`, `datePosted` (a date or a date-time), `validThrough` (expired
  postings are skipped), `employmentType` (`FULL_TIME`, `INTERN`, `CONTRACTOR`, ...),
  `jobLocation[].address` (`addressLocality`, `addressRegion`, `addressCountry`),
  `jobLocationType` (`TELECOMMUTE` = remote), `applicantLocationRequirements`,
  `description` (HTML), `url`, `identifier`, `baseSalary`.
- The job id is the posting's `identifier` when it has one, else a hash of its address.
- Pages go through the ETag cache, but many sites send no ETag: a careers page with many
  linked job pages costs one request per job page on each check (12-hour schedule).

## What this means for Phase 1

1. Freshness: Greenhouse `first_published`, Ashby `publishedAt`, Lever `createdAt` (least
   reliable). Always record `first_seen_at` ourselves.
2. Fresh jobs are rare: across these 16 boards only 10 jobs were under 24 hours old and
   about 50 under 72 hours. The Today feed needs a company list in the thousands.
3. Bandwidth: Greenhouse list without content, descriptions only for new ids, and ETag
   caching on every call.
4. Job type: title keywords first; ATS fields only as a hint. Match `intern` as a whole
   word: "International" and "Internal" must not count.
5. Treat 404 as "slug dead or moved" (try the Lever EU host first), and a 200 with no jobs
   as "no openings".
