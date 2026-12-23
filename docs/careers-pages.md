# Companies outside hiring systems

`check` looks over a company's website (`pipeline/careers.py`) and takes the first of:

1. a hiring system we read (Greenhouse, Lever, Ashby, Gem, Keka, Zoho Recruit, ...);
2. job data (JSON-LD) on its careers page (`careers_page`);
3. a plain list of jobs on its careers page (`careers_list`, `pipeline/fetchers/joblist.py`).

Otherwise it says why, and the run prints the totals and names the hiring systems it met but
cannot read. When we learn to read one, the websites that use it are checked again.

## Plain job lists

Accepted only when the page links titles that name a role ("Backend Engineer", not
"Engineering" or "Meet our engineers"), most links beside them are jobs too, and up to three
job pages load, repeat the title and read like a job post. A page listing other employers'
jobs is refused. If a list later disappears, the run reports an error and closes nothing,
unless the page says there are no openings.

These pages give no posting date. Jobs on the first visit show "Date unknown"; a title that
appears later counts from when we first saw it. The job says so under "Why you can trust it".

## Hand check, 2026-12-23

Two checks of 1,565 websites (1,160 YC, 405 startups we knew, most of the India ones
included) accepted **55 sites** by their plain list. I read the titles, places, addresses and
opening words of up to five jobs per site from the run logs:

- **54 of 55 right**: the titles are real roles and lead to that job's page. All 7 from the
  startups list are right (Atomicwork, Kaleidofin and Rivet Dating among them).
- **1 wrong**: Standout, which lists other companies' jobs. It is refused since.
- An earlier version accepted 60 and got 5 wrong: three such platforms, and two sites where one
  job's page was taken for the list.
- **Places are weaker than titles**: about a third of the sites give none beside the title, so
  it is read from the job's page, or stays empty. A job with no place is not shown for India.

This was judged from what the run logged, not by opening each site, and says nothing about the
good pages we refused.

## What stays out of reach

Of the 1,565 websites, about 690 had no careers page we could find, 300 had one with no list
we accept, 70 are drawn by JavaScript, and 128 send people to YC's own job page, which its
terms do not let us read (docs/weaknesses.md).
