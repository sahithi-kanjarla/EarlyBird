# JobScoop

Fresh jobs and internships, straight from company careers pages. Free and open source.

**Open it: https://sahithi-kanjarla.github.io/JobScoop/** Nothing to download, no account, no card.

1. On **Profile**, choose your resume PDF (or fill in a short form) and check what was read.
2. Say what jobs you want and where.
3. Open a job and press **Tailor resume** for a one-page resume made only from your own facts.

Your data stays in your browser. Google Drive sync and AI are optional.
[Getting started](docs/getting-started.md) · [Privacy](docs/privacy.md) · [AI and keys](docs/ai-key.md) · [Google sign-in, for the owner](docs/google-sign-in.md)

Created by **Sahithi Kanjarla** ([@sahithi-kanjarla](https://github.com/sahithi-kanjarla)).

## For developers

`PRD.md` has the plan and phases.

### Layout

| Path | What |
|---|---|
| `pipeline/` | Python data pipeline (`python -m pipeline`) |
| `web/` | Vite + React + Tailwind web app |
| `extension/` | Apply Helper, a Chrome extension that fills application forms |
| `data/` | Generated JSON the web app reads |
| `profile.example/` | Example profile; copy to `profile/` (gitignored) |
| `docs/` | Research and ATS notes |

### Run

Needs [uv](https://docs.astral.sh/uv/) and Node 22.

```
uv sync
uv run pytest                               # offline tests
uv run python -m pipeline seed              # find job boards -> data/companies.yaml
uv run python -m pipeline discover          # collect new boards to check (daily is plenty)
uv run python -m pipeline check             # check 300 of them -> data/companies.yaml
uv run python -m pipeline check --no-guess  # same, without guessing missing websites
uv run python -m pipeline jobs --fresh 24   # fetch jobs -> data/jobs.json, print fresh ones
uv run python -m pipeline match --top 20    # rank them against profile/profile.yaml
uv run python -m pipeline startups          # hidden startups -> data/startups.json (docs/startups.md)
uv run python -m pipeline opportunities     # programs, hackathons, good first issues -> data/opportunities.json
uv run python -m pipeline news              # news for job seekers -> data/news.json
uv run python -m pipeline tailor --job <id>  # resume + letters for one job (docs/tailoring.md)
uv run python -m pipeline serve             # local API for the Tailor button
uv run python -m pipeline alerts --dry-run  # strong new matches (Telegram: docs/alerts.md)
uv run python -m pipeline stats             # companies by system, open/fresh/India/intern jobs

cd web && npm install && npm run dev   # http://localhost:5173
```

To put it online for free, see `docs/deploy.md`.

`jobs` checks busy boards every run and quiet ones every 12 hours; add `--all` to check
everything. The feed keeps jobs in India, or remote and open to India; set
`JOBSCOOP_REGION=all` to keep every job. Company lists come partly from the career-ops employer registry
(CC BY 4.0, see `THIRD_PARTY.md`).

Optional settings go in `.env` (see `.env.example`). Must-have companies go in the
`watchlist:` section of `profile/profile.yaml` (see `profile.example/`).

## Hidden startups

The Startups page lists young companies from funding news, SEC Form D filings and
accelerator portfolios, and marks the hidden ones: small, quiet, and with a sign they are
real (a reported round, a filing, open roles). A daily workflow refreshes
`data/startups.json`. No API key or LLM is needed; set `JOBSCOOP_CONTACT` to also read
SEC filings. Sources, rules and weak spots: [docs/startups.md](docs/startups.md).

## Opportunities and tech news

The Opportunities page lists paid programs (GSoC, Outreachy, LFX and more, kept by hand
in `data/opportunities.yaml`), upcoming MLH hackathons, and good first issues in a short
list of known projects. Dates come from each official site, never guessed, and anything
closing within 14 days is shown on the Overview. Open ones come first and closed ones last, and
anything we could not confirm says so. The News page shows today first: hiring, job cuts, new
offices, funding and new tools, each with a plain headline, a short description from the
publisher's own text and why it matters. Opportunities refresh twice a day, news every 3 hours.
Details: [docs/opportunities-and-news.md](docs/opportunities-and-news.md).

## Tracker and alerts

The **Tracker** tab follows each job from Saved to Applied, Screening, Interview and
Offer. After you click Apply, it asks "Did you apply?", and after 7 quiet days it reminds
you to follow up, with a short draft. For alerts, the hourly GitHub run sends a
**Telegram** message for strong new matches once you add a bot token, a chat id and your
profile as repository secrets. The site can also show browser notifications while it's
open. Setup: [docs/alerts.md](docs/alerts.md).

**Gmail tracking (optional):** a small Google Apps Script that you paste into your own
Google account reads hiring emails every 2 hours: applied, screening, assessment,
interview, rejected, offer. Your Tracker cards move by themselves, and anything unclear
waits in "From your inbox" for you. It keeps no email text. Setup:
[docs/gmail.md](docs/gmail.md).

## Resume tailoring

On the site: Profile, choose your resume PDF or fill in the form. No AI needed.

On your own computer: put your project bank (`profile/projects.yaml`), your LaTeX resume
(`profile/resume-template.tex`) and your writing rules in `profile/` (gitignored; see
`profile.example/`). For any job, JobScoop picks the 2-3 projects that fit best, orders
bullets and skills by what the job asks for (spelled its way), makes it exactly one well
used page from your own material, and lists the must-haves you don't meet. It writes a cover
letter, cold email and LinkedIn note from the same facts. It never invents: an AI (if
set) may reword lines, and any line with a new number, skill or tool is thrown away.
Details: [docs/tailoring.md](docs/tailoring.md).

## Apply Helper

A Chrome extension that fills Greenhouse, Lever and Ashby application forms from your own
details and resume. It never guesses and never submits: you check the form and press Submit.
Install guide: [docs/apply-helper.md](docs/apply-helper.md).

## Your profile

Open **Profile** in the app and answer five questions, or import your `profile.yaml`. It
stays in your browser, and in your own Google Drive if you turn that on. Jobs and the Overview are then ranked for you: hard filters (roles,
places, remote scope, level, dealbreakers, pay floor), a score with reasons and gaps,
a competition estimate and a "Best chances" sort. **Hiring posts** builds LinkedIn and
X searches from your profile and checks pasted posts against careers pages. How it
all works: `docs/matching.md`.
