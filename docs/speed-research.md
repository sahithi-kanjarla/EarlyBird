# How other tools find jobs early, and what we do about it

Read on 2026-12-22 from public pages only. Quotes are the tools' own words, not measured.

| Tool | Where its jobs come from | How fast it says it is | Usable for us? |
|---|---|---|---|
| [Hopin](https://hopinjobs.com/) (India, students) | "A role someone posted on LinkedIn or X instead of a job portal, like 'we're hiring, DM me'"; also applies and emails for you | "usually minutes after they go up" | **No**: it lives on LinkedIn and X posts, which we do not read. Its lesson is the *hiring post* as a source; our Hiring posts page covers the open ones (Hacker News and others) |
| [Simplify](https://simplify.jobs/) | "indexes openings from company career pages" | "Fresh roles, added hourly" | **Yes**: the same source and the same speed as our hourly fetch |
| [Jobright](https://jobright.ai/) | not said on its site; its App Store text names job boards, company sites and public listings | "400,000+" new jobs a day; "early alerts"; its App Store text says the feed refreshes every few minutes | Partly: volume comes from job boards, which we do not use. The App Store text also says US roles only |
| [HiringNow](https://www.producthunt.com/products/hiringnow) | hiring-system APIs where they exist, otherwise the careers page (247,000+ sites) | "every 5 minutes" | **The idea, yes**: ask the hiring system's API, and ask more often |
| [job-board-aggregator](https://github.com/Feashliaa/job-board-aggregator) (open source, MIT code, non-commercial data) | Greenhouse, Lever, Ashby, Workday and others; finds companies in Common Crawl, as we do | "Updated daily via GitHub Actions" | We are already faster. Its data licence is non-commercial, so we take neither data nor code |

Not reached: HiringCafe and TheirStack (blocked from our cloud machine).

## What makes a tool early

1. **Read the company's own hiring system**, not a job board that copies it later. We do.
2. **Ask often, and ask the right companies most often.** Nobody can poll 7,000 boards every
   few minutes for free. But the next India job will most likely come from the few hundred
   companies that posted one lately.
3. **Know the real posting time.** Most systems give it, so an old job never looks new.
4. **Tell the user at once** (alerts), instead of waiting for a visit.

There is no push: none of the hiring systems we read offers a public webhook or feed of new
jobs, so everyone polls.

## What we found wrong here, and built

- **Active boards were asked every 12 hours instead of every hour.** A board counted as active
  only after we had seen a *new* job on a second visit. Of 7,441 boards only 95 were due in a
  run on 2026-12-22, though 3,021 had posted a job within the week. The posting dates now
  count, so those boards are asked in every full fetch.
- **Quick runs between full fetches** (`python -m pipeline jobs --quick`): only the boards
  that posted a job for India in the last 14 days, and none asked within the last 10 minutes.
  A schedule slot that comes too early for a full fetch does this instead of nothing, so with
  a working schedule these companies are checked about every 15 minutes.
- **The delay is measured**: `python -m pipeline stats` prints how long after posting we found
  the India jobs of the last two days. It counts only boards we already followed and only
  posting times with a time of day.
- **The job history is about a third of its size** (37 MB before): texts of old jobs that are
  never shown are no longer kept, so frequent saves stay cheap.

## Considered, not built

- **Reading LinkedIn, X, Naukri or Indeed**: against our rules and theirs.
- **Sitemaps of careers sites**: they list job pages but rarely with a posting time, and the
  companies that have them mostly use a hiring system we read already.
- **A paid or always-on server** polling every minute: not free. The schedule is the limit
  that remains; `docs/deploy.md` lists free ways to start the workflow from outside GitHub.
