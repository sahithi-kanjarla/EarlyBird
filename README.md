# JobScoop

Fresh jobs and internships (posted in the last 24-48 hours), straight from company
careers pages. Work in progress: see `PRD.md` for the plan and phases.

Created by **Sahithi Kanjarla** ([@sahithi-kanjarla](https://github.com/sahithi-kanjarla)).

## Layout

| Path | What |
|---|---|
| `pipeline/` | Python data pipeline (`python -m pipeline`) |
| `web/` | Vite + React + Tailwind web app |
| `data/` | Generated JSON the web app reads |
| `profile.example/` | Example profile; copy to `profile/` (gitignored) |
| `docs/` | Research and ATS notes |

## Run

Needs [uv](https://docs.astral.sh/uv/) and Node 22.

```
uv sync
uv run pytest                               # offline tests
uv run python -m pipeline seed              # find job boards -> data/companies.yaml
uv run python -m pipeline discover          # collect new boards to check (weekly is plenty)
uv run python -m pipeline check             # check 300 of them -> data/companies.yaml
uv run python -m pipeline jobs --fresh 24   # fetch jobs -> data/jobs.json, print fresh ones
uv run python -m pipeline match --top 20    # rank them against profile/profile.yaml
uv run python -m pipeline startups          # hidden startups -> data/startups.json (docs/startups.md)
uv run python -m pipeline opportunities     # programs, hackathons, good first issues -> data/opportunities.json
uv run python -m pipeline news              # 10 tech headlines -> data/news.json

cd web && npm install && npm run dev   # http://localhost:5173
```

To put it online for free, see `docs/deploy.md`.

`jobs` checks busy boards every run and quiet ones every 12 hours; add `--all` to check
everything. Company lists come partly from the career-ops employer registry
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
closing within 14 days is flagged on Today. The Tech news page has ten headlines a day
from TechCrunch, Inc42, YourStory and the Hacker News front page, each with one line from
the publisher (or a short AI line if an LLM is set). Both refresh daily with the startups.
Details: [docs/opportunities-and-news.md](docs/opportunities-and-news.md).

## Your profile

Open **Profile** in the app and import your `profile.yaml` (or fill in the form). It
stays in your browser. Jobs and Today are then ranked for you: hard filters (roles,
places, remote scope, level, dealbreakers, pay floor), a score with reasons and gaps,
a competition estimate and a "Best chances" sort. **Hiring posts** builds LinkedIn and
X searches from your profile and checks pasted posts against careers pages. How it
all works: `docs/matching.md`.
