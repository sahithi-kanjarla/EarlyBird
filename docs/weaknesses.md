# Known weak spots (to work through at the end)

Collected from each phase's summary. Each item says what is weak, why, and the fix we
have in mind. Tick items off here as they are done.

## Matching (Phase 3)

- [x] **Skills and years come from a 1,000-character description snippet.** Done: both are
  read from the whole posting when a job is first seen and kept with the job. Jobs the India
  feed shows also keep (nearly) the whole posting, up to 8,000 characters.
- [ ] **About 1 in 4 of the best 50 matches is still wrong** (docs/matching.md): senior posts that
  give no years, service firms that never say so, and roles beside the list.
- [ ] **Company facts are thin.** Many companies never say their funding, size or investors in a
  place we may read, so those lines say "Not known".
- [ ] **"Not for me" reasons stay in one browser** and do not reach the Telegram alerts.
- [ ] **Remote scope is often unknown.** Most US "Remote" posts do not say US-only; they
  are kept with a gap. Company location helps only when known.
- [x] **Company stage and size were known only for YC companies.** They are now also taken from
  `data/startups.json`. Companies in neither list still have none.
- [ ] **Product vs service is still `unknown` for about 4 in 10 companies** (309 of the
  813 with jobs for India, was 593). A company is now judged first by what its own posts
  call it ("Acme is a global consulting firm"), and that sentence is the shown reason. The
  rest never say what they are; they stay unknown rather than guessed.
- [ ] Currency rates in `data/match_rules.json` are rough fixed numbers. Low priority: they
  matter only for a job whose stated foreign pay is close to your floor.
- [ ] LinkedIn/X search links follow today's URL format; if LinkedIn changes it, the
  link still opens a search but loses the "latest / 24h" filter.
- [x] **Search links ignored roles after the fourth.** Every role, place and level now counts.
- [ ] **Few founder's office jobs on careers pages**: 1 fitting one in 15,171 jobs on
  2026-12-24. Most are posted on LinkedIn, so the search links matter most for this role.

- [x] **Roles outside software were barely matched.** "Marketing Associate" showed bank sales jobs and
  "HR Associate" almost nothing. Thirteen families of other work were added on 2026-12-24.
- [ ] **Skills outside software fill in slowly.** AutoCAD, SEO, Tally and ten more are now read from
  posts, but only from posts read after 2026-12-24.
- [ ] **Role families are wide.** "UX Designer" also shows graphic design, "Accountant" also shows
  investment banking, and some specialist or senior posts give no years.
- [ ] **Someone with experience sees all levels.** The profile holds no number of years to compare.

## Startups (Phase 5)

- [x] **Few India startups.** Done: funding news now also comes from Indian Startup News,
  StartupTalky and YourStory's funding feed, and eight more lists are read: Better Capital,
  India Quotient, Blume, Together, Stellaris, 3one4, NSRCEL and Surge's own company pages.
  Not used: VCCircle, Economic Times and Moneycontrol (not checked live from here).
- [x] **Every startup is kept.** New ones show under "New today" and "This week", the rest
  under "Older" with the date first found. Nothing drops out after 120 days any more.
- [ ] **Google News search is not used**: its robots.txt disallows `/rss/search`.
  Option: one-click Google News search links that open in the user's own browser.
- [ ] **100X.VC not read**: the portfolio only appears with JavaScript. Check whether the
  page loads a public data file; a headless browser is the last resort.
- [x] **T-Hub not read**: checked a third time on 2026-12-22, still no public list of
  companies (its directory is empty in the page). Replaced by the closest incubator that
  publishes one: NSRCEL at IIM Bangalore (23 companies with websites). SINE (IIT Bombay)
  resets the connection, IIT Madras' list needs JavaScript, CIIE did not answer.
- [x] **Peak XV Surge gives names only.** Done for the companies whose Surge page is linked
  from the list (24): each page is read once for the website. Older cohorts are still names.
- [ ] **"Real customers" and "no posts on big job boards" are not scored.** Real
  customers could come from the startup's homepage (customer logos, case studies,
  pricing); big boards cannot be checked without scraping, which we do not do.
- [x] **Few startups link to a job board we check.** Every startup with a website is now a
  lead for the daily discovery run, which looks for its hiring system or careers page.
  Many small startups have neither, so most will still show no link.
- [ ] **Portfolio page readers break when a site changes layout.** The run reports
  "page read but no companies found", which the daily workflow summary and the page show.
  The LLM (if set) could be a backup reader.
- [x] **Headline rules miss some shapes.** Done: lower-case investors ("from upGrad"), the
  verb "to fund", "A invests Rs 38 Cr in B", "YC-backed B", and names after a comma. One
  raise reported with and without a round name now counts once.
- [ ] **SEC Form D is off** until `JOBSCOOP_CONTACT` is set (SEC asks bots for a contact).
  Optional, last: set it as a repository variable in GitHub Actions.
- [ ] **Portfolio lists have no dates or team sizes.** Those companies can be ten years old,
  so they are never called "hidden" on the word of the list alone.

- [ ] **YC's own job pages are not read.** Many YC companies hire only there. We checked on
  2026-12-22: robots.txt allows it, but YC's terms (https://www.ycombinator.com/legal, "Last
  Updated November 2026") say "you will not engage in or use any data mining, robots, scraping
  or similar data gathering or extraction methods". So the Startups page links to the
  company's jobs on YC instead, and the careers-pages-only rule has no exception.
- [ ] **Most hiring YC companies still have no page we can read**: of 1,160 checked, 116 passed.
  126 link to YC's job page and about 470 show no careers page (docs/careers-pages.md).

## Careers pages without a hiring system

- [ ] **Pages drawn by JavaScript are not read** (about 70 of 1,565). A headless browser would
  read them, at many times the cost per site.
- [ ] **No posting date.** Jobs from plain lists are "Date unknown" on the first visit.
- [ ] **A job with no place is not shown for India**, and plain lists often give none.
- [ ] **Darwinbox, Rippling and Workday sit behind bot checks, and Dover's robots.txt disallows its
  feed.** All four are skipped (docs/ats-notes.md).

## Phase 6: Opportunities and tech news

- [ ] **Many programs show "Not confirmed"**: their pages state no date or status we can read.
- [ ] **LFX and MLH Fellowship have no automatic dates.** LFX is a JS app
  on a host the cloud blocks; the other has no stable dated page. Fix: find a JSON
  endpoint for LFX terms, or read each program's announcement post.
- [ ] **Outreachy dates are loose words** ("early February"). Exact dates appear only on
  the page during a round; the reader should pick them up then (check in late January).
- [ ] **Hackathons are MLH only.** Devfolio (India's biggest) can't be read under its
  robots.txt, so Indian hackathons are under-counted. Fix: ask Devfolio for API access,
  or add other organisers with open pages.
- [x] **Good first issues came from 10 fixed projects.** Now 8 groups by skill, about 35
  projects, shown by the skills in the profile.
- [ ] **India's biggest hackathon sites are links only** (Unstop, Devfolio, HackerEarth). Ask
  them for API access to list their events here.
- [ ] **Many programs state no deadline we can read.** They show "Not stated"; open the page.
- [ ] **Research posts at IITs and IISc** are links to their pages, not single openings.
- [x] **News ranking was simple and Indian startup news crowded out the rest.** Rebuilt: AI
  releases first, more sources, stories merged, 7 days grouped by day.
- [x] **Feed summaries could be cut mid-thought.** Only whole sentences are shown now.
- [x] **News was not about jobs, and had bare headlines.** Rebuilt on 2026-12-24 around hiring,
  offices, funding and tools, each with a description.
- [x] **The daily run wiped older news and "New" marks**, because it did not restore them first.
- [ ] **News kinds are read by rules**, so a story can land under the wrong label, and some days
  have only a few useful stories. Without an AI key only the words are made simpler, not the
  sentences.
- [x] **Headlines needed the reader to know the company.** They now say what it is, in the source's
  own words, and a story that cannot is left out.
- [ ] **Fewer stories.** Leaving out unclear ones costs about 1 in 5, so a quiet day can have two or
  three. The wording rules are tuned on two weeks of stories; a new shape may be dropped or read oddly.
- [ ] **No Indian newspaper feed for layoffs and campus hiring yet.** ET Tech, Mint and Indian
  Express were blocked from the cloud, so they are not checked and not added.
- [ ] **Anthropic has no feed.** Its news page is read instead; if the layout changes, the run
  says "Anthropic: read but no items found".
- [ ] **The MLH season URL is worked out from the date** (the season starting in July is
  next year's). If MLH renames its pages, the run reports "MLH: HTTP 404".

## Phase 7: Resume tailoring

- [x] **Tailor on the site needed an AI key.** It now works without one.
- [ ] **Rules-only mode doesn't reword.** It picks, orders and trims your own bullets, so
  the job's exact phrases appear only when your bullets already use them. An AI key
  fixes this, under the fact check.
- [ ] **The summary is chosen from your `summaries:` list**, not written fresh, unless an
  AI is set. Write 3-5 pitches for the role types you apply to.
- [x] **Tailoring on the site worked from the saved snippet.** It now reads the full description from
  Greenhouse, Lever and Ashby. Jobs on other systems still use the snippet.
- [x] **No PDF in the browser.** The site makes a one-page PDF. It uses Times, so it is close to the LaTeX
  look, not the same. It cannot show scripts such as Hindi and says so.
- [x] **People needed projects.yaml to tailor.** Now a resume PDF or a form is enough.
- [ ] **The PDF reader works by rules, tested on three made-up resumes.** Unusual layouts (tables, three columns,
  headings we do not know) land in the wrong box or under "lines we did not know where to put". The person must check.
  A scanned resume has no text to read. English headings only.
- [ ] **Must-have detection depends on headings** like "Requirements" or "What you'll
  need". Jobs without headings use the most-named skills as must-haves.
- [ ] **Non-English job descriptions** (one Korean job in the feed) match only the
  English tech words in them.
- [ ] **The company hook exists only for companies in our startups or news data.** Others
  get a `[hook]` gap to fill in by hand.
- [ ] **Tectonic isn't tested here** (its downloads are blocked in this cloud); pdflatex is.
- [x] **The API key was stored in plain text.** Now for one tab, or locked with a passphrase (docs/ai-key.md).
- [ ] **An open key can still be read by another page on the same address in the same tab.** Only an address of its own
  fixes that.
- [ ] **The browser's built-in AI and OpenRouter's sign-in are tested with stand-ins only**, not the real ones.

## Phase 8: Tracker and alerts

- [x] **The tracker lived in one browser.** Optional Google Drive sync, once the owner adds a client ID.
- [ ] **Drive sync was tested against a fake Google.** The real sign-in window opens under our security policy, but
  a real account needs the owner's client ID.
- [ ] **Google asks for a click about once an hour**, because a page without a server gets no longer pass.
- [ ] **Not synced:** hidden jobs, what was learned from them, the Today ticks, saved hiring posts and the Gmail link.
- [ ] **Pages on the same github.io site share JobScoop's storage** (see apply-security.md). An address of its
  own would fix it.
- [ ] **"Did you apply?" depends on the click.** An apply started from somewhere else (an
  email, the company site) has to be added by hand from Saved.
- [ ] **Alerts see a job at the next run, which can be hours away.** GitHub starts only 3 to 5
  scheduled runs of a workflow a day (measured, docs/deploy.md). A missed hour is covered because "new"
  means first seen in the last 2 hours.
- [ ] **Alerts use the pipeline's matcher; the site uses the web matcher.** They agree on
  the jobs tried (57% for the same job), but they are two copies of the same rules.
  Skills learned on the site (saves and hides) don't reach the alerts.
- [ ] **The profile must be pasted into a GitHub secret** and updated there whenever it
  changes on the site.
- [ ] **Browser notifications only work with the site open**; there's no push service.
- [ ] **Not tested with a real Telegram bot here** (no token in this cloud). Sending and
  `--setup` are tested against Telegram's documented responses.
- [x] **A failed Telegram send was not retried** once the job was over 2 hours old. It is now
  retried every run for a day.
- [x] **Alerts called every job "remote".** Fixed.

## Phase 9: Gmail tracking

- [ ] **The rules are tuned on sample emails, not a real inbox.** Expect some misses on
  the first run, such as an odd sender name read as the company, or a polite rejection
  that doesn't use the usual phrases. Uncertain emails go to "To do today", not
  straight to a card.
- [ ] **English only.** The wording rules are English phrases.
- [ ] **Company names come from the wording or the sender.** "Priya from Acme" works;
  an email from a recruiting agency names the agency, not the client.
- [ ] **Matching uses the company name.** "Acme" matches "Acme Technologies Pvt Ltd",
  but a brand that differs from the legal name (an email from "Alphabet" for a Google card)
  doesn't match, and waits in the inbox.
- [ ] **Not run in a real Google account here** (that needs your login). The script is
  tested with fake Gmail objects; whether the browser can read it directly (CORS) or uses
  the JSONP fallback is only known after your first deployment.
- [ ] **Setup takes about 10 minutes and shows Google's "unverified app" screen**, because
  the script is your own copy, not a published app.
- [ ] **The tracker still lives in one browser.** Each browser that has the link applies
  the same emails. Manual moves follow only with Google Drive sync.

## Job alert emails

- [ ] **Untested on real alert emails.** The rules were made from invented samples. A site whose
  layout differs gives no jobs, or a wrong company or place.
- [ ] **Some links open the email, not the job.** Sites that send links through a click counter
  hide the job's address, and we do not follow links to find it.
- [ ] **The careers-page version is found by exact company name and a similar title.** A brand that
  differs from the legal name stays "Unverified", and jobs older than 7 days are not in our feed.

## Hiring posts

- [x] **Tavily works with a real key** (first run 2026-12-22: 22 LinkedIn posts read, 15 kept).
- [ ] **Exa and Reddit are untested with real keys.** They follow each API's documented shape.
- [ ] **Exa is off, although its key is set**: its public terms do not allow showing results without its
  written OK.
- [ ] **Reddit may refuse a key.** New API apps need Reddit's approval.
- [ ] **Posts are collected for software jobs only** (`data/post_queries.yaml`). Marketing, HR, finance
  and other profiles see none, and the page sends them to the LinkedIn search.
- [ ] **Search engines see only some public posts**, often hours or days late, so this is not
  every LinkedIn or X hiring post. The one-click searches on the page cover the rest.
- [ ] **Company and role are read by rules**, so some rows say "Company named in the post".

- [ ] **The new searches (many roles, first-person wording) are untested with the real key**, because the
  key is only given to runs on main. Look at the first runs after the merge.
- [ ] **LinkedIn posts are judged by a short snippet and their address.** We never open LinkedIn, so a
  recruiter who writes like a founder still gets through.

## Timers

- [ ] **Data can be 2 to 5 hours old on a quiet day**, and was 6.7 hours old once. GitHub decides when
  scheduled runs start. Steady hourly runs need the owner to set up one of the free outside timers in
  docs/deploy.md.
- [ ] **The site does not show the "too old" warning yet.** `jobs.json` carries `data_status` for it; until
  the page reads it, the warning is only in the Actions tab.
- [ ] **The saved job history is a 32 MB file** and grows with every board added. GitHub refuses files
  over 100 MB.

## Links and duplicates (checked 2026-12-24)

- [ ] **About 1 in 100 links is dead**: 2 of 224 random live jobs that could be opened. Seven more, on Gem,
  could not be tested because its whole site was down. Eightfold and Phenom pages always contain the
  words "expired" or "has been filled", so for those only the hiring system's own list says a job is open.
- [x] **An employer listed under two names showed some jobs twice** (Coupang, AlphaSense, AQR). Now one
  copy is kept.

## Privacy

- [x] **Independent security review of sign-in, keys and setup** (2026-12-24): 15 findings, fixed with tests
  (`web/src/lib/*.test.ts`, `web/e2e/tabs.cjs`). The worst: a second open tab could delete synced jobs, and
  switching Google accounts could mix two people's data.
- [ ] **The browser checks in `web/e2e/` run by hand**, not in CI.
- [ ] **Two edits in two tabs within the same few thousandths of a second** can still lose one of them.
- [ ] **Older commits show the owner's own email address** as their author. New ones can hide it: GitHub > Settings >
  Emails > Keep my email addresses private.
- [ ] **A few job ads in the saved job history hold a recruiter's email or phone**, as the company published them.

## Company logos

- [ ] **Some companies have no usable icon** (blocked by robots.txt, too small, or drawn only
  with JavaScript). They keep the initials.
- [ ] **A site icon is not always the full logo**; it is the small mark the company chose for
  browser tabs and phone screens.

## Overview

- [ ] **The jobs file is 1.1 MB (10 MB unpacked).** On a slow phone the jobs need about 11 seconds;
  the rest of the page shows after 1.5. A smaller first file with only the newest jobs would fix it.
- [ ] **Without a profile, "New jobs for beginners" can hold any kind of work**, since we know nothing
  about the visitor.
- [ ] **"To do today" lives in one browser**, like the tracker: ticks on the phone don't show on the
  laptop.
- [ ] **The message to a startup is a draft from rules.** It quotes the startup's own one-liner
  and a pitch from your files; the reason you like them is left as a [bracket] for you.
- [ ] **No reply tracking for startups you write to.** Add them to the tracker by hand.

## Companies found on 2026-12-22

- [x] **5,942 Oracle and Zoho boards from the Brian's Job Search catalog waited to be checked.** Done on
  2026-12-24 (docs/ats-notes.md): only employers with a recent, not senior job in India in software,
  data, AI, product or a Founder's Office were taken, each once.

- [ ] **About 3,400 leads are still pending in the saved list** (2026-12-23). 5,000 leads were
  checked that day in test runs, which do not save the list, so the daily run (up to 1,500 a day)
  will ask some of them again.
- [ ] **427 of the companies added on 2026-12-23 have no website we could confirm**, mostly on Keka
  and Zoho Recruit.
- [ ] **3,129 of 18,191 jobs have no posting date** (2026-12-24: Zoho Recruit 2,492, Freshteam 542, plain
  careers pages the rest); it was 1,613 before the new Zoho boards. The employer still lists them as
  open. They show for 30 days after we first see them, so some are older than they look.
- [ ] **144 of the 178 new Zoho employers have no website we could confirm.** Their names were only
  skimmed for oddities, not checked one by one.
- [ ] **Agencies were partly judged by name.** Nine were taken out by hand on 2026-12-23; others
  may remain.
- [ ] **Some company names are just the address of their board** ("Thf", "Astpl", "Aga"): Keka does
  not give a name, and those companies have no website we could confirm.
- [ ] **25 random new companies were read by hand**: no scams, no staffing agencies. An agency that
  neither says so in its name nor writes "our client" still gets through (GeekSoft Consulting
  might be one).

## Quicker applying (2026-12-26)

- [ ] **Answers on the form were tried on practice forms with a pretend AI only.** How human they sound depends on the
  model; the words most typical of AI are asked to be rewritten once, not blocked.
- [ ] **The JobScoop tab must stay open** while answers are written, because the AI key lives only there. Chrome slows a
  hidden tab after five minutes, so late answers can take up to a minute.
- [ ] **Only the first school on a form gets dates.** Workday-style forms are still not supported.
