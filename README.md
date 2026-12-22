# Earlybird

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
uv run python -m pipeline check --no-guess  # same, without guessing missing websites
uv run python -m pipeline jobs --fresh 24   # fetch jobs -> data/jobs.json, print fresh ones
uv run python -m pipeline stats             # companies by system, open/fresh/India/intern jobs

cd web && npm install && npm run dev   # http://localhost:5173
```

To put it online for free, see `docs/deploy.md`.

`jobs` checks busy boards every run and quiet ones every 12 hours; add `--all` to check
everything. Company lists come partly from the career-ops employer registry
(CC BY 4.0, see `THIRD_PARTY.md`).

Optional settings go in `.env` (see `.env.example`). Must-have companies go in the
`watchlist:` section of `profile/profile.yaml` (see `profile.example/`).
