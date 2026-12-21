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

# Commands that exist in the PRD but are built in later phases.
PLANNED = {
    "discover": "Phase 4",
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
        report, feed = jobs.run(
            client, companies, STATE_FILE, FEED_FILE, now, args.workers, args.include_dead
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
    print(f"Boards: {dict(report.boards)}{dead}")
    print(
        f"Jobs: {report.open_jobs} open, {len(m.new)} new, {len(m.closed)} closed, "
        f"{len(m.reposts)} reposts, {len(m.reopened)} reopened"
    )
    print(
        f"Feed: {report.feed_jobs} jobs in {FEED_FILE.name} | fresh: {report.fresh_24h} in 24h, "
        f"{report.fresh_48h} in 48h | took {report.seconds:.0f}s"
    )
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
    jp.set_defaults(func=cmd_jobs)
    sp = sub.add_parser("seed", help="find job boards for companies -> data/companies.yaml")
    sp.add_argument("--source", choices=["curated", "yc", "all"], default="all")
    sp.add_argument("--guess", action="store_true", help="also try slug guesses (slower)")
    sp.add_argument("--limit", type=int, help="check at most N companies")
    sp.add_argument("--workers", type=int, default=16)
    sp.set_defaults(func=cmd_seed)
    for name, phase in PLANNED.items():
        sub.add_parser(name, help=f"not built yet ({phase})").set_defaults(func=cmd_planned)
    return parser


def main(argv: list[str] | None = None) -> int:
    args = build_parser().parse_args(argv)
    return args.func(args)


if __name__ == "__main__":
    sys.exit(main())
