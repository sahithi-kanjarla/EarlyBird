"""Command line entry point: `python -m pipeline <command>`."""

from __future__ import annotations

import argparse
import json
import sys
from datetime import UTC, datetime

from pipeline.config import CACHE_DIR, DATA_DIR, ROOT, VERSION, load_settings
from pipeline.models import ALL_MODELS

COMPANIES_FILE = DATA_DIR / "companies.yaml"
STATE_FILE = DATA_DIR / "state" / "jobs_state.json.gz"
FEED_FILE = DATA_DIR / "jobs.json"
PROFILE_FILE = ROOT / "profile" / "profile.yaml"
LEADS_FILE = DATA_DIR / "state" / "leads.json.gz"
GUESSES_FILE = DATA_DIR / "state" / "guesses.json.gz"

# Commands that exist in the PRD but are built in later phases.
PLANNED = {
    "startups": "Phase 5",
    "opportunities": "Phase 6",
    "news": "Phase 6",
}


def cmd_info(_: argparse.Namespace) -> int:
    s = load_settings()
    print(f"Earlybird {VERSION}")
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
        )
    print_report(report)
    if args.fresh:
        by_id = {c.id: c for c in companies}
        print(f"\nFresh jobs (last {args.fresh:g}h):")
        lines = list(jobs.fresh_lines(feed, by_id, args.fresh, now))
        print("\n".join(lines) if lines else "  none right now")
    return 0


def print_report(report) -> None:
    m = report.merge
    dead = f", skipped {report.skipped_dead} dead" if report.skipped_dead else ""
    if report.skipped_quiet:
        dead += f", {report.skipped_quiet} quiet boards wait for their 12-hour slot"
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

    settings = load_settings()
    now = datetime.now(UTC)
    sources = {
        "registry": d.registry_leads,
        "commoncrawl": d.commoncrawl_leads,
        "hn": d.hn_leads,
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
    return 0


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
        )
    print(f"Checked {report.checked} leads: {dict(report.statuses)}")
    print(
        f"Added {report.verified + report.unverified} companies "
        f"({report.verified} verified, {report.unverified} not verified yet; "
        f"{report.guessed} found by a verified website guess). "
        f"{report.remaining} leads still to check."
    )
    print(
        f"Added by system: {dict(report.by_ats)} | guessed websites visited: {report.sites_asked}"
    )
    return 0


def cmd_stats(_: argparse.Namespace) -> int:
    """Companies by hiring system and the jobs held in the job history (markdown)."""
    from pipeline import companies as comp
    from pipeline import state, stats

    listed = comp.load_companies(COMPANIES_FILE)
    st = state.load(STATE_FILE)
    print("\n".join(stats.lines(stats.compute(listed, st, datetime.now(UTC)))))
    return 0


def cmd_planned(args: argparse.Namespace) -> int:
    print(f"'{args.command}' is not built yet ({PLANNED[args.command]}).")
    return 0


def build_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(prog="python -m pipeline", description="Earlybird pipeline")
    parser.add_argument("--version", action="version", version=f"Earlybird {VERSION}")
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
    jp.set_defaults(func=cmd_jobs)
    sp = sub.add_parser("seed", help="find job boards for companies -> data/companies.yaml")
    sp.add_argument("--source", choices=["curated", "yc", "all"], default="all")
    sp.add_argument("--guess", action="store_true", help="also try slug guesses (slower)")
    sp.add_argument("--limit", type=int, help="check at most N companies")
    sp.add_argument("--workers", type=int, default=16)
    sp.set_defaults(func=cmd_seed)
    dp = sub.add_parser("discover", help="collect job boards to check -> data/state/leads")
    dp.add_argument("--source", choices=["registry", "commoncrawl", "hn", "all"], default="all")
    dp.set_defaults(func=cmd_discover)
    cp = sub.add_parser("check", help="check a batch of leads -> data/companies.yaml")
    cp.add_argument("--limit", type=int, default=300, help="leads to check this run")
    cp.add_argument("--workers", type=int, default=16)
    cp.add_argument(
        "--save-every", type=int, default=200, help="save progress after every N checks"
    )
    cp.add_argument(
        "--no-guess", action="store_true", help="do not guess websites for leads without one"
    )
    cp.set_defaults(func=cmd_check)
    sub.add_parser("stats", help="companies by system, open/fresh/India/intern jobs").set_defaults(
        func=cmd_stats
    )
    for name, phase in PLANNED.items():
        sub.add_parser(name, help=f"not built yet ({phase})").set_defaults(func=cmd_planned)
    return parser


def main(argv: list[str] | None = None) -> int:
    args = build_parser().parse_args(argv)
    return args.func(args)


if __name__ == "__main__":
    sys.exit(main())
