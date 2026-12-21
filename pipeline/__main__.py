"""Command line entry point: `python -m pipeline <command>`."""

from __future__ import annotations

import argparse
import json
import sys

from pipeline.config import DATA_DIR, VERSION, load_settings
from pipeline.models import ALL_MODELS

# Commands that exist in the PRD but are built in later phases.
PLANNED = {
    "jobs": "Phase 1",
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


def cmd_planned(args: argparse.Namespace) -> int:
    print(f"'{args.command}' is not built yet ({PLANNED[args.command]}).")
    return 0


def build_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(prog="python -m pipeline", description="Earlybird pipeline")
    parser.add_argument("--version", action="version", version=f"Earlybird {VERSION}")
    sub = parser.add_subparsers(dest="command", required=True)
    sub.add_parser("info", help="show settings").set_defaults(func=cmd_info)
    sub.add_parser("schema", help="print data model JSON Schema").set_defaults(func=cmd_schema)
    for name, phase in PLANNED.items():
        sub.add_parser(name, help=f"not built yet ({phase})").set_defaults(func=cmd_planned)
    return parser


def main(argv: list[str] | None = None) -> int:
    args = build_parser().parse_args(argv)
    return args.func(args)


if __name__ == "__main__":
    sys.exit(main())
