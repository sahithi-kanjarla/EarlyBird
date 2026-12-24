# Putting JobScoop online (free)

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
   `JOBSCOOP_CONTACT` (for example your repo URL). It is added to the User-Agent.
   Also optional: `JOBSCOOP_REGION` = `all` to show jobs from everywhere (default: jobs in
   India, or remote and open to India).
4. **Actions > Fetch jobs and deploy > Run workflow** for the first run. After that it
   runs by itself.

The app is published at `https://<your-user>.github.io/<repo>/`.

### What runs by itself

| Workflow | When | What it does | Time |
|---|---|---|---|
| **Fetch jobs and deploy** (`pages.yml`), fetch | when a run starts and the last full fetch is over 50 min old | restores the job history, fetches jobs, sends alerts, saves the history, builds `web/`, deploys | 15-24 min |
| **Fetch jobs and deploy** (`pages.yml`), quick | a run less than 50 min after a full fetch and over 20 min after any fetch | checks only the boards that posted a job for India in the last 14 days, then saves, builds and deploys | 2-12 min |
| **Fetch jobs and deploy** (`pages.yml`), rebuild | every push to main, and a run within 20 min of the last fetch | builds and deploys from the saved job history, no fetching | 1-2 min |
| **Daily startups** (`daily.yml`) | asked for 01:23 UTC | `startups.json` | 2-3 min |
| **Opportunities** (`opportunities.yml`) | asked for twice a day | `opportunities.json` | 1 min |
| **Tech news** (`news.yml`) | asked for every 3 hours | `news.json` | 1 min |
| **Hiring posts** (`posts.yml`) | asked for every hour | `posts.json` | 1 min |
| **Company logos** (`logos.yml`) | asked for every 6 hours | `logos.json` | 1-3 min |
| **Discover companies** (`discover.yml`) | asked for 02:41 UTC, and on demand | finds new job boards, checks up to 1500, commits new companies to `data/companies.yaml` on main | 45-60 min |
| **CI** (`ci.yml`) | every push and pull request | ruff, pytest, web lint and build | under 1 min |

The data workflows save to the `data` branch, each its own files, and each starts `pages.yml`
when it ends. "Asked for" is not when GitHub starts it: see "How fresh the data really is".

Newest full run, 2026-12-24 with **10,425 companies** (a test run on a branch): 4,829 boards were due and
read in 15 min, 73 gave an error (the 10 the log names were all on Gem, which was down). It gave 18,191 jobs from 1,731
companies; the last run on main before it gave 15,109 from 1,503.

Real numbers from runs on 2026-12-22 with **7,316 companies** (3,300 Ashby, 2,906
Greenhouse, 918 Lever, 158 Recruitee, 28 careers pages, 6 Workable):

- **First fetch of every board** (no job history, so every job is new): 1,536 s, about
  26 min. Before the change below it took 2,790 s (47 min). Then the time per system,
  summed over the 8 workers, was Greenhouse 19,716 s, Lever 1,423 s, Ashby 782 s,
  Recruitee 170 s, careers pages 121 s and Workable 3 s. Greenhouse was slow because
  every request goes to one host paced at 4 a second, and small boards fetched each new
  job's description on its own. They now use one `?content=true` call when at least half
  the board is new, which brought Greenhouse down to 7,791 s.
- **Warm run of every board** (`jobs --all` right after, jobs known): 1,069 s, about
  18 min. That is close to Lever's floor: its robots.txt asks for 1 s between requests,
  and there are 918 Lever boards.
- **A scheduled run** checks only part of the list: boards with a new job in the last 7
  days (3,087 of 7,316) every hour, and each quiet board once every 12 hours, in its own
  hourly slot (a twelfth of them per run). That is about 3,440 boards per run, so an
  hourly run should take roughly half the warm full run: an estimate, since no hourly
  run on main has used the 7,316-company list yet.
- **2026-12-23, with 10,175 companies** (dry runs on a branch): a normal fetch checked 5,250
  boards in 1,113 s, about 19 min, all 1,091 new boards among them, against 844 s and
  868 s for main's two runs that evening (9,084 companies). Later runs should be a little
  shorter, because most boards are then known.
- **Reading every board twice in a row** (`warm_pass`) now takes 81 min, 75 of them waiting for
  Workable: it starts refusing (429) after some 500 requests in half an hour from one address.
  Normal runs ask it fewer than 400 boards and got no refusals. A run now stops asking Workable
  after 10 refusals, and a 429 does not count as a missed board.
- **Discovery** with the larger lead list: discover took 1.5 min (22,135 leads, 17,815 to
  check). Checking runs at about 2,400 leads an hour, so 2,000 took
  about 50 minutes with 16 workers (40 now). A one-off check of all 17,815 hit the 4.5-hour step limit at 10,800
  and added 3,016 companies; the rest are checked by the daily runs.

The repository is public, so Actions minutes are free and unlimited; the limits that
matter are GitHub's 6 hours per job and runs overlapping. The jobs run has a 2-hour
limit, and the discovery run a 5.5-hour one. If an hourly run takes longer than an hour,
the next one waits for it (one queue for main; branch runs have their own queue and never
hold up main). Check progress is saved every 200 leads, so a discovery run that hits its
limit keeps its work.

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
  activity. The daily discovery commit usually counts as activity; if the schedule ever
  stops, open the Actions tab and turn the workflow back on.
- Scheduled runs start late or never when GitHub is busy: see "How fresh the data
  really is" below.
- New companies from discovery are committed straight to main with a message like
  "Discover: add 12 companies". To undo one, revert that commit.

### How fresh the data really is

Measured from the run history of 2026-12-21 to 2026-12-24:

- **GitHub starts 3 to 5 scheduled runs of a workflow a day, however many are asked for.**
  `pages.yml` asked for 96 a day and got 10 in three days. Workflows that ask for one to four a
  day get nearly all of them, but hours late: the daily ones asked for 01:23 and 02:41 UTC
  started between 07:25 and 09:23.
- **Full fetches were 1.8 hours apart in the middle, 6.7 hours at worst**, with 4 of 22 gaps over
  3 hours. Many of those fetches came from pushes and runs started by hand, so on a quiet day expect
  a full fetch every 2 to 5 hours, not every hour.
- **Cancelled runs are mostly normal**: 12 of 16 were waiting runs replaced by a newer one.

GitHub's documentation says scheduled runs can be delayed or dropped at busy times. The
workflows live with that and do not try to get round it:

- every data workflow starts `pages.yml` when it ends, and their times are spread over the day, so
  any one of them being started brings a fetch when a fetch is due;
- a run soon after another fetch only rebuilds, so several ending together do not ask the same
  companies again;
- every push to main deploys, and is followed by a fetch when the data is over 50 minutes old;
- a failed fetch builds the site from the last good job list and says so on the run. A board that
  suddenly says "no jobs" is asked again before its jobs are closed. A board that fails 5 times in a
  row is asked once a day, and after 3 days without an answer its jobs are taken off;
- each run warns (a yellow note in the Actions tab) about data that is too old: jobs 8 hours, posts 12,
  news 14, opportunities 36, startups 48. The same times are in `jobs.json` as `data_status`.

For steady hourly updates, start the workflow from outside
GitHub. All of these are free and need no credit card, but only the owner can set them up,
because each needs an account and a token:

1. **cron-job.org** (easiest). Create a fine-grained GitHub token for this repository only,
   with **Actions: read and write** and nothing else. Add an hourly job that sends
   `POST https://api.github.com/repos/<you>/<repo>/actions/workflows/pages.yml/dispatches`
   with body `{"ref":"main"}` and the headers `Authorization: Bearer <token>`,
   `Accept: application/vnd.github+json`. The token is stored with that service: give it
   an expiry date and revoke it if you stop using it.
2. **Cloudflare Workers cron trigger** (free plan): the same request from a small Worker,
   with the token kept as a Worker secret.
3. **Your own computer**: `gh workflow run pages.yml` from cron or Task Scheduler. No token
   leaves your machine, but it only runs while the computer is on.
4. **By hand**: Actions > Fetch jobs and deploy > Run workflow (works from a phone).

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
