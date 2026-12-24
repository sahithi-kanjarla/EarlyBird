# Handoff: timers, more jobs, hiring posts, forks (paused 2026-12-24)

Working note for the next turn. Delete it before the pull request.

## Done on this branch
- `discover.yml`: dry runs for different hiring systems can run side by side. Main is unchanged.
- `check --source catalog` (and `registry`) now finds its leads; before, the names did not match.
- Nothing else is changed. No fetcher, timer, posts or fork work is written yet.

## Measured (runs from 2026-12-21 15:45 to 2026-12-24 17:57 UTC)
- `pages.yml` asks for 96 scheduled runs a day and had 10 in about 3 days. Other frequent workflows
  also got about 3-5 a day. Daily ones do run, about 6 hours late.
- Full fetches on main since 2026-12-22 18:46: 23, median gap 1.8 h, longest 6.7 h, 4 gaps over
  3 h. Any fetch: longest gap also 6.7 h. Many were started by hand, by pushes or by other
  workflows, so with nobody working it will be worse.
- 16 cancelled runs: 12 were waiting `pages.yml` runs replaced by a newer one (normal); one
  `pages.yml` dry run stopped at 120 min, its time limit; 3 were stopped after they had started
  (one `pages.yml`, two Discover, all on a branch; who or what stopped them was not checked).
- Discover failures on main, 2026-12-22: 18:49 hit the 270-minute check limit (12,278 leads asked
  for); 19:13 waited behind it, started from an old commit and hit a merge conflict in
  `companies.yaml`. The checkout is already fixed, but the retry loop still cannot recover from a
  conflict (it never aborts the rebase).

## Baseline (live jobs.json, 2026-12-24 17:58 UTC)
15,119 jobs, 14,987 in India, 132 remote and open to India, 1,499 companies. Software, AI and
data: 6,068. Entry level among them (intern, new grad, entry, or at most 1 year asked, and not
senior): 522. Founder's Office and chief of staff: 21. Intern or new grad, any field: 459.
Entry-level jobs come mostly from Keka 162, Freshteam 69, Zoho 64, Phenom 56, Workable 40.

## Found, not fixed
- `pipeline/robots.py`: an empty `Disallow:` is skipped, so `User-agent: *` + `Disallow:` followed
  by `User-agent: AhrefsBot` + `Disallow: /` reads as "everyone blocked". Breezy is refused wrongly.
- A board with 5 misses in a row is never asked again, and its jobs stay on the site until they
  age out (22 such boards; keka:wohlig has 13 open jobs for India).
- `daily.yml` restores and saves the news and opportunities files that `news.yml` and
  `opportunities.yml` also write, so runs at the same time can overwrite each other.
- `generated_at` is also renewed by a quick run, which checks only part of the boards.
- Posts: 126 live, 99 from Tavily, only 5 of those marked as written by the person hiring. Many are
  X accounts that repost ads. All searches are for software-type roles except founder's office. Only
  about 8 searches a day happen (2 a run, few runs) of the 30 allowed. The 50-post hand check is
  not done.

## Hiring systems looked at (from GitHub Actions)
- Catalog companies placed in India: Zoho 974, SmartRecruiters 227 (robots.txt blocks), Trakstar
  206, GoHire 168, Oracle 31. The Oracle and Zoho leads are still unchecked.
- Trakstar: `GET https://jsapi.recruiterbox.com/v1/openings?client_name=<slug>` answers JSON (`meta.total`,
  `objects[]`); robots.txt allows it. Exotel: 38 jobs. Many of its India companies look old.
- GoHire: `https://jobs.gohire.io/<token>` answers, robots.txt allows it; the job data was not located.
- JazzHR and BambooHR answer; few India companies. Uber's API is closed by robots.txt. Google and
  Apple pages answer, but whether robots.txt allows Google's jobs path was not settled. Atlassian's
  list was empty.

## Next
1. Start the dry runs again (three were cancelled for the pause, with no results kept): `discover.yml` on
   this branch with `source=catalog` and `system=zoho_recruit`, then `oracle`; then `system=keka`.
2. Fix the items above, write the Trakstar and GoHire readers with fixtures, then posts and forks.
3. Dry-run downloads cannot be opened from the cloud session (blob host blocked): print results in
   the log, or use `import_runs`.
