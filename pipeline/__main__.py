"""Command line entry point: `python -m pipeline <command>`."""

from __future__ import annotations

import argparse
import json
import sys
from collections import Counter
from datetime import UTC, datetime
from pathlib import Path

from pipeline.config import CACHE_DIR, DATA_DIR, ROOT, VERSION, load_settings
from pipeline.models import ALL_MODELS

COMPANIES_FILE = DATA_DIR / "companies.yaml"
STATE_FILE = DATA_DIR / "state" / "jobs_state.json.gz"
FEED_FILE = DATA_DIR / "jobs.json"
PROFILE_DIR = ROOT / "profile"
PROFILE_FILE = PROFILE_DIR / "profile.yaml"
LEADS_FILE = DATA_DIR / "state" / "leads.json.gz"
GUESSES_FILE = DATA_DIR / "state" / "guesses.json.gz"

STARTUPS_FILE = DATA_DIR / "startups.json"
OPPORTUNITIES_LIST = DATA_DIR / "opportunities.yaml"
OPPORTUNITIES_FILE = DATA_DIR / "opportunities.json"
OPPORTUNITIES_SEEN = DATA_DIR / "state" / "opportunities_seen.json"
NEWS_FILE = DATA_DIR / "news.json"
LAST_FETCH = DATA_DIR / "state" / "last_fetch.json"
POSTS_FILE = DATA_DIR / "posts.json"
POSTS_STATE = DATA_DIR / "state" / "posts_state.json"
LOGOS_FILE = DATA_DIR / "logos.json"
ALERTS_STATE = DATA_DIR / "state" / "alerts.json"


def cmd_info(_: argparse.Namespace) -> int:
    s = load_settings()
    print(f"JobScoop {VERSION}")
    print(f"User-Agent: {s.user_agent}")
    print(f"Data dir:   {DATA_DIR}")
    print(f"LLM:        {'configured' if s.llm_enabled else 'not configured (optional)'}")
    return 0


def cmd_schema(_: argparse.Namespace) -> int:
    """Print the JSON Schema of every data model (used later to type the web app)."""
    schemas = {name: model.model_json_schema() for name, model in ALL_MODELS.items()}
    print(json.dumps(schemas, indent=2))
    return 0


def cmd_jobs(args: argparse.Namespace) -> int:
    from pipeline import companies as comp
    from pipeline import jobs
    from pipeline.http import PoliteClient

    settings = load_settings()
    now = datetime.now(UTC)
    with PoliteClient(settings.user_agent, cache_dir=CACHE_DIR / "http") as client:
        listed = comp.load_companies(COMPANIES_FILE)
        watch, problems = comp.resolve_watchlist(client, comp.load_watchlist(PROFILE_FILE))
        for problem in problems:
            print(f"watchlist: {problem}")
        companies = comp.merge_lists(watch, listed)
        if args.only:
            wanted = {o.lower() for o in args.only}
            companies = [
                c for c in companies if c.id in wanted or (c.ats_slug or "").lower() in wanted
            ]
        if args.limit:
            companies = companies[: args.limit]
        if not companies:
            print(f"No companies to check. Add some to {COMPANIES_FILE} (or run `seed`).")
            return 1
        print(f"Checking {len(companies)} boards ({len(watch)} from your watchlist)...")
        always = {f"{c.ats}:{c.ats_slug}" for c in watch}
        report, feed = jobs.run(
            client,
            companies,
            STATE_FILE,
            FEED_FILE,
            now,
            args.workers,
            args.include_dead,
            check_all=args.all or bool(args.only),
            always=always,
            region=settings.region,
            quick=args.quick,
        )
    if not (args.only or args.limit):
        jobs.save_last_fetch(LAST_FETCH, now, quick=args.quick)
    jobs.add_status(FEED_FILE, LAST_FETCH, now)
    print_report(report)
    if args.fresh:
        by_id = {c.id: c for c in companies}
        print(f"\nFresh jobs (last {args.fresh:g}h):")
        lines = list(jobs.fresh_lines(feed, by_id, args.fresh, now))
        print("\n".join(lines) if lines else "  none right now")
    return 0


def cmd_rebuild(_: argparse.Namespace) -> int:
    """Rewrite jobs.json from the saved job history, without fetching."""
    from pipeline import companies as comp
    from pipeline import jobs

    listed = comp.merge_lists(comp.load_companies(COMPANIES_FILE))
    done = jobs.rebuild(listed, STATE_FILE, FEED_FILE, load_settings().region)
    if done is None:
        print("No job history yet. Run `python -m pipeline jobs` first.")
        return 1
    print(f"Feed: {done[1]} jobs from the history last updated {done[0]:%Y-%m-%d %H:%M} UTC")
    jobs.add_status(FEED_FILE, LAST_FETCH, datetime.now(UTC))
    return 0


def cmd_fetch_due(_: argparse.Namespace) -> int:
    """Print "true", "quick" or "false": what the next run should fetch (for pages.yml)."""
    from pipeline import jobs

    print(jobs.fetch_mode(LAST_FETCH, datetime.now(UTC)))
    return 0


def cmd_stale(_: argparse.Namespace) -> int:
    """One warning per kind of data that is older than it may get (for pages.yml)."""
    from pipeline import jobs

    now = datetime.now(UTC)
    lines = jobs.stale(jobs.data_status(DATA_DIR, LAST_FETCH, now), now)
    print("\n".join(f"::warning title=Old data::{x}" for x in lines) or "All data is recent.")
    return 0


def cmd_merge_companies(args: argparse.Namespace) -> int:
    """Put the companies a run added (in `mine`, not in `base`) on the current list."""
    from pipeline import companies as comp

    base, mine = comp.load_companies(args.base), comp.load_companies(args.mine)
    now_listed = comp.load_companies(COMPANIES_FILE)
    merged, added = comp.add_new(now_listed, base, mine)
    if merged != now_listed:
        comp.save_companies(merged, COMPANIES_FILE)
    print(added)
    return 0


def print_report(report) -> None:
    m = report.merge
    dead = f", skipped {report.skipped_dead} dead" if report.skipped_dead else ""
    if report.skipped_quiet:
        dead += f", {report.skipped_quiet} boards not due"
    print(f"Boards: {dict(report.boards)}{dead}")
    print(
        f"Jobs: {report.open_jobs} open, {len(m.new)} new, {len(m.closed)} closed, "
        f"{len(m.reposts)} reposts, {len(m.reopened)} reopened"
    )
    print(
        f"Feed: {report.feed_jobs} jobs in {FEED_FILE.name} | fresh: {report.fresh_24h} in 24h, "
        f"{report.fresh_48h} in 48h | took {report.seconds:.0f}s"
    )
    if report.timings:
        print("Time: " + ", ".join(f"{k} {v:.0f}s" for k, v in sorted(report.timings.items())))
    for err in report.errors[:10]:
        print(f"  error: {err}")


def cmd_seed(args: argparse.Namespace) -> int:
    from pipeline import seed
    from pipeline.http import PoliteClient

    settings = load_settings()
    with PoliteClient(settings.user_agent, cache_dir=CACHE_DIR / "http", timeout=20) as client:
        candidates = []
        if args.source in ("curated", "all"):
            candidates += seed.curated_candidates(DATA_DIR / "seed_curated.yaml")
        if args.source in ("yc", "all"):
            candidates += seed.yc_candidates(client)
        if args.limit:
            candidates = candidates[: args.limit]
        print(f"Looking for job boards on {len(candidates)} company websites...")
        report = seed.run(
            client,
            candidates,
            COMPANIES_FILE,
            DATA_DIR / "companies_review.yaml",
            args.guess,
            args.workers,
        )
    print(
        f"Linked from website: {len(report.linked)} | guessed and confirmed: "
        f"{len(report.guessed)} | needs review: {len(report.review)} | "
        f"no board found: {len(report.missing)}"
    )
    print(f"Wrote {COMPANIES_FILE}")
    return 0


def cmd_discover(args: argparse.Namespace) -> int:
    from pipeline import discover as d
    from pipeline.http import PoliteClient
    from pipeline.startups.run import older_path

    settings = load_settings()
    now = datetime.now(UTC)
    sources = {
        "registry": d.registry_leads,
        "catalog": d.catalog_leads,
        "commoncrawl": lambda c: d.commoncrawl_leads(c, seen=d.crawls_read(leads)),
        "workable": lambda c: d.workable_leads(c, leads, now),
        "curated": lambda _: d.curated_leads(DATA_DIR / "seed_curated.yaml"),
        "hn": d.hn_leads,
        "yc": d.yc_leads,
        "startups": lambda _: d.startup_leads([STARTUPS_FILE, older_path(STARTUPS_FILE)]),
    }
    wanted = list(sources) if args.source == "all" else [args.source]
    leads = d.load_leads(LEADS_FILE)
    with PoliteClient(settings.user_agent, cache_dir=CACHE_DIR / "http") as client:
        for name in wanted:
            try:
                found = sources[name](client)
            except Exception as exc:  # one broken source should not stop the others
                print(f"{name}: failed ({type(exc).__name__}: {exc})")
                continue
            new = d.add_leads(leads, found, now)
            print(f"{name}: {len(found)} boards found, {new} new")
    d.save_leads(leads, LEADS_FILE)
    pending = sum(lead.status == "pending" for lead in leads.values())
    print(f"Leads: {len(leads)} total, {pending} waiting for `check`")
    print("\n".join(d.lead_table(leads)))
    return 0


def cmd_import_leads(args: argparse.Namespace) -> int:
    """Merge leads and website guesses that dry runs saved as downloads into ours."""
    from pipeline import companies as comp
    from pipeline import discover as d

    now = datetime.now(UTC)
    leads = d.load_leads(LEADS_FILE)
    listed = {(c.ats, (c.ats_slug or "").lower()) for c in comp.load_companies(COMPANIES_FILE)}
    guesses = d.GuessCache(GUESSES_FILE, now)
    for folder in args.folders:
        took = d.import_leads(leads, d.load_leads(folder / "leads.json.gz"), listed)
        theirs = d.GuessCache(folder / "guesses.json.gz", now).sites
        for domain, seen in theirs.items():
            if seen["at"] > guesses.sites.get(domain, {}).get("at", ""):
                guesses.sites[domain] = seen
        print(f"{folder}: took {sum(took.values())} leads {dict(took)}, {len(theirs)} guesses")
    if args.recheck:
        print(f"To check again: {d.recheck(leads, args.recheck)}")
    d.save_leads(leads, LEADS_FILE)
    guesses.save()
    pending = sum(d.due(lead, now) for lead in leads.values())
    print(f"Leads: {len(leads)} total, {pending} due for `check`")
    return 0


def _with_startups(feed: dict) -> None:
    """Company stage and size from data/startups.json, when that file is there."""
    from pipeline.match import add_startup_facts

    if STARTUPS_FILE.exists():
        startups = json.loads(STARTUPS_FILE.read_text(encoding="utf-8")).get("startups", [])
        add_startup_facts(feed.get("companies", {}), startups)


def cmd_match(args: argparse.Namespace) -> int:
    """Rank data/jobs.json against profile/profile.yaml (local mode, PRD 6.6)."""
    from pipeline.match import rank
    from pipeline.profile import load_profile

    profile, notes = load_profile(args.profile)
    for note in notes:
        print(f"profile: {note}")
    if profile is None:
        print(f"No profile at {args.profile}. Copy profile.example/ to profile/ first.")
        return 1
    if not FEED_FILE.exists():
        print(f"No {FEED_FILE}. Run `python -m pipeline jobs` first.")
        return 1
    feed = json.loads(FEED_FILE.read_text(encoding="utf-8"))
    now = datetime.fromisoformat(feed["generated_at"]) if args.at_feed_time else datetime.now(UTC)
    _with_startups(feed)
    ranked = rank(feed, profile, now)
    kept = [(j, m) for j, m in ranked if m.ok]
    print(f"{len(kept)} of {len(ranked)} jobs pass your filters. Top {args.top}:\n")
    names = feed.get("companies", {})
    for job, m in (ranked if args.all else kept)[: args.top]:
        name = names.get(job["company_id"], {}).get("name", job["company_id"])
        flag = "" if m.ok else f"  [out: {m.why_not}]"
        print(f"{m.score:>3}  {job['title'][:58]:58} | {name[:22]:22}{flag}")
        print(f"     {' · '.join(m.reasons[:5])}")
        if m.gaps:
            print(f"     {' · '.join(m.gaps[:3])}")
    if args.why_out:
        from collections import Counter

        counts = Counter((m.why_not or "").split(" (")[0] for _, m in ranked if not m.ok)
        print("\nFiltered out:")
        for why, n in counts.most_common():
            print(f"  {n:>5}  {why}")
    return 0


def cmd_startups(args: argparse.Namespace) -> int:
    """Hidden startups (PRD 6.7) -> data/startups.json."""
    from collections import Counter

    from pipeline import companies as comp
    from pipeline import state as state_mod
    from pipeline.http import PoliteClient
    from pipeline.llm import from_settings
    from pipeline.profile import load_profile
    from pipeline.startups import hidden
    from pipeline.startups import run as srun

    settings = load_settings()
    now = datetime.now(UTC)
    companies = comp.load_companies(COMPANIES_FILE)
    profile, _ = load_profile(args.profile)
    skip = profile.company_preferences.skip_as_hidden if profile else []
    rules = hidden.HiddenRules(skip=frozenset(srun.merge.name_key(n) for n in skip))
    open_roles: Counter = Counter()
    if STATE_FILE.exists():
        open_roles.update(j.company_id for j in state_mod.load(STATE_FILE).open_jobs())
    feed_jobs: dict[str, list[str]] = {}
    if FEED_FILE.exists():
        for j in json.loads(FEED_FILE.read_text(encoding="utf-8")).get("jobs", []):
            feed_jobs.setdefault(j["company_id"], []).append(j["id"])
    llm = None if args.no_llm else from_settings(settings, CACHE_DIR / "llm")
    report = srun.Report()
    archive = srun.load_archive(args.out)
    with PoliteClient(settings.user_agent, cache_dir=CACHE_DIR / "http", timeout=30) as client:
        mentions, report.problems = srun.collect(
            client, companies, now, settings.contact, llm, archive
        )
    report.mentions.update(m.source.publisher for m in mentions)
    report.llm_calls = llm.calls if llm else 0
    startups = srun.build(mentions, companies, now, rules, open_roles, feed_jobs, archive)
    srun.write(args.out, startups, report, now, archive.publishers)
    new = [s for s in startups if s.first_seen_at == now]
    hidden_n = sum(s.hidden for s in startups)
    boards = sum(bool(s.board) for s in startups)
    print(f"Mentions: {sum(report.mentions.values())} from {len(report.mentions)} sources")
    for pub, n in report.mentions.most_common():
        print(f"  {n:>5}  {pub}")
    print(f"Startups: {len(startups)} ({hidden_n} hidden, {boards} with a job board we check)")
    india = sum(s.region == "india" for s in startups)
    print(
        f"New this run: {len(new)} ({sum(s.baseline for s in new)} from a list read for the "
        f"first time); {india} in India"
    )
    print(f"LLM: {'off' if not llm or not llm.enabled else f'{report.llm_calls} calls'}")
    for p in report.problems:
        print(f"  problem: {p}")
    for s in [s for s in startups if s.hidden][: args.top]:
        print(
            f"{s.hidden_score:>3}  {s.name[:30]:30} {s.region:8} {s.stage or '-':12} "
            f"{'; '.join(s.hidden_reasons[:3])}"
        )
    return 0


def cmd_opportunities(args: argparse.Namespace) -> int:
    """Programs, hackathons and good first issues -> data/opportunities.json."""
    import os

    from pipeline.http import PoliteClient
    from pipeline.opportunities import run as orun

    settings = load_settings()
    now = datetime.now(UTC)
    token = os.getenv("GITHUB_TOKEN", "").strip()
    with PoliteClient(settings.user_agent, cache_dir=CACHE_DIR / "http", timeout=30) as client:
        items, report = orun.collect(client, OPPORTUNITIES_LIST, now, token)
    items = orun.keep_last(items, orun.load(args.out), report, now)
    orun.mark_new(items, args.seen, now)
    orun.write(args.out, items, report, now)
    kinds: dict[str, int] = {}
    for o in items:
        kinds[o.kind] = kinds.get(o.kind, 0) + 1
    print(f"Opportunities: {len(items)} ({', '.join(f'{n} {k}' for k, n in kinds.items())})")
    count = Counter("unconfirmed" if o.status == "unknown" else o.status for o in items)
    print(f"Status: {', '.join(f'{n} {k}' for k, n in count.most_common())}")
    print(f"Checked: {', '.join(report.checked) or 'nothing'}")
    for p in report.problems:
        print(f"  problem: {p}")
    for o in items:
        if o.kind != "issue":
            when = o.deadline or o.starts_at or o.opens_at
            day = when.date().isoformat() if when else "-"
            print(f"  {o.status:9} {day:10}  {o.name[:50]:50} {o.location}")
    return 0


def cmd_news(args: argparse.Namespace) -> int:
    """Tech news of the last week, grouped into stories -> data/news.json."""
    from pipeline import technews
    from pipeline.http import PoliteClient
    from pipeline.llm import from_settings

    settings = load_settings()
    now = datetime.now(UTC)
    llm = None if args.no_llm else from_settings(settings, CACHE_DIR / "llm")
    with PoliteClient(settings.user_agent, cache_dir=CACHE_DIR / "http", timeout=30) as client:
        items, report = technews.collect(client)
        if not items:
            print(f"No source answered ({report.problems}). Kept the previous file.")
            return 1
        found = technews.stories(technews.refresh(items, technews.load(args.out)), now)
        technews.describe(client, found)
    top = technews.rank(found)
    technews.summarize(top, llm)
    technews.write(args.out, top, report, now)
    print(f"Fetched: {report.fetched}; kept {len(top)}")
    for p in report.problems:
        print(f"  problem: {p}")
    for it in top:
        head = f"{technews.day_of(it)} {it.score:5.1f} {it.kind:7} {it.source[:11]:11}"
        print(f"  {head} {it.title[:70]}")
    return 0


def cmd_tailor(args: argparse.Namespace) -> int:
    """Resume, note, cover letter and outreach drafts for one job."""
    from pipeline.http import PoliteClient
    from pipeline.llm import from_settings
    from pipeline.tailor import run as trun

    settings = load_settings()
    with PoliteClient(settings.user_agent, cache_dir=CACHE_DIR / "http") as client:
        if args.job:
            job = trun.job_from_feed(args.job, client=client)
        elif args.url:
            job = trun.job_from_page(client.get(args.url).text, args.url, args.title, args.company)
        else:
            job = trun.Job(args.title, args.company, Path(args.jd).read_text(encoding="utf-8"))
    inputs = trun.load_inputs(PROFILE_DIR)
    llm = None if args.no_llm else from_settings(settings, CACHE_DIR / "llm")
    result = trun.tailor(job, inputs, llm, compile_pdf=not args.no_pdf)
    out = args.out or PROFILE_DIR / "tailored" / trun.slug(f"{job.company} {job.title}")
    for path in trun.write_outputs(result, out):
        print(f"  wrote {path}")
    pages = f"{result.pages} page(s) with {result.engine}" if result.pages else result.compile_error
    print(f"Resume: {pages or 'not compiled'}; cut {len(result.tailored.cut)} line(s) to fit")
    if result.short:
        print(f"  {result.short}")
    for line in result.notes:
        print(f"  {line}")
    for line in result.refused:
        print(f"  LLM: {line}")
    return 0 if result.pages in (1, None) else 1


def cmd_serve(args: argparse.Namespace) -> int:
    """Local API for the web app's Tailor button (127.0.0.1 only)."""
    from pipeline.http import PoliteClient
    from pipeline.llm import from_settings
    from pipeline.tailor.server import App, serve

    settings = load_settings()
    llm = None if args.no_llm else from_settings(settings, CACHE_DIR / "llm")
    with PoliteClient(settings.user_agent, cache_dir=CACHE_DIR / "http") as client:
        serve(App(PROFILE_DIR, client, llm), args.port)
    return 0


def cmd_alerts(args: argparse.Namespace) -> int:
    """Telegram message for strong fresh matches; --setup finds your chat id."""
    import os

    import httpx

    from pipeline import alerts
    from pipeline.profile import load_profile

    load_settings()  # reads .env
    token = os.getenv("TELEGRAM_BOT_TOKEN", "").strip()
    chat_id = os.getenv("TELEGRAM_CHAT_ID", "").strip()
    with httpx.Client(timeout=20) as client:
        if args.setup:
            if not token:
                print("Set TELEGRAM_BOT_TOKEN first (from @BotFather), then message your bot.")
                return 1
            try:
                found = alerts.chats(client, token)
            except RuntimeError as e:
                print(f"{e}. Check the token from @BotFather.")
                return 1
            if not found:
                print(
                    "No messages yet. Send your bot any message in Telegram, then run this again."
                )
            for cid, name in found:
                print(f"TELEGRAM_CHAT_ID={cid}   ({name})")
            return 0
        profile, notes = load_profile(args.profile)
        if profile is None:
            print(f"No profile at {args.profile}: no alerts. ({'; '.join(notes)})")
            return 0
        feed = json.loads(FEED_FILE.read_text(encoding="utf-8"))
        now = (
            datetime.fromisoformat(feed["generated_at"]) if args.at_feed_time else datetime.now(UTC)
        )
        _with_startups(feed)
        min_score = args.min_score or int(os.getenv("ALERT_MIN_SCORE") or 70)
        sent = alerts.load_sent(ALERTS_STATE, now)
        found = alerts.pick(feed, profile, now, sent, min_score)
        print(f"Strong fresh matches (score >= {min_score}): {len(found)}")
        for a in found:
            print(f"  {a.match.score:>3}  {a.job['title'][:60]} | {a.company}")
        if not found:
            return 0
        text = alerts.message(found, os.getenv("JOBSCOOP_SITE", "").strip())
        if args.dry_run or not (token and chat_id):
            print("" if args.dry_run else "No TELEGRAM_BOT_TOKEN / TELEGRAM_CHAT_ID: not sent.")
            print(text)
            return 0
        try:
            alerts.send(client, token, chat_id, text, silent=alerts.quiet(now))
        except (RuntimeError, httpx.HTTPError) as e:
            print(f"Not sent: {e}. These jobs will be tried again next run.")
            alerts.mark(sent, found, now, ok=False)
            alerts.save_sent(ALERTS_STATE, sent)
            return 1
    alerts.mark(sent, found, now, ok=True)
    alerts.save_sent(ALERTS_STATE, sent)
    print(f"Sent to Telegram{' (silently, night time)' if alerts.quiet(now) else ''}.")
    return 0


def cmd_posts(args: argparse.Namespace) -> int:
    """Hiring posts from Hacker News, Reddit and search APIs -> data/posts.json."""
    import httpx

    from pipeline.http import PoliteClient
    from pipeline.posts import run
    from pipeline.posts.budget import Budget
    from pipeline.posts.queries import load_config, with_profile
    from pipeline.profile import load_profile

    settings = load_settings()
    now = datetime.now(UTC)
    profile, _ = load_profile(PROFILE_FILE)
    config = with_profile(load_config(), profile)
    budget = Budget.load(POSTS_STATE, config["budget"])
    with (
        PoliteClient(settings.user_agent, cache_dir=CACHE_DIR / "http") as client,
        httpx.Client(headers={"User-Agent": settings.user_agent}, timeout=30) as http,
    ):
        try:
            raws, report = run.collect(client, http, run.Keys.from_env(), config, budget, now)
        finally:
            budget.save(POSTS_STATE)  # even after a crash: those searches were used
    report.serial = run.load_serial(args.out)
    rows = run.assemble(raws, run.load(args.out), now, report, config.get("sites"))
    if not rows and "ok" not in report.status.values():
        print(f"No source answered: {report.status}. Kept the previous file.")
        return 1
    run.write(args.out, rows, report, now)
    print(f"Hiring posts: {len(rows)} in {args.out.name}")
    for name, status in report.status.items():
        left = f", {budget.left(name, now)} searches left this month" if name in budget.used else ""
        print(f"- {run.LABELS[name]}: {status} ({report.found[name]} read{left})")
    print("Dropped: " + ", ".join(f"{n} {why}" for why, n in report.dropped.most_common()))
    return 0


def cmd_logos(args: argparse.Namespace) -> int:
    """Company logos from the companies' own sites -> data/logos.json."""
    from pipeline import companies as comp
    from pipeline import jobs, logos, state
    from pipeline.http import PoliteClient

    settings = load_settings()
    now = datetime.now(UTC)
    listed = comp.load_companies(COMPANIES_FILE)
    if FEED_FILE.exists():
        feed = json.loads(FEED_FILE.read_text(encoding="utf-8"))
    else:  # in GitHub Actions only the job history is kept, so work the feed out from it
        by_id = {c.id: c for c in listed}
        rows = jobs.feed(state.load(STATE_FILE), by_id, now, settings.region)
        used = sorted({j.company_id for j in rows})
        feed = {
            "companies": {
                i: {"name": by_id[i].name, "website": str(by_id[i].website or "")} for i in used
            }
        }
    targets = logos.targets_from(
        feed,
        logos.read_json(STARTUPS_FILE, "startups"),
        logos.read_json(DATA_DIR / "posts.json", "posts"),
        listed,
    )
    have = logos.load(args.out, now)
    with PoliteClient(settings.user_agent) as client:
        report = logos.run(client, targets, have, now, args.limit, args.workers)
    logos.save(args.out, have)
    print(
        f"Logos: {len(have.logos)} for {len(targets)} companies | asked {report.asked} sites, "
        f"found {report.found}, {report.left} left for the next run"
    )
    print("No logo: " + ", ".join(f"{n} {why}" for why, n in report.why.most_common()))
    return 0


def _counts(c) -> str:
    return ", ".join(f"{k} {n}" for k, n in c.most_common())


def cmd_check(args: argparse.Namespace) -> int:
    from pipeline import discover as d
    from pipeline.http import PoliteClient

    settings = load_settings()
    now = datetime.now(UTC)
    if not LEADS_FILE.exists():
        print("No leads yet. Run `python -m pipeline discover` first.")
        return 1
    print(f"Checking up to {args.limit} leads, saving every {args.save_every}...", flush=True)
    with PoliteClient(settings.user_agent, cache_dir=CACHE_DIR / "http", timeout=20) as client:
        report = d.run_check(
            client,
            LEADS_FILE,
            COMPANIES_FILE,
            now,
            args.limit,
            args.workers,
            args.save_every,
            guesses_path=GUESSES_FILE,
            guess=not args.no_guess,
            only=args.system,
            source=d.source_tag(args.source),
        )
    for ats, counts in sorted(report.results.items()):
        print(f"{ats}: {dict(counts.most_common())}")
        for status in counts:
            print(f"  {status}: {', '.join(report.examples[f'{ats} {status}'])}")
    if report.lists:
        print("Plain job lists accepted (titles read from the page):")
        print("\n".join(f"  {line}" for line in report.lists))
    if report.why_none:
        print("Websites with no board we can read: " + _counts(report.why_none))
        print("Boards on systems we do not read: " + ", ".join(sorted(report.unread)))
    print(f"Checked {report.checked} leads: {dict(report.statuses)}")
    print(
        f"Added {report.verified + report.unverified} companies "
        f"({report.verified} verified, {report.unverified} not verified yet; "
        f"{report.guessed} found by a verified website guess). "
        f"{report.remaining} leads still to check. {report.tagged} listed companies marked as YC."
    )
    total = sum(int(x.rsplit(" ", 1)[1]) for x in report.india)
    print(f"India jobs of the last 30 days (or undated) on added boards: {total}")
    print("  " + ", ".join(report.india))
    print(
        f"Added by system: {dict(report.by_ats)} | guessed websites visited: {report.sites_asked}"
    )
    return 0


def cmd_intake(args: argparse.Namespace) -> int:
    """The three steps of the "Add a company" workflow."""
    import os
    from dataclasses import asdict

    from pipeline import companies as comp
    from pipeline import intake
    from pipeline.http import PoliteClient

    if args.step == "check":
        event = json.loads(Path(os.environ["GITHUB_EVENT_PATH"]).read_text(encoding="utf-8"))
        listed = comp.load_companies(COMPANIES_FILE)
        with PoliteClient(load_settings().user_agent, timeout=20) as client:
            result = intake.run_check(client, event, datetime.now(UTC), listed)
        args.out.write_text(json.dumps(asdict(result)), encoding="utf-8")
        print(f"{result.status}: {result.message}")
        return 0
    result = intake.load_result(args.result)
    if args.step == "add":
        print("added" if intake.add(result, COMPANIES_FILE) else "nothing to add")
    else:
        print(intake.answer(result))
    return 0


def cmd_stats(_: argparse.Namespace) -> int:
    """Companies by hiring system and the jobs held in the job history (markdown)."""
    from pipeline import companies as comp
    from pipeline import state, stats

    listed = comp.load_companies(COMPANIES_FILE)
    st = state.load(STATE_FILE)
    now = datetime.now(UTC)
    print("\n".join(stats.lines(stats.compute(listed, st, now))))
    print(stats.speed_line(st, now))
    if FEED_FILE.exists():
        print("\n".join(stats.feed_lines(json.loads(FEED_FILE.read_text(encoding="utf-8")))))
    return 0


def build_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(prog="python -m pipeline", description="JobScoop pipeline")
    parser.add_argument("--version", action="version", version=f"JobScoop {VERSION}")
    sub = parser.add_subparsers(dest="command", required=True)
    sub.add_parser("info", help="show settings").set_defaults(func=cmd_info)
    sub.add_parser("schema", help="print data model JSON Schema").set_defaults(func=cmd_schema)
    jp = sub.add_parser("jobs", help="fetch jobs into data/jobs.json")
    jp.add_argument("--fresh", type=float, metavar="HOURS", help="print jobs new within HOURS")
    jp.add_argument("--only", nargs="+", metavar="SLUG", help="only these slugs or domains")
    jp.add_argument("--limit", type=int, help="check at most N companies")
    jp.add_argument("--workers", type=int, default=8)
    jp.add_argument("--include-dead", action="store_true", help="retry boards that keep failing")
    jp.add_argument("--all", action="store_true", help="check every board, ignoring the schedule")
    jp.add_argument(
        "--quick", action="store_true", help="only boards with a recent job for your region"
    )
    jp.set_defaults(func=cmd_jobs)
    sub.add_parser("rebuild", help="rewrite data/jobs.json from the job history").set_defaults(
        func=cmd_rebuild
    )
    sub.add_parser(
        "fetch-due", help="what should the next run fetch? (true/quick/false)"
    ).set_defaults(func=cmd_fetch_due)
    sp = sub.add_parser("seed", help="find job boards for companies -> data/companies.yaml")
    sp.add_argument("--source", choices=["curated", "yc", "all"], default="all")
    sp.add_argument("--guess", action="store_true", help="also try slug guesses (slower)")
    sp.add_argument("--limit", type=int, help="check at most N companies")
    sp.add_argument("--workers", type=int, default=16)
    sp.set_defaults(func=cmd_seed)
    dp = sub.add_parser("discover", help="collect job boards to check -> data/state/leads")
    dp.add_argument(
        "--source",
        choices=[
            "registry",
            "catalog",
            "commoncrawl",
            "workable",
            "curated",
            "hn",
            "yc",
            "startups",
            "all",
        ],
        default="all",
    )
    dp.set_defaults(func=cmd_discover)
    sub.add_parser("stale", help="warn about data that is too old").set_defaults(func=cmd_stale)
    mc = sub.add_parser("merge-companies", help="add one run's new companies to the current list")
    mc.add_argument("--base", type=Path, required=True, help="the list that run started from")
    mc.add_argument("--mine", type=Path, required=True, help="the list that run ended with")
    mc.set_defaults(func=cmd_merge_companies)
    ip = sub.add_parser("import-leads", help="merge leads saved by dry runs into ours")
    ip.add_argument("folders", nargs="+", type=Path, help="each holds leads.json.gz")
    ip.add_argument(
        "--recheck", nargs="*", default=[], metavar="RESULT", help="check again: gone, keka:gone"
    )
    ip.set_defaults(func=cmd_import_leads)
    cp = sub.add_parser("check", help="check a batch of leads -> data/companies.yaml")
    cp.add_argument("--limit", type=int, default=300, help="leads to check this run")
    cp.add_argument("--workers", type=int, default=16)
    cp.add_argument("--system", help="only leads of this hiring system, e.g. keka")
    cp.add_argument("--source", help="only leads from this source, e.g. yc")
    cp.add_argument(
        "--save-every", type=int, default=200, help="save progress after every N checks"
    )
    cp.add_argument(
        "--no-guess", action="store_true", help="do not guess websites for leads without one"
    )
    cp.set_defaults(func=cmd_check)
    mp = sub.add_parser("match", help="rank data/jobs.json against your profile")
    mp.add_argument("--profile", type=Path, default=PROFILE_FILE)
    mp.add_argument("--top", type=int, default=20)
    mp.add_argument("--all", action="store_true", help="also list jobs your filters drop")
    mp.add_argument("--why-out", action="store_true", help="count why jobs were dropped")
    mp.add_argument(
        "--at-feed-time", action="store_true", help="score freshness as of the feed's time"
    )
    mp.set_defaults(func=cmd_match)
    stp = sub.add_parser("startups", help="find hidden startups -> data/startups.json")
    stp.add_argument("--profile", type=Path, default=PROFILE_FILE)
    stp.add_argument("--out", type=Path, default=STARTUPS_FILE)
    stp.add_argument("--top", type=int, default=15)
    stp.add_argument("--no-llm", action="store_true", help="rules only, even if an LLM is set")
    stp.set_defaults(func=cmd_startups)
    tp = sub.add_parser("tailor", help="tailored resume + letters for one job")
    src = tp.add_mutually_exclusive_group(required=True)
    src.add_argument("--job", help="job id from data/jobs.json")
    src.add_argument("--url", help="the job's page on the company's careers site")
    src.add_argument("--jd", help="a text file with the job description")
    tp.add_argument("--title", default="", help="job title (with --jd or --url)")
    tp.add_argument("--company", default="", help="company name (with --jd or --url)")
    tp.add_argument("--out", type=Path, help="folder for the files (default profile/tailored/...)")
    tp.add_argument("--no-llm", action="store_true", help="rules only, no LLM rewording")
    tp.add_argument("--no-pdf", action="store_true", help="write .tex only")
    tp.set_defaults(func=cmd_tailor)
    ap = sub.add_parser("alerts", help="Telegram alert for strong fresh matches")
    ap.add_argument("--profile", type=Path, default=PROFILE_FILE)
    ap.add_argument("--min-score", type=int, default=0, help="default ALERT_MIN_SCORE or 70")
    ap.add_argument("--dry-run", action="store_true", help="print the message, don't send")
    ap.add_argument("--setup", action="store_true", help="find your TELEGRAM_CHAT_ID")
    ap.add_argument("--at-feed-time", action="store_true", help="judge freshness as of the feed")
    ap.set_defaults(func=cmd_alerts)
    sp = sub.add_parser("serve", help="local API for the Tailor button (127.0.0.1)")
    sp.add_argument("--port", type=int, default=8765)
    sp.add_argument("--no-llm", action="store_true")
    sp.set_defaults(func=cmd_serve)
    op = sub.add_parser("opportunities", help="programs and hackathons -> opportunities.json")
    op.add_argument("--out", type=Path, default=OPPORTUNITIES_FILE)
    op.add_argument("--seen", type=Path, default=OPPORTUNITIES_SEEN)
    op.set_defaults(func=cmd_opportunities)
    np_ = sub.add_parser("news", help="tech news of the last week -> data/news.json")
    np_.add_argument("--out", type=Path, default=NEWS_FILE)
    np_.add_argument("--no-llm", action="store_true", help="publishers' summaries only")
    np_.set_defaults(func=cmd_news)
    pp = sub.add_parser("posts", help="hiring posts (HN, Reddit, search APIs) -> data/posts.json")
    pp.add_argument("--out", type=Path, default=POSTS_FILE)
    pp.set_defaults(func=cmd_posts)
    lg = sub.add_parser("logos", help="company logos from their own sites -> data/logos.json")
    lg.add_argument("--out", type=Path, default=LOGOS_FILE)
    lg.add_argument("--limit", type=int, default=300, help="sites asked per run")
    lg.add_argument("--workers", type=int, default=8)
    lg.set_defaults(func=cmd_logos)
    ip = sub.add_parser("intake", help="check a company link from a GitHub issue")
    ip.add_argument("step", choices=["check", "add", "answer"])
    ip.add_argument("--out", type=Path, default=Path("intake.json"))
    ip.add_argument("--result", type=Path, default=Path("intake.json"))
    ip.set_defaults(func=cmd_intake)
    sub.add_parser("stats", help="companies by system, open/fresh/India/intern jobs").set_defaults(
        func=cmd_stats
    )
    return parser


def main(argv: list[str] | None = None) -> int:
    args = build_parser().parse_args(argv)
    return args.func(args)


if __name__ == "__main__":
    sys.exit(main())
