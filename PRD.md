# PRD: JobScoop

A free, open-source job search platform for students and recent grads. It finds **fresh, verified jobs and internships straight from company careers pages**, surfaces **funded startups people can reach out to**, keeps **other paid opportunities** (GSoC, Outreachy, fellowships) and a **short daily tech news** section in view, and helps the user **apply fast** with a resume tailored to each job.

Built first for one person (the owner), then published as a repo anyone can fork and run for free.

---

## 1. Problems we solve

1. **Freshness.** Jobs older than a day already have hundreds of applicants. The user wants roles posted in the last 24 hours, ideally the last 1-2 hours.
2. **Hidden startups.** Many funded startups pay well and hire quietly (only on their own careers page or through a founder's post). They are hard to find.
3. **Missed opportunities.** Job seekers ignore paid programs (GSoC, Outreachy, LFX, fellowships) because nobody puts them in front of them, but these should not distract from full-time applications.
4. **Falling behind on tech.** People out of work lose touch with what is happening in tech. A two-minute daily summary helps.
5. **Slow tailoring.** Rewriting a resume for every job takes too long. The user has many projects across domains and wants the right 2-3 picked and rewritten for each job automatically.
6. **Fake and stale listings.** Job boards are full of fake, duplicate and closed jobs. Everything we show must be genuine and live.

## 2. Principles

- **Fresh:** the default view is the last 24 hours only.
- **Verified:** every item shows where it came from and why it can be trusted.
- **No repeats:** the same job, company or funding round appears once.
- **Free:** runs on free tiers only (GitHub Actions, GitHub Pages or Vercel, free LLM tiers).
- **Personal but general:** everything about the user lives in config files. The code never hardcodes one person.
- **Draft, never act:** the app prepares resumes and emails. The user reviews and sends. One exception, off by default: the Apply Helper's auto mode (Phase 12), which the user turns on.

## 3. Sections of the app

| Tab | What it shows |
|---|---|
| **Today** | Home dashboard: top fresh matches, hidden startups, opportunities closing soon, today's tech headlines |
| **Jobs** | Full-time roles **and internships in the same tab**, with a type filter (All / Full-time / Internship / New grad) |
| **Startups** | Recently funded startups: funding, team size, what they do, open roles, founders' public profiles |
| **Opportunities** | Paid programs, fellowships, open source, hackathons, with deadlines |
| **Tech news** | 8-10 headlines a day with one-line summaries and links |
| **Tracker** | Saved / applied / interview / offer / rejected |
| **Profile** | Preferences, skills, project bank, resume template |

## 4. Architecture

```
GitHub Actions (scheduled, free)
  ├─ jobs pipeline        every 1-3h   → data/jobs.json
  ├─ startups pipeline    daily        → data/startups.json
  ├─ news pipeline        every 3-6h   → data/news.json
  ├─ opportunities        daily        → data/opportunities.json
  └─ discovery            weekly       → data/companies.yaml (new companies)
          │  commits compressed JSON to the repo
          ▼
Static web app (web/, Vite + React) on GitHub Pages or Vercel
  - reads data/*.json
  - filtering, matching and profile all run in the browser
  - AI features (tailor, cover letter, email) use the user's own key, stored only in their browser

Local mode (the owner's laptop)
  - same pipeline runnable from the CLI
  - optional small local API (FastAPI) for resume tailoring + LaTeX compile
```

- **Storage:** JSON files in the repo (gzipped when large). No database until we truly need one.
- **AI:** one OpenAI-compatible client (`pipeline/llm.py`). Provider, model and key come from config. Support a fallback chain (for example a primary free provider, then a second free provider). The choice of provider is decided later, so keep it swappable.
- **Matching:** a small embedding model in the browser (for example `all-MiniLM-L6-v2` via transformers.js), plus rule-based scoring.

## 5. Data model (normalize everything into these)

**Company**: `id` (= website domain, e.g. `stripe.com`), `name`, `aliases[]`, `website`, `careers_url`, `ats` (`greenhouse`/`lever`/`ashby`/`workday`/`keka`/...), `ats_slug`, `type` (`product`/`service`/`unknown`), `stage`, `team_size`, `location`, `sources[]`, `first_seen_at`.

**Job**: `id` (= `ats:slug:job_id`), `company_id`, `title`, `type` (`full_time`/`internship`/`new_grad`/`contract`), `level`, `locations[]`, `remote` (`remote`/`hybrid`/`onsite`) + `remote_scope` (`global`/`india`/`us_only`/`unknown`), `department`, `description`, `apply_url`, `posted_at` (from the ATS, if any), `first_seen_at`, `last_seen_at`, `closed_at`, `is_repost`, `verified`, `verify_reasons[]`, `salary` (if stated), `source`.

**FundingEvent**: `id` (= `company_id:round:YYYY-MM`), `company_id`, `round`, `amount`, `currency`, `investors[]`, `announced_at`, `sources[]` (all articles/filings), `verification` (`verified`/`likely`/`unconfirmed`).

**Opportunity**: `id`, `name`, `org`, `kind` (`program`/`fellowship`/`open_source`/`hackathon`), `paid`, `stipend`, `eligibility`, `opens_at`, `deadline`, `url`, `tags[]`.

**NewsItem**: `id`, `title`, `source`, `url`, `published_at`, `summary` (one line), `tags[]`.

## 6. Core logic

### 6.1 Freshness ("last 24 hours")
- Use the ATS date when the ATS gives one and it is reliable. Field names differ by ATS. Verify each against live data. Known caution: Greenhouse's `updated_at` changes on edits, so prefer a true publish date if available.
- Always record our own `first_seen_at` the first time we see a job ID.
- A job is **fresh** if `first_seen_at` is within 24h AND (`posted_at` is missing OR within 24h).
- First run: every job looks new, so on the very first run trust only ATS dates.
- Show "posted Xh ago". Default view: 24h. Toggles: 48h, 7 days, and (since 2026-12-22, the owner wants every good job shown) 30 days. Older jobs never appear in the default feed.

### 6.2 Closing
- A job missing from its feed on the next run gets `closed_at` and disappears from the feed.
- Before showing in alerts, re-check it is still live.

### 6.3 No repeats
- Same source: ID `ats:slug:job_id`.
- Cross-source (ATS feed vs careers page data): match on company domain + normalized title + location, keep one.
- One job in many cities: merge into one item with `locations[]`.
- Reposts: same company + same normalized title within 30 days = repost. Keep the original `first_seen_at`, set `is_repost`.
- Companies: ID is the website domain. Keep an aliases list.
- Funding: ID `company:round:month`. Many articles about one round become one event with many sources.

### 6.4 Verification
- **Job is verified** when: it comes from the company's own ATS or careers site, the ATS account is linked from the company's website, the apply URL resolves to the company domain or its ATS, and it was live at the last check.
- **Scam flags:** asks for fees or deposits, only Gmail/WhatsApp/Telegram contact, apply link to an unrelated site, unrealistic pay for vague work.
- **Funding verification:** `verified` = official filing (SEC Form D), company's own announcement, or investor portfolio page. `likely` = 2+ independent news sources. `unconfirmed` = one source (hidden unless the user asks).

### 6.5 Classification
- Type from title + description keywords: internship ("intern", "internship", "co-op", "summer 20XX"), new grad ("new grad", "graduate", "entry level", "fresher", "0-1 years", "university"). LLM only for unclear cases, batched and cached.
- Company type product vs service: rules first (keyword lists, a curated list of known service/outsourcing firms), LLM on the company homepage only when unclear, cached forever.

### 6.6 Matching (per user, in the browser)
1. **Hard filters:** location, remote scope rules, job type, level, dealbreakers (for example service companies), pay floor when salary is stated.
2. **Score 0-100** from weighted parts: skills overlap, semantic similarity (embeddings), level fit, role fit, freshness, company signal (recently funded, verified). Weights live in config.
3. **Explain:** show matched skills, gaps and why ("Matches: Python, FastAPI · Gap: Docker · Posted 2h ago · Seed-funded").
4. **Learn:** saving and dismissing nudge weights for similar items.
5. Optional deep check on the top 10-20 only, with the user's AI key: fit reasons, gaps, what to highlight.

### 6.7 Hidden startup score
Configurable. Default signals: raised under about $5M or seed stage, team under about 15-25, little press coverage, no posts on big job boards, recent activity (launches, posts). Push down famous or heavily hyped startups.

## 7. Data sources (all free)

**Jobs (careers pages):**
- Public ATS feeds: Greenhouse, Lever, Ashby, SmartRecruiters, Workable, Recruitee. Then Workday, Keka, Darwinbox, Zoho Recruit, Teamtailor, Personio. Verify each endpoint live before coding.
- `JobPosting` structured data (JSON-LD) on any careers page.
- Last resort for pages with nothing above: Crawl4AI or Firecrawl Local, run locally.

**Company discovery:** yc-oss API (hiring companies), the career-ops employer registry (CC BY 4.0), Hacker News "Who is hiring?" threads (board and company links only), Common Crawl index (pages under ATS domains reveal company slugs), crt.sh certificate search (subdomain-based ATS like `*.keka.com`, `*.darwinbox.in`, `*.myworkdayjobs.com`), official free job board APIs used only to discover new companies, user submissions.

**Startups / funding:** funding news RSS (TechCrunch, Crunchbase News, Inc42, Entrackr, YourStory), Google News RSS search queries ("raises seed", "Series A" + region), SEC EDGAR Form D filings, accelerator and VC portfolio pages (YC, Techstars, Antler, Peak XV/Surge, Accel, Lightspeed, Elevation, Sequoia, a16z), regional incubators (for the owner: **T-Hub, T-Works**, WE Hub, IIIT-H incubator; make the list configurable per user), Product Hunt API, company blogs/press pages. A free LLM extracts company, round, amount, investors and date from news, batched and cached. Founders: public names and profile links from YC pages and company team pages only. Never build a database of personal emails.

**Opportunities:** GSoC, Outreachy, LFX, MLH Fellowship and similar program pages; seed data from the GitHub program lists; GitHub API for "good first issue"; hackathon listings (Devfolio, Unstop, MLH).

**Tech news:** RSS (TechCrunch, Inc42, The Verge, etc.) + Hacker News API.

**Founder hiring posts (later, optional):** Hacker News "Who is hiring?" via the free HN search API, Reddit API (free key), user-submitted posts (verified once the role appears on the careers page). No LinkedIn scraping.

## 8. Resume tailoring

The owner has many projects across domains. Resume tailoring must:
- Use a **project bank** (`profile/projects.yaml`): every project with title, dates, links, tech, domain tags, and raw bullet facts with real numbers.
- Use a **LaTeX template** (`profile/resume-template.tex`): the owner's real resume format. Keep the preamble, packages, margins and macros exactly. Only change section content.
- For each job: read the JD, list the 4-6 things it cares most about, pick the 2-3 best-fit projects (4 only if clearly relevant and there's room), rewrite bullets with the JD's honest wording and keywords, order skills JD-first and spelled as the JD spells them, write a fresh 1-2 line summary.
- **One page, always.** If it overflows, cut the weakest bullet. Never shrink fonts, margins or spacing.
- **Facts only from the profile.** Never invent skills, numbers or experience.
- Output: `.tex` + compiled PDF (use a lightweight LaTeX engine such as Tectonic locally; on the public site offer "Download .tex" and "Open in Overleaf"). Also a 3-line note: projects chosen and why, keywords covered, must-haves the user doesn't meet.
- Escape LaTeX special characters. Check the PDF is one page.
- Writing rules are configurable per user in `profile/writing-rules.md` (for example the owner's rule: no em dashes or en dashes in anything she sends).

Also generate, from the same inputs: a short **cover letter** and a **cold email / LinkedIn note** to a founder or hiring manager, with one real hook about the company (looked up, dated) and no invented facts.

## 9. Profile and preferences (`profile/profile.yaml`)

Example fields: name, grad year, degree, locations, remote rules (e.g. "US remote" usually means US-only; prefer "worldwide"/"India"), roles (primary / also fine), dealbreakers, company type (product only), stage preference, company size, pay floor, skills (with honest levels), types wanted (full-time, internship), regional incubators to track, writing rules. `profile.example/` holds a filled-in fake example for people who fork.

## 10. Reference repos (study for ideas; respect licenses)

- `feashliaa/job-board-aggregator` (MIT): closest architecture: multithreaded Python ETL over many ATS platforms, GitHub Actions refresh, gzip JSON, client-side search. Study its company list and fetchers.
- `SimplifyJobs/Summer2027-Internships` and `SimplifyJobs/New-Grad-Positions`: listings.json + GitHub Actions + contribution-by-issue model.
- `yc-oss/api`: free YC company data.
- `AienTech/dossier` (**AGPL: ideas only, do not copy code**): profile → tailored resume and cover letter → application tracking; AI drafts use only profile facts and show gaps; daily agent that drafts but never sends; pluggable LLM providers.
- `srbhr/Resume-Matcher` (Apache-2.0): resume vs JD scoring and keyword gaps.
- `santifer/career-ops`: ideas for a personal AI job search workflow.
- `speedyapply/JobSpy`: look at its data schema only. Its job board scraping is the opposite of our approach.
- `yashisrani/List-of-OpenSource-Programs`, `deepanshu1422/List-Of-Open-Source-Internships-Programs`, `cncf/mentoring`: seed data for Opportunities.
- Crawl4AI (Apache-2.0) and Firecrawl Local: fallback page extraction.

## 11. Phases (build in this order, stop after each)

> **Order change (agreed 2026-12-21):** company discovery from Phase 4 (Keka fetcher,
> discovery and checking of new companies, the checking schedule) was moved up to run
> right after Phase 2, before Phase 3. The rest of Phase 4 (more ATS fetchers, scheduled
> GitHub runs) stays where it is. Darwinbox is skipped for now: its job lists sit behind
> a bot check and answer "not allowed" even in a normal browser.

### Phase 0: Research and scaffold
- Read the reference repos above (README, structure, how data flows). Write `docs/research.md`: what to learn from each, what to avoid.
- Call live endpoints for Greenhouse, Lever and Ashby with 2-3 real companies each. Record exact field names, date fields and quirks in `docs/ats-notes.md`. Save responses as test fixtures.
- Scaffold the repo: `pipeline/`, `web/`, `data/`, `profile.example/`, `docs/`, `.github/workflows/`, `.env.example`, `.gitignore`, `THIRD_PARTY.md`, and the data model as typed classes.
- **Done when:** research notes exist, fixtures recorded, empty skeleton runs, plan for Phase 1 approved.

### Phase 1: Fresh jobs pipeline (core)
- Fetchers for Greenhouse, Lever, Ashby, with concurrency, rate limiting, retries and caching.
- Normalize into `Job` and `Company`. State tracking: `first_seen_at`, `last_seen_at`, `closed_at`, repost detection, cross-source dedupe.
- Freshness logic (6.1), closing (6.2), classification of job type (6.5), basic verification (6.4).
- Seed company list: YC hiring companies + a curated starter list (include Hyderabad/Indian startups) in `data/companies.yaml`.
- CLI: `python -m pipeline jobs` → `data/jobs.json`; `python -m pipeline jobs --fresh 24` prints fresh jobs.
- **Done when:** tests pass offline, a real run shows fresh jobs with correct "posted Xh ago", reruns create no duplicates, a removed job gets closed.

### Phase 2: Web app v1 (Today + Jobs)
- Vite + React + Tailwind app reading `data/jobs.json`.
- **Jobs** tab: cards (role, company, location, remote, "Xh ago", type badge, ✅ verified, Apply link), filters (type incl. internship, location, remote, 24h/48h), search, hide/save (stored in localStorage).
- **Today** tab: top fresh jobs (placeholders for other sections).
- Clean, simple, fast, mobile-friendly. Deploy instructions for GitHub Pages and Vercel.
- **Done when:** runs locally, deploys, works on a phone screen.

### Phase 3: Profile, preferences and matching
- `profile.yaml` loader (pipeline side for filtering in local mode; browser side via a Profile form saved in localStorage).
- Hard filters, scoring, explanations and learning from save/dismiss (6.6). Product vs service classification (6.5).
- Jobs and Today sorted by match, with a "Show all" toggle.
- **Done when:** the owner's profile produces a sensible ranked list with reasons and gaps.

### Phase 4: More ATS, discovery and scheduling
- Fetchers: SmartRecruiters, Workable, Recruitee, then Workday, Keka, Darwinbox, Zoho Recruit (verify each live). JSON-LD fallback. Crawl4AI fallback for the rest.
- ATS detection from a careers URL. Discovery scripts (Common Crawl, crt.sh, yc-oss) that propose new companies.
- GitHub Actions: jobs every 1-3h (top companies hourly), discovery weekly. Commit data only when changed.
- **Done when:** scheduled runs work on GitHub, company list grows automatically, full run time is reported.

### Phase 5: Startups section
- Funding sources (section 7), LLM extraction with batching, caching and fallback, dedupe by domain, verification levels, hidden score (6.7).
- Link each startup to its open jobs (detect its ATS). Founders' public profiles.
- **Startups** tab: funding, stage, team, what they do, open roles, founders, verification badge, filters (region, stage, "hidden only").
- **Done when:** the tab shows real, deduplicated funded startups from multiple sources, including the configured regional incubators.

### Phase 6: Opportunities and Tech news
- Opportunities: curated `data/opportunities.yaml` + page checks for dates, "closing soon" logic, matching by tags. Small "Closing soon" strip on Today; full list in its own tab.
- Tech news: RSS + HN, dedupe, one-line summaries (LLM, batched), 8-10 items on Today and a Tech news tab.
- **Done when:** both sections update on schedule and stay small and calm on the Today page.

### Phase 7: Resume tailoring, cover letter, outreach
- Project bank + LaTeX template + writing rules (section 8). Local API endpoint + "Tailor" button on job cards (local mode), BYOK in the browser (public mode).
- Tectonic compile, one-page check, gaps note. Download .tex/PDF, "Open in Overleaf".
- Cover letter and cold email/LinkedIn note drafts.
- **Done when:** for two very different JDs (e.g. web dev vs AI engineer), the resume picks different projects, stays one page, invents nothing, and lists gaps.

### Phase 8: Tracker and alerts
- Tracker tab: saved → applied → screening → interview → offer / rejected; one-click "Applied?" after clicking Apply; follow-up reminders after N days with a draft.
- Instant alerts for strong fresh matches (free Telegram bot and/or browser notifications).
- **Done when:** the owner gets an alert within about an hour of a strong match being posted.

### Phase 9 (later): Email-based tracking
- Google Apps Script in the user's own Gmail, time-driven every 2-3h: detect ATS emails (applied, screening, assessment, interview, rejection, offer), update the tracker, show dashboard notifications. Setup guide for forkers.

### Phase 10 (later): Warm intros
- Optional Happenstance integration ("Who do I know here?") on shortlisted companies, each user with their own account and free credits. Check its current API and limits first.

### Phase 11: Open-source release
- README with screenshots, "Fork and run in 10 minutes" guide, `profile.example/`, config docs, CONTRIBUTING (add companies/programs via issue templates), license (MIT unless an AGPL dependency forces otherwise), `THIRD_PARTY.md`.

### Phase 12: Apply Helper (agreed 2026-12-23, may be built before Phase 11)
- A Chrome extension that fills application forms from the user's profile. Two modes: **helper** (default), where the user checks the form and presses Submit, and **auto** (agreed 2026-12-24, off until the user turns it on), where the extension submits under strict rules. Helper first, then auto. Plan and steps: `docs/apply-helper.md`. One step at a time.
- **Tailor and apply** (agreed 2026-12-24): a one-page PDF resume per job made in the browser, reviewed by the user, attached by the helper to that job only, and a copy of what was sent kept in the Tracker.
- **Apply to a group** (built 2026-12-24): the user ticks jobs, looks at the resumes, and chooses in the helper's own window who presses Submit: the user (default) or the helper (off until turned on).
- Also built: Keka and Zoho Recruit forms, resumes without applying, the user's own resume rules, and removing old PDFs after notice.
- **Done when (step 1):** it fills real Greenhouse, Lever and Ashby forms, marks what needs checking, invents nothing and never submits.

## 12. Non-goals
- No mass auto-apply bots. Auto mode (Phase 12) submits only jobs the user picked, with answers the user saved, under a daily limit. No sending email on the user's behalf without review.
- No scraping LinkedIn, Naukri, Indeed or any logged-in site.
- No storing other people's personal emails.
- No paid infrastructure.

## 13. Success criteria
- Most jobs on Today were posted under 24h ago; a meaningful share under 3h.
- Zero duplicate jobs or companies in the feed; closed jobs disappear within one run.
- Every item shows its source and verification status.
- The owner uses it daily instead of job boards and tailors a resume in under a minute.
- Someone else can fork it and get their own working copy for free.
