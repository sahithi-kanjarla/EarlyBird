# Choices made on the night of 2026-12-22, and why

Made without waiting for the owner, who asked for the safest free option under `CLAUDE.md`.

| Choice | Why |
|---|---|
| A push to main deploys from saved data; only the schedule, a manual start or old data leads to a fetch | Merges reach the site in about a minute and fetches cannot pile up |
| Four schedule slots an hour, plus a run after each other data workflow | GitHub started 2 scheduled runs in 19 hours. More chances cost nothing on a public repository |
| **Not** done: a workflow that keeps restarting itself, or sleeps on a runner until the next hour | It would work, but it uses GitHub's machines to get around their scheduler. The outside triggers in `docs/deploy.md` are cleaner, and are the owner's to set up |
| Took over the results of earlier dry runs for the company check | Asking about 13,000 sites the same question twice is not polite |
| Boards with no known website are added only when they have jobs in India, marked "not verified yet" | India first, and honest about what is not confirmed |
| Staffing agencies are hidden by their posts (40% or more say "our client is ..."), by a name that says staffing or recruitment, or by a short list checked by hand (`agency:` in `data/company_signals.yaml`) | The posts rule alone missed RM Staffing and RemoteStar. They stay in `companies.yaml`; nothing was deleted |
| "Co-founder" adverts are not shown | They ask you to start a company, not to join one. One programme had 29 of them on the site, one per city |
| The company check was left to stop at its time limit | It had read 8,400 of 12,278 leads and added 1,119 companies; the rest wait for the daily runs |
| "Remote" that names no place is still not shown; "Anywhere in UK" and "Indiana" no longer count as India | The owner wants foreign jobs only when open to India |
| Startups from a list read for the first time go to "Older", not "New today" | Otherwise a new source looks like 200 new startups |
| Companies known only from an investor's list are never called "hidden" | The lists have companies ten years old and no team size |
| "Hidden only" starts switched off on the Startups page | The owner wants to scroll through all of them |
| NSRCEL (IIM Bangalore) stands in for T-Hub | T-Hub publishes no company list; NSRCEL is the closest incubator that does |
| Company discovery runs daily, not weekly | New companies every day, and new startups get their job board looked up the same day |
| Texts of jobs older than 7 days are dropped from the saved history | They are never shown, and the file was 37 MB. The jobs themselves are kept |

## Left for the owner

- If "Checked ... ago" on the site is often over an hour: one of the free triggers in
  `docs/deploy.md` (needs an account and a token).
- Optional: `JOBSCOOP_CONTACT` as a repository variable, which switches on SEC filings.
