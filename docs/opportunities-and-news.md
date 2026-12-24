# Opportunities and tech news (Phase 6)

Two commands, both saved to the `data` branch (like `startups.json`). `opportunities` runs
twice a day (`opportunities.yml`); `news` runs every 3 hours (`news.yml`):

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
- **The raw "good first issue" search** across all of GitHub is mostly tiny new repos. We search only the projects listed in `data/opportunities.yaml`.

## Opportunities: where they come from (checked 2026-12-22)

| Source | What | May we read it? |
| --- | --- | --- |
| ML Contests (`competitions.json` on GitHub) | open AI and data competitions with prizes and deadlines | public data file |
| Codeforces | programming contests | official public API |
| confs.tech (`conference-data` on GitHub) | developer conferences in India or online, and calls for talks | public data files |
| ccf-deadlines (GitHub, MIT) | paper deadlines of 16 AI, data, web and software conferences | public data files |
| FOSS United timeline | open source events across India | robots.txt allows the page |
| MLH, GSoC, Outreachy, GitHub | as above | as above |
| About 40 official program pages | is the page still there, and the deadline if it states one with a year | robots.txt is checked for each |
| Devpost | link only | its terms forbid automated reading |
| Unstop | link only | robots.txt allows its public API, but the server refuses our client |
| HackerEarth, Devfolio, Kaggle, LeetCode, CodeChef, Algora, HackerOne, Meetup | link only | need JavaScript or a login, or don't allow it |

- **Programs without a list** are in `data/opportunities.yaml`, with no dates. `check: page` reads the deadline off the official page and keeps the sentence it came from, which the card shows.
- **Mass hiring** (`kind: hiring`): official fresher pages of the big IT companies, also shown in
  the Service section of Jobs. Checked 2026-12-24: TCS, Infosys, Cognizant, Virtusa (403), HCLTech,
  Persistent (connection refused), Wipro and IBM (no answer) don't let automated visits in. They
  have `check: link`: a link only, never opened, so no dates are read. Accenture, Capgemini and
  Mphasis are read daily for a deadline.
- **Not stated.** `who`, `cost` and `pay` hold only what the organiser says. An empty one shows "Not stated".
- **Hidden by default:** programs for enrolled students only (`grad_ok: false`), closed to India, hackathons in person abroad, and beginner issues for skills not in the profile. A checkbox shows them.
- **Order:** closing within 14 days, then new in the last 7 days, then open, upcoming and undated. Lists to browse come last.
- **New** comes from `data/state/opportunities_seen.json` on the `data` branch. Nothing counts as new on the first run.

## Rules

- **No guessed dates.** `data/opportunities.yaml` holds no dates. Real dates come only from a reader, and Outreachy's loose wording ("early February") is shown as written, with a note.
- **Status as of today.** The browser works out open, upcoming or closed again from the dates, so a file that is a day old is still right. "Closing soon" means the deadline is within 14 days.
- **Fit reasons** come from the profile: the issue's language matches your skills, a hackathon is in India or online when you prefer India, or a program is paid when you want internships. In-person hackathons abroad are hidden for an India profile; a button shows them.
- **News sources.** AI labs (OpenAI, Anthropic, Google DeepMind, Google AI, Hugging Face), developer tools (GitHub), press (TechCrunch, The Verge, Ars Technica), Simon Willison's blog, Hacker News, and Inc42 and YourStory for India. All are the publishers' own feeds or APIs except Anthropic, which has no feed: its public news page is read, and its robots.txt allows everything. robots.txt is checked again on every run.
- **Kinds and ranking.** Each story is an AI release, AI, developer tools, tech or India. Points: 70, 35, 25, 15 and 0; plus up to 45 from Hacker News points, 14 for every other source that has the story, and 12 for an official announcement; minus 20 for funding and stock news. Shopping, reviews and TV pieces are left out.
- **Days.** The last 7 days, up to 25 stories a day, at most 3 Indian startup stories a day and 6 from one source (10 from Hacker News). A run adds to the last file, so a story stays after it leaves its feed.
- **One story, one entry.** Stories are merged when they share a link, most of the important headline words, or the same model name and version ("Claude Opus 5.6") within 2 days. The official source leads, and the others are listed as "Also on".
- **Summaries.** One or two whole sentences from the publisher's feed. A sentence that is cut off is dropped, never shown. When a feed gives none (Hacker News gives only titles), the linked page's own description is used if its robots.txt allows. If an LLM is set, it writes a plain headline and summary; an answer with a number or name that is not in the source is thrown away.

## Weak spots

These are listed in [weaknesses.md](weaknesses.md).
