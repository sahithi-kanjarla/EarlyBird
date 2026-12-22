# Opportunities and tech news (Phase 6)

Two commands, both run daily by `.github/workflows/daily.yml` and saved to the `data`
branch (like `startups.json`):

```bash
uv run python -m pipeline opportunities   # -> data/opportunities.json
uv run python -m pipeline news            # -> data/news.json (add --no-llm to skip the LLM)
```

## Endpoints, checked live on 2026-12-22

| Source | URL | What it gives | robots.txt |
| --- | --- | --- | --- |
| GSoC | `https://summerofcode.withgoogle.com/api/program/` | JSON list of programs, each with dated milestones (2027: proposals 15–30 Mar) | 404 (allowed) |
| Outreachy | `https://www.outreachy.org/apply/project-selection/` | HTML: "Applications are currently closed" + round-dates table worded loosely ("early February") | 404 (allowed) |
| MLH | `https://www.mlh.com/seasons/2027/events` | HTML cards with schema.org `Event` markup: `startDate`, `endDate`, online/in-person, city, country | allows `/` |
| GitHub | `https://api.github.com/search/issues` | Issue search; the query must include `is:issue`. 10 requests/min without a token; the workflow passes its own read-only token | API |
| TechCrunch | `https://techcrunch.com/feed/` | RSS, 20 items | allowed |
| Inc42 | `https://inc42.com/feed/` | RSS, 24 items | allowed |
| YourStory | `https://yourstory.com/feed` | RSS, 20 items | allowed |
| Hacker News | `https://hn.algolia.com/api/v1/search?tags=front_page&hitsPerPage=50` | JSON: title, url, points, num_comments, created_at_i, objectID (the API returns the current front page, 30 items) | API |

**Couldn't use (or chose not to):**

- **LFX Mentorship** redirects to `mentorship.linuxfoundation.org`, a JavaScript app that the cloud network blocks. It stays a hand-kept entry with a link and no dates.
- **MLH Fellowship** redirects to `fellowship.mlh.com`, also blocked. It is hand-kept too.
- **Devfolio**'s robots.txt says "AI training crawlers and bulk data collectors are not allowed". We link to it and never read it.
- **Unstop** is a job board, so it is a link only.
- **The Verge** couldn't be added to this cloud environment's allowed hosts. The other feeds cover it.
- **The raw "good first issue" search** across all of GitHub is mostly tiny new repos. We search only the projects listed in `data/opportunities.yaml`.

## Rules

- **No guessed dates.** `data/opportunities.yaml` holds no dates. Real dates come only from a reader, and Outreachy's loose wording ("early February") is shown as written, with a note.
- **Status as of today.** The browser works out open, upcoming or closed again from the dates, so a file that is a day old is still right. "Closing soon" means the deadline is within 14 days.
- **Fit reasons** come from the profile: the issue's language matches your skills, a hackathon is in India or online when you prefer India, or a program is paid when you want internships. In-person hackathons abroad are hidden for an India profile; a button shows them.
- **News ranking.** Only items from the last 36 hours are kept. Each item gets a freshness score that halves every 12 hours, plus up to 60 points from HN points, plus 10 for a topic in `rules/domains`. At most 3 items per source and 10 in total.
- **One story, one entry.** If most of the important words of one headline appear in another, they are the same story, and only the stronger copy is kept (for example Acko's IPO filing on both Inc42 and YourStory).
- **Summaries.** By default this is the publisher's first sentence. If an LLM is set, the ten items go to it in one batched call. A summary with a number that is not in the source text is thrown away.

## Weak spots

These are listed in [weaknesses.md](weaknesses.md).
