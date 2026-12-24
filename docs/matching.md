# Matching, competition and hiring posts (Phase 3)

Everything here runs without AI. The browser does the ranking (`web/src/lib/match.ts`);
the pipeline has the same rules for local mode (`pipeline/match.py`,
`python -m pipeline match`). Both read `data/match_rules.json`, and the cases in
`pipeline/tests/fixtures/match_cases.json` run in both test suites so they cannot drift.

## Profile

`profile/profile.yaml` (gitignored) or the Profile page (saved in localStorage). The
page imports and exports the same YAML. Shape: see `profile.example/profile.yaml`.
Lists may be written as one string; pay can be `7 LPA`, `INR 700000`, `$60k`,
`{amount, currency, interval}`. Unknown top-level keys are ignored and reported.

## What the pipeline adds to `data/jobs.json`

Per job (from title, team and the description snippet the fetcher keeps):
`skills` (names from `match_rules.json`), `domains` (ai, document_ai, data_tools,
devtools, insurtech, fintech, ...), `exp_min` (years asked, from the first requirement; 0 when it welcomes
freshers or is a new grad / intern role; missing when the post is silent).

Also `seasoned` (the post asks for an experienced person but gives no number) and `mba`. A
line of its own such as "Experience: 3-6 years" beats years mentioned elsewhere in the post.

Per company: `type` (`product` / `service` / `unknown`) and `type_reason`, `domains`,
`open_roles` (all its open jobs, not only fresh ones), `stage`, `team_size`, `location`,
`yc` batch, `famous`.

Product vs service (PRD 6.5): the hand-checked lists in `data/company_signals.yaml`
first, then keyword signals in the company name and its posts ("our clients",
"offshore", "staff augmentation" vs "our platform", "SaaS", "backed by", YC). Two
agreeing signals are needed; mixed or weak signals stay `unknown`, and unknown
companies are never filtered out.

`data/companies_index.json` lists every company we check as `[domain, name, ats, slug]`;
the app loads it only to look up a company named in a pasted post.

## Hard filters (in this order)

1. Job type not in `types_wanted` (unknown types pass).
2. Title hits a `dealbreakers.role_keywords` entry. "customer support", "no-growth
   roles" and "roles AI will soon automate" expand to title patterns
   (`dealbreaker_expansions`); other keywords match as words.
3. Service company, when `product_only` or `dealbreakers.company_type` asks.
4. Fresher (no `experience` beyond internships): senior / staff / director titles,
   "III", "IV", "L4" or "Snr." titles, and posts asking 3+ years are out. "II" titles and
   posts asking for an "experienced" or "seasoned" person get a gap and lose 13 points. A
   post for MBAs is out unless your degree says MBA.
5. Title is none of your roles (when you listed roles). Role phrases map to role
   families (`roles` in the rules); "Product Manager, AI" is a PM role, not an AI role.
   Sales, support, teaching, managing engineers, developer relations, test, hardware and
   Salesforce or SAP work are families of their own, so "Software Engineer" never means them.
   Other lines of work have families too: marketing, writing, video, design, HR (also recruiting),
   finance, legal, strategy, operations, customer success, mechanical, electrical and civil. They
   come last in the list, so "Software Engineer, Finance" stays a software job. A role no family
   knows is matched by its own words.
6. `experience_required_for` roles that ask 1+ years; `only_if_fresher_friendly` roles
   that do not say freshers are welcome.
   Someone who lists only "Remote" sees no office jobs.
7. Location: remote jobs by scope (`remote.reject` / `accept`). A remote job limited to
   a region in its title or location (EMEA, Europe, UK, Canada...) is out. Remote with
   no stated scope is kept with a gap; if the company is known to be in India or the
   US, the gap says so. Office jobs must be in a preferred place; elsewhere in a
   relocate area (for example India) is kept unless stated pay is under
   `relocate_if_pay_at_least`.
8. Stated pay under `pay_floor` (converted with the rough rates in `fx_to_inr`).

## Score (0-100)

| Part | Points |
|---|---|
| Role: primary / also fine / fresher-only | 35 / 22 / 18 |
| Skills the post mentions that you have (3 or more = full) | up to 25 (10 when the post names none) |
| A skill of yours the rules don't know, named in the title | counts like the others |
| Title built around a tool you don't list ("PHP Developer") | -15 |
| Level: fresher-friendly / junior title only / 1 year / silent / 2 years | 10 / 8 / 7 / 5 / 2 |
| A manager or lead title that gives no years, for a fresher whose role is not a manager's | -13 |
| Place: preferred remote scope (first, second) / preferred city / India-based remote / other | 10, 9 / 8 / 7 / 2-5 |
| Domain in `best_fit_domains` | 10 |
| Freshness: under 6h / 24h / 48h | 5 / 4 / 2 |
| Company: stage in `stage_preference` +3, product +1, verified +1, watchlist +5, famous and you push down big names -8 | |
| Pay at or above `pay_great` | +5 |
| Learned from saved jobs (browser only) | -8 to +8 |
| Reasons you gave under "Not for me" (browser only) | -30 to 0 |

Reasons list what scored ("Backend Engineer role · matches Python, SQL · remote, india
· early stage"); gaps list what is missing or unknown ("gap: Kafka", "asks 2+ years",
"remote, but from where is not stated").

Learning: saving a job adds 1 to its company, role family and domains (each capped at 5). A
job's nudge is the sum, company counted twice, capped at 8.

**Not for me** (`web/src/lib/notForMe.ts`) asks why:

| Reason | What it does to other jobs |
|---|---|
| Wrong role | -5 per job of the same narrow role you passed on, at most -15; -20 for the very same title. "Software" alone is too wide to count |
| Not this company | its jobs are out |
| Wrong place | -8 each, at most -16, for office jobs that are only in that city |
| Too senior | -8 each, at most -16, for jobs asking the same years or more, or also level II |
| Pay too low | -15 for jobs that state the same pay or less |
| Just hide it | -3 each, at most -6, for the same company |

The list of jobs is what is kept, so undoing one (the message after a click, or the "not for
you" list on Jobs) takes its effect away exactly. It lives in this browser.

## Hand check of the best matches, 2026-12-23

One fresher's profile (software, AI, data and Founder's Office roles; product companies; India
or remote), on the same day's jobs. I read each posting. A job is good when the role is on the
list, it asks for two years or less (or gives no number and nothing says senior), and the
company sells its own product.

| | Matches in all | Read | Good |
|---|---|---|---|
| Before (7 days of jobs, old rules) | 39 | 39 | 9 |
| After (30 days, new rules) | 98 | top 50 | 37 |

The commonest mistake before was the years: the smallest number in the post was used, so "4+
years of software, 1+ with React" counted as 1. The first requirement counts now. The 13 that
are still wrong: posts that give no years but read as senior, service firms that never say so,
and roles beside the list (DevOps, PHP, operations).

## Company facts

Each job shows what the company does, product or service, stage, funding, investors, team
size and where it hires (`pipeline/company_facts.py`). They come only from the startups list
(investor portfolios, filings, funding news), the company's own job posts, and its open jobs,
and each names its source. What nobody says is shown as "Not known".

## How far back

The feed holds jobs for India from the last 30 days, and ones with no date we first saw in
that time. The site opens on 24 hours; 30 days is a choice at the top of Jobs.

## Competition estimate

Low / medium / high from points, each with a reason. Never an applicant count.

| Signal | Points |
|---|---|
| Posted under 6h / 24h / 1-3 days / older / date unknown | -1 / 0 / +1 / +2 / +1 |
| Famous company | +3 |
| 100+ open roles / 5 or fewer (not famous) | +1 / -1 |
| Team of 50 or fewer / 1000+ (when known) | -1 / +1 |
| YC company with 20+ open roles | +1 |
| Remote worldwide / US-wide or India-wide remote / office-based | +2 / +1 / -1 |
| Intern or new grad role at a big name | +1 |

0 or less is low, 1-2 medium, 3+ high. "Best chances" sorts by match score minus 0 /
12 / 25 for low / medium / high.

## LinkedIn and X helpers

No scraping and no requests to LinkedIn or X from our code.

- Search links open LinkedIn's post search in the user's own browser:
  `https://www.linkedin.com/search/results/content/?datePosted="past-24h"&keywords=...&origin=FACETED_SEARCH&sortBy="date_posted"`,
  the address LinkedIn's own "Posts / Latest / Past 24 hours" filters produce (every space and
  quote encoded). X links use `https://x.com/search?q=...&f=live`. These addresses were not opened
  from the cloud session (by design). LinkedIn's
  [help page](https://www.linkedin.com/help/linkedin/answer/75814) documents quotes, brackets and OR.
- Every role in the profile gets its own row with LinkedIn and X. Above the rows the user picks the
  last 24 hours or the last week, one place or all, and whether to ask only for posts at their
  level. Each place is searched by all its names (Bengaluru, Bangalore), and "Founder's Office"
  also as "Founders Office". There is no cap on roles.
- "Paste a post" reads the pasted text (or a post link: LinkedIn post links carry words
  of the post in their path). It finds job board links (Greenhouse, Lever, Ashby,
  Keka, Workable, SmartRecruiters), company websites, "X is hiring" / "at X" names, X
  handles and the role ("hiring a ... engineer", "Role: ..."). The guesses can be
  edited. The company is looked up by board, domain, then name; its jobs in our feed
  (last 7 days) that fit the role are listed and saved with the post.

## Local mode

```
uv run python -m pipeline match --top 20            # needs data/jobs.json and profile/profile.yaml
uv run python -m pipeline match --why-out --all     # also list and count what was filtered
```
