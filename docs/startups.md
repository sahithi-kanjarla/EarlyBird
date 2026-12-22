# Hidden startups (Phase 5)

`python -m pipeline startups` writes `data/startups.json`: young companies from free
public sources, merged by website domain, linked to the job boards we already check, and
scored for how "hidden" they are (PRD 6.7). It needs no API key and no LLM.

## Sources, checked live on 2026-12-22

| Source | Endpoint | What we read | Status |
|---|---|---|---|
| Inc42 | `https://inc42.com/feed/` (RSS) | funding headlines | works, robots allows |
| Entrackr | `https://entrackr.com/rss` (RSS; `/feed` is 404) | funding headlines | works |
| YourStory | `https://yourstory.com/feed` (RSS) | funding headlines | works; few funding headlines that day |
| TechCrunch | `https://techcrunch.com/category/venture/feed/` (RSS) | funding headlines | works |
| Crunchbase News | `https://news.crunchbase.com/feed/` (RSS) | funding headlines | works; mostly analysis, rarely "X raises" |
| Google News RSS search | `news.google.com/rss/search?q=...` | - | **not used**: its robots.txt disallows `/rss/search` |
| SEC EDGAR Form D | `https://efts.sec.gov/LATEST/search-index?forms=D&startdt=&enddt=` (JSON), then `https://www.sec.gov/Archives/edgar/data/<cik>/<adsh>/primary_doc.xml` | operating companies' Form D: amount sold, year founded, executive officers | works, but **only with `JOBSCOOP_CONTACT` set**: SEC's fair-access policy asks bots to declare a contact, and www.sec.gov refuses a bare User-Agent |
| Y Combinator | `https://yc-oss.github.io/api/meta.json` then `/api/companies/all.json` (yc-oss: a daily public mirror of YC's directory) | latest two batches, every company marked as hiring, and every active one in India: site, one-liner, team size, stage, location | works. YC's own site is **not read**: its terms forbid robots and scraping (docs/weaknesses.md); we link to the company's page there |
| Antler India | `https://www.antler.co/portfolio` (HTML, cards with `data-filter-*` attributes) | India fund or India-based, last two years | works |
| Entrepreneurs First | `https://www.joinef.com/portfolio/` (`/companies/` redirects here) | name, one-liner, founders with the profile links EF publishes, year | works (first page only) |
| Google for Startups Accelerator India | `https://startup.google.com/programs/accelerator/india/` (alumni cards) | name, site, one-liner, city | works |
| Accel Atoms | `https://atoms.accel.com/portfolio-old` (the only portfolio list the site links) | name, site, cohort, founders with links | works |
| Peak XV Surge | `https://surge.peakxv.com/companies` | names only (the page shows nothing more without JavaScript) | works; names only |
| 100X.VC | `https://www.100x.vc/` | - | **not read**: the portfolio is drawn by JavaScript (`/portfolio` is 404) |
| T-Hub | `https://www.t-hub.co/startups`, `/startups-directory` | - | **not read**: re-checked 2026-12-22. robots.txt allows everything, but the directory's "Soonicorns" and "Minicorns" lists are empty in the page, the 38 `/patent-startups/*` pages in the sitemap are blank, and there is no JSON or feed behind them |
| Product Hunt | `https://www.producthunt.com/feed` (Atom) | today's launches | works; used only to tag startups other sources found |
| Our discovery | `data/companies.yaml` `first_seen_at` | "new job board this week" | local; a tag only (discovery finds companies of every size) |

Each source has a recorded, trimmed fixture in `pipeline/tests/fixtures/startups/`
(founder and officer names replaced with fictional ones) and a test in
`pipeline/tests/test_startup_sources.py`.

## How it works

1. **Read.** News headlines go through rules (`startups/extract.py`): company, round,
   amount (₹/Rs/INR crore and lakh converted at 88 per USD), investors, city. VC funds,
   stake purchases and acquisitions are skipped. Headlines the rules cannot read go to
   the LLM in batches **only if one is configured** (`.env`, any OpenAI-compatible
   provider, optional fallback provider); an answer is kept only if the company name it
   gives appears in the headline.
2. **Merge** (`startups/merge.py`) by website domain, else by name (generic words like
   "Labs", "Brands" ignored). Rounds are grouped as `company:round:YYYY-MM`.
3. **Verify.** `verified`: an SEC filing or an investor/accelerator portfolio page;
   `likely`: two or more news publishers; `unconfirmed`: one.
4. **Link** (`startups/run.py`): the job board we check for that domain, its open roles
   (from job state) and its jobs in the current feed. A startup known by name only is
   linked by exact name and marked `matched_by: name` (two companies can share a name).
5. **Score** (`startups/hidden.py`), starting at 40: raised under $5M (+20) or no round
   announced (+5); team of 15 or fewer (+15); little press (+10); in the news or newly
   hiring in the last 60 days (+10); open roles on its own careers page (+15) or a
   hiring flag on its accelerator profile (+10). Pushed down: raised $20M+ (-20) or $50M+
   (-40), more than 50 people (-10), covered by 4+ sites (-15), a YC company with 20+
   open roles (-20), a YC company outside India from an earlier year's batch (-25: YC's
   hiring list is widely browsed), a famous name (-40). **Hidden** = score 65+ **and** some sign it is
   real (a reported round, a filing, a job board or hiring) **and** not famous **and**
   not in your `skip_as_hidden`.

Founders: only names and profile links that the portfolio page or SEC filing itself
publishes. No emails, no guessing, no LinkedIn requests from our code.

## First real run (2026-12-22, no LLM, no SEC contact)

579 mentions from 11 sources (YC 273, Peak XV Surge 95, Product Hunt 50, Google for
Startups India 44, Antler India 39, discovery 39, EF 22, Entrackr 11, Inc42 3, Accel
Atoms 2, TechCrunch 1) -> 486 startups, 47 hidden (35 US, 7 India, 2 Europe, 3 unknown),
472 verified by a portfolio page, 23 with founders listed, 5 linked to a job board we check.

## Weak spots

- India coverage leans on two news feeds and three portfolio pages; most YC companies
  are in the US. Region filters in the app help, but India-hidden numbers are small.
- "Real customers" and "no posts on big boards" (from the owner's rules) cannot be seen
  from free sources without scraping job boards, so they are not scored.
- Name-only matches (Surge lists names only) can point to the wrong company; they are
  flagged, not trusted.
- Regex readers for portfolio pages break when a site changes its layout; the run then
  reports "page read but no companies found".
- The rule reader misses headlines like "X raises from upGrad" (lower-case investor) and
  drops "raises $3M to fund growth" (the word "fund"). An LLM, if set, catches some.
