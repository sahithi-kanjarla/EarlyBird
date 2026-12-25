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
| Entrackr | `https://entrackr.com/rss` | RSS, 50 items (2026-12-24) | allowed |
| Indian Startup News | `https://indianstartupnews.com/rss` | RSS, 50 items (2026-12-24) | allowed |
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
- **Sections:** Open now, Coming up, Maybe open (not confirmed), Closed. Contests about code or data go last for people whose roles have neither. Inside each: what fits the profile's
  roles, then skills and cities, then what closes soonest. Lists to browse come last.
- **Status** comes only from the official page or list. A future deadline, or the words
  "applications are open", means open. "Applications are closed", or only a past deadline, means
  closed. A page that says both, or neither, is **Not confirmed**, and the card says why. "Open"
  with no date is claimed for 7 days after the page was last read, then becomes Not confirmed.
- **`always: true`** marks things with nothing to apply for in time (free courses). They count as
  open while their page answers.
- **A site that is down for a run** keeps its last confirmed answer for up to 7 days.
- **Students:** programs for enrolled students show when the graduation year is still ahead.
- **New** comes from `data/state/opportunities_seen.json` on the `data` branch. Nothing counts as new on the first run.

## Rules

- **No guessed dates.** `data/opportunities.yaml` holds no dates. Real dates come only from a reader, and Outreachy's loose wording ("early February") is shown as written, with a note.
- **Status as of today.** The browser works out open, upcoming or closed again from the dates, so a file that is a day old is still right. "Closing soon" means the deadline is within 14 days.
- **Fit reasons** come from the profile: roles (`web/src/lib/interests.ts` maps each role to broad topics, and a role it does not know is matched by its own words), skills, cities, and paid programs. In-person hackathons abroad are hidden for an India profile; a checkbox shows them.

## News

- **Sources.** Startup news from India (Entrackr, Indian Startup News, Inc42, YourStory), press (TechCrunch, The Verge, Ars Technica), AI labs (OpenAI, Anthropic, Google DeepMind, Google AI, Hugging Face), GitHub, Simon Willison's blog and Hacker News. All are the publishers' own feeds or APIs except Anthropic, whose public news page is read. robots.txt is checked on every run.
- **What is kept.** Only stories a job seeker can use: hiring, job cuts and shutdowns, new offices, funding and deals, AI and tool launches, and skills. Opinion, gadgets, politics, IPOs and results, roundups, senior appointments and consumer brands are dropped. The rules are in `kind_of` in `pipeline/technews.py`.
- **Order.** Points by kind (hiring 60, office 55, job cuts 50, launch 40, funding 35, skills 30), plus India, fresher and official-launch bonuses. The site adds 15 for the reader's field, 10 for their city, 8 for a skill, and 8 for any startup news when a role is about startups. At most 12 a day, 4 of them funding and 4 from one source.
- **Today** is the reader's own day, by the browser's clock, and is always shown first, even when empty.
- **Headlines** say who did what (`pipeline/headlines.py`). What a company is comes word for word from the story's own title or description: "Bounce raises $27 Mn led by Sofina" becomes "Electric two-wheeler maker Bounce raises $27 million". A launch says what was launched. Endings such as "led by ..." and "amid ..." are cut. The original shows on hover.
- **Unclear stories are left out.** When the source does not say what the company or the product is, there is no story. `clear()` also refuses headlines with no verb or with money and lab jargon.
- **Descriptions** are one or two whole sentences from the publisher's feed or page, in plainer words (`pipeline/plainwords.py`). A story with none is left out.
- **Why it matters** is a fixed line for the kind of news, or the hiring plan the source reports ("It plans to grow its India team to 1,000"). A city is given only when the source says it of that company. When the source supports nothing, there is no line. The site adds a link when the company has open jobs in our feed.
- **One story, one entry.** Two reports of a raise are one story when the company is the same. Others are merged by link, headline words, or model name and version.
- **With an AI key**, the headline and description are written by it; an answer with a number or name that is not in the source is thrown away.

## Weak spots

These are listed in [weaknesses.md](weaknesses.md).

## Checked on 2026-12-24

The cloud session that made these changes could open few official pages. Everything else is
**not checked from there**; the scheduled GitHub run can open them.

| Result | Programs |
| --- | --- |
| Read, open | Y Combinator, Hugging Face courses, FOSS United city groups |
| Read, says nothing clear | Microsoft Research India fellow, FOSS United grants, Anthropic researcher access |
| Confirmed by the GitHub run that morning | GSoC (opens March 2027), Outreachy (closed), Season of KDE (14 Jan 2027), all dated lists |
| New, not read yet (no dates claimed) | Young India Fellowship, Microsoft Imagine Cup, Entrepreneurs First |
| Never opened (they refuse automated visits) | TCS, Infosys, Cognizant, Wipro, HCLTech, Persistent, IBM |
| Not checked (blocked from the cloud) | the rest |
