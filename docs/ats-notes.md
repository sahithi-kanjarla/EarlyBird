# ATS notes: Greenhouse, Lever, Ashby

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
- Unknown slug: 302 to `/careers/Content/TenantNotFound.html` ("Invalid Tenant", 200).
- No ETag. A big board is about 1 MB, so the 12-hour schedule matters.

## Darwinbox (skipped)

Checked 2026-12-21 (1mg, noventiq). The page calls `/ms/candidateapi/job/alljobs`, which
answers 422 "not allowed" in a normal browser and a Cloudflare challenge to scripts.
Not usable without getting around a bot check, which we do not do.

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
