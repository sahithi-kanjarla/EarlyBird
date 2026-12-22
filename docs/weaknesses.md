# Known weak spots (to work through at the end)

Collected from each phase's summary. Each item says what is weak, why, and the fix we
have in mind. Tick items off here as they are done.

## Matching (Phase 3)

- [ ] **Skills and years come from a 1,000-character description snippet.** The
  fetchers cut descriptions there, and that text is mostly the company blurb, so many
  posts show no skills or years. Fix: compute `skills`/`exp_min` in
  `pipeline/fetchers/base.py` from the full text, once the coverage branch has merged.
- [ ] **Remote scope is often unknown.** Most US "Remote" posts do not say US-only; they
  are kept with a gap. Company location helps only when known.
- [ ] **Company stage and size are known only for YC companies.** Could borrow funding
  stage and team size from `data/startups.json` for companies that appear there.
- [ ] **Product vs service is `unknown` for many companies** (by design), so
  `product_only` cannot drop service firms we cannot recognise. Grow
  `data/company_signals.yaml`.
- [ ] Currency rates in `data/match_rules.json` are rough fixed numbers.
- [ ] LinkedIn/X search links follow today's URL format; if LinkedIn changes it, the
  link still opens a search but loses the "latest / 24h" filter.

## Startups (Phase 5)

- [ ] **Few India startups.** India coverage is two news feeds and three portfolio
  pages; most YC companies are in the US. Fix: add Indian funding news feeds
  (VCCircle, Economic Times Startups, Moneycontrol, ... verify each) and more Indian
  VC/incubator portfolio pages.
- [ ] **Google News search is not used**: its robots.txt disallows `/rss/search`.
  Option: one-click Google News search links that open in the user's own browser.
- [ ] **100X.VC not read**: the portfolio only appears with JavaScript. Check whether the
  page loads a public data file; a headless browser is the last resort.
- [ ] **T-Hub not read**: `/startups` lists sectors, not companies. Find a cohort page or
  replace with other Indian incubators that publish lists.
- [ ] **Peak XV Surge gives names only**, so job-board matches are by name and flagged
  "check it". Fix: read each company's own Surge page (~100, politely) for its website.
- [ ] **"Real customers" and "no posts on big job boards" are not scored.** Real
  customers could come from the startup's homepage (customer logos, case studies,
  pricing); big boards cannot be checked without scraping, which we do not do.
- [ ] **Few startups link to a job board we check** (5 of 486). Finding boards for new
  startups belongs with the coverage/discovery work.
- [ ] **Portfolio page readers break when a site changes layout.** The run reports
  "page read but no companies found". Add a warning in the daily workflow summary, and
  the LLM (if set) as a backup reader.
- [ ] **Headline rules miss some shapes**: lower-case investors ("from upGrad") and
  "raises $3M to fund growth" (the word "fund"). An LLM, if set, catches some.
- [ ] **SEC Form D is off** until `JOBSCOOP_CONTACT` is set (SEC asks bots for a contact).
  Optional, last: set it as a repository variable in GitHub Actions.

## Phase 6: Opportunities and tech news

- [ ] **LFX, MLH Fellowship and Season of KDE have no automatic dates.** LFX is a JS app
  on a host the cloud blocks; the others have no stable dated page. Fix: find a JSON
  endpoint for LFX terms, or read each program's announcement post.
- [ ] **Outreachy dates are loose words** ("early February"). Exact dates appear only on
  the page during a round; the reader should pick them up then (check in late January).
- [ ] **Hackathons are MLH only.** Devfolio (India's biggest) can't be read under its
  robots.txt, so Indian hackathons are under-counted. Fix: ask Devfolio for API access,
  or add other organisers with open pages.
- [ ] **Good first issues come from a fixed list of 10 projects.** Fix: build the list from
  the user's skills, or from GSoC's accepted organisations once they are announced (Feb).
- [ ] **News ranking is simple** (freshness + HN points + topic). It doesn't read the
  user's profile beyond topics, and Indian startup news can crowd out world tech news.
- [ ] **Feed summaries can be cut mid-thought**: some feeds (YourStory) end their own text
  with "...". An LLM fixes this when set.
- [ ] **The MLH season URL is worked out from the date** (the season starting in July is
  next year's). If MLH renames its pages, the run reports "MLH: HTTP 404".
