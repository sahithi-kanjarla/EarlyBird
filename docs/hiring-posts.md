# Hiring posts

`python -m pipeline posts` writes `data/posts.json`: posts by people who say they are hiring.
`.github/workflows/posts.yml` runs it every hour and saves the file to the `data` branch.
The Hiring posts page shows them. They are **posts, not verified jobs**, so they never enter
the jobs feed.

**Our code never asks linkedin.com or x.com for anything.** Posts from there are found by
search APIs, and the page links to the original.

## Sources

| Source | Key | What it gives | Free limit | Our cap (in code) |
| --- | --- | --- | --- | --- |
| Hacker News | none | the newest "Who is hiring?" thread and YC job ads, through the free HN search API | none stated | 3 requests an hour |
| Tavily | `TAVILY_API_KEY` | public LinkedIn and X posts | 1,000 credits a month, no card; 1 per basic search | 900 a month, 30 a day, 2 a run |
| Reddit | `REDDIT_CLIENT_ID`, `REDDIT_CLIENT_SECRET` | new posts in 6 hiring subreddits, official API | 100 requests a minute | 7 requests an hour |
| Exa | `EXA_API_KEY` and `EXA_DISPLAY_ALLOWED=true` | public LinkedIn and X posts | $10 of credit a month, about 1,400 searches | 600 a month, 24 a day, 1 a run |

Tavily and Exa search only from 8:00 to 23:00 India time (`search_hours`), when people there
post. Hacker News and Reddit run all day.

A source without its key is skipped. A failing source never stops the others. Caps are in
`data/post_queries.yaml`; counts are kept in `data/state/posts_state.json` on the `data`
branch, and a search is counted before it is sent.

## May results be stored and shown? (checked 2026-12-22)

The build environment could not open these sites, so this comes from a web search over each
site's own pages. **Read the linked page once before you add a key.**

- **Tavily: yes.** Its help centre says you may store results long-term, and show titles,
  links and snippets on a public site.
  [Storing](https://help.tavily.com/articles/1612400809-storing-caching-retaining-output),
  [displaying](https://help.tavily.com/articles/4025347510-displaying-publishing-output).
- **Exa: not without its written OK.** Its public
  [terms](https://exa.ai/assets/Exa_Labs_Terms_of_Service.pdf) forbid copying or displaying
  information obtained through the service unless Exa permits it. So Exa stays off, even with
  a key, until `EXA_DISPLAY_ALLOWED` is `true`. Ask Exa first, or just use Tavily.
- **Reddit: approval needed first.** Since late 2025 every new API app has to be approved
  under Reddit's Responsible Builder Policy, and some reports say new requests are closed
  altogether. Stored content must be deleted when it is deleted on Reddit; we keep no Reddit
  history, so a deleted post is gone here at the next run.
- **Hacker News:** the search API is public and free.

We keep the role, company, place, date and link. We don't keep the post's text, the poster's
name, emails or phone numbers.

## How people word hiring posts

From public examples and guides ([LinkedIn search guide](https://100hires.com/linkedin-boolean-search.html),
[X operators](https://circleboom.com/blog/x-twitter-advanced-search-operators-the-complete-guide/),
[Reddit hiring tags](https://www.revelo.com/blog/hiring-software-developers-reddit)). This is a
small sample, not a study.

| Where | Typical wording | What to search |
| --- | --- | --- |
| LinkedIn | "We're hiring!", "X is hiring a ...", "join our team", "looking for a founding engineer", `#hiring`, then role, place, link or email | On the site: `"hiring" "Backend Engineer" (India OR remote)`, Posts tab, Latest, Past 24 hours. `AND`, `OR` and `NOT` must be capitals, and free accounts have a limit on how many you can use |
| X | Short: "hiring a founding engineer", "we're hiring", "DM me", often with no place | On the site: `("we're hiring" OR hiring) "founding engineer" (India OR remote) -filter:replies`, Latest tab. `since:2026-12-01` and `lang:en` also work |
| Reddit | `[Hiring]` in the title or flair; job seekers use `[For Hire]`. r/developersIndia allows jobs only in its monthly thread | New posts of hiring subreddits, then the title tag |
| Hacker News | First line `Company \| Role \| Place \| REMOTE (region) \| Full-time \| pay` | The monthly thread |

Tavily and Exa search by meaning and don't take LinkedIn's or X's operators. So each search is
a short line in a poster's own words ("we're hiring founding engineer Bengaluru") with a site
filter, limited to the last day; when that finds nothing, the run's next search covers the last week. X is off (`sites`): it gave almost only accounts that repost job ads. The run takes the next one or two searches from a list of
phrases, roles and places each hour. With the profile saved as the `JOBSCOOP_PROFILE` secret,
your own roles and cities replace the defaults.

## Rules

- **Dates.** LinkedIn and X put the time in the post's number, so the date is read from the
  address, exactly, with no request. A post with no date is dropped.
- **Age.** 14 days; the Hacker News thread counts for its whole month.
- **Dropped:** job seekers, staffing agencies, service companies and "for our client" posts,
  closed roles, unpaid work, Hacker News comments with no company line, posts
  that ask for a fee, roles we don't cover, and posts tied to a place outside India. A remote
  post stays unless it names another region ("Remote (US)"); "Remote (US or India)" stays.
- **Duplicates.** The same company and role is one row, wherever it was posted. With no
  company name, the same opening words count as the same post.
- **Senior** posts are kept but hidden until you choose "All roles".
- **Who wrote it.** `by: hirer` when the writer speaks for the team ("we're hiring", "my
  team", "DM me"). `by: shared` when they only pass a job on: "X is hiring" from outside,
  "follow for more", a WhatsApp or Telegram group, or a very well-known company with no "my
  team". The page shows hirers and hides the rest until you choose "Also shared by others".
  Posts found before this rule are judged by the first words in their LinkedIn address.
