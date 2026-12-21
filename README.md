# Earlybird

Fresh jobs and internships (posted in the last 24-48 hours), straight from company
careers pages. Work in progress: see `PRD.md` for the plan and phases.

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
uv run python -m pipeline jobs --fresh 24   # fetch jobs -> data/jobs.json, print fresh ones

cd web && npm install && npm run dev   # http://localhost:5173
```

To put it online for free, see `docs/deploy.md`.

Optional settings go in `.env` (see `.env.example`). Must-have companies go in the
`watchlist:` section of `profile/profile.yaml` (see `profile.example/`).
