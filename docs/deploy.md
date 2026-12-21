# Putting Earlybird online (free)

## On your laptop

```
uv run python -m pipeline jobs      # fetch jobs into data/jobs.json
cd web
npm install
npm run dev                         # open http://localhost:5173
```

Run the first command again whenever you want fresh jobs, then reload the page.

## GitHub Pages (recommended)

Free for public repositories (Actions minutes are free and unlimited there). No credit card.

1. Create a repository on GitHub and push this project to it.
2. In the repository: **Settings > Pages > Build and deployment > Source: GitHub Actions**.
3. Optional: **Settings > Secrets and variables > Actions > Variables**, add
   `EARLYBIRD_CONTACT` (for example your repo URL). It is added to the User-Agent.
4. **Actions > Fetch jobs and deploy > Run workflow** for the first run. After that it
   runs by itself.

The app is published at `https://<your-user>.github.io/<repo>/`.

### What runs by itself

| Workflow | When | What it does | Time |
|---|---|---|---|
| **Fetch jobs and deploy** (`pages.yml`) | every 3 hours, and on demand | restores the job history, fetches jobs, saves the history, builds `web/`, deploys | about 2 min |
| **Discover companies** (`discover.yml`) | Mondays 02:41 UTC, and on demand | finds new job boards, checks up to 2000, commits new companies to `data/companies.yaml` on main | about 11 min (discover 2, check 9) |
| **CI** (`ci.yml`) | every push and pull request | ruff, pytest, web lint and build | under 1 min |

Times are from real runs with 400 companies. That is roughly 8 x 2 = 16 minutes a day for
jobs plus one discovery run a week. The jobs run grows with the company list (discovery
can add over a thousand companies a week at first), so it has a 2-hour limit and the
discovery run a 5.5-hour one, both under GitHub's 6 hours per job. Check progress is saved
every 200 leads, so a discovery run that hits its limit keeps its work.

### Where the state lives

The job history (`data/state/jobs_state.json.gz`) and the discovery leads
(`data/state/leads.json.gz`) must survive between runs: without the history every job
looks new. They live on a separate **`data` branch**, never on main. The branch holds a
single commit that each run replaces, so the repository does not grow. You can look at it
on GitHub, or download a file from it to inspect or restore it. To start over, delete the
`data` branch.

Only runs on main write anything (Pages, the `data` branch, `data/companies.yaml`). Running
a workflow on any other branch is a dry run, useful to test a change.

### Good to know

- GitHub turns off scheduled workflows in a public repository after 60 days without any
  activity. The weekly discovery commit usually counts as activity; if the schedule ever
  stops, open the Actions tab and turn the workflow back on.
- Scheduled runs can start late (often 5 to 30 minutes) when GitHub is busy.
- New companies from discovery are committed straight to main with a message like
  "Discover: add 12 companies". To undo a week, revert that commit.

What becomes public: the app, the list of companies and the job listings (all already
public on careers pages). Your `profile/` folder and `.env` are never uploaded.

## Vercel (optional)

Vercel's free Hobby plan needs no credit card. It hosts the app; the job data still
comes from GitHub Pages.

1. Deploy to GitHub Pages first (above).
2. On vercel.com: **Add New > Project**, import the repository.
3. Root directory: `web`. Framework: Vite. Build command: `npm run build`.
   Output directory: `dist`.
4. Environment variable: `VITE_JOBS_URL` =
   `https://<your-user>.github.io/<repo>/data/jobs.json`.
5. Deploy.

## Phones

The app works on phone screens: the side menu opens from the menu button. Open the GitHub
Pages URL on your phone and use "Add to Home screen" to keep it one tap away.
