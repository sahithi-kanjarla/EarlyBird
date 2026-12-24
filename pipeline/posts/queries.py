"""Search queries: every hiring phrase, role and place in turn, for LinkedIn and X.

Tavily and Exa search by meaning, without LinkedIn's or X's own operators, so a query is a
short sentence in a poster's own words and the site is set with a domain filter."""

from __future__ import annotations

from dataclasses import dataclass
from pathlib import Path

import yaml

from pipeline.config import DATA_DIR
from pipeline.profile import Profile

QUERIES_FILE = DATA_DIR / "post_queries.yaml"


@dataclass(frozen=True)
class Query:
    site: str  # "linkedin" or "x"
    text: str
    days: int = 7  # how far back to look


def load_config(path: Path = QUERIES_FILE) -> dict:
    return yaml.safe_load(path.read_text(encoding="utf-8")) or {}


def with_profile(config: dict, profile: Profile | None) -> dict:
    """The profile's roles and cities first; intern, fresher and founding searches stay."""
    if not profile:
        return config
    out = dict(config)
    roles = profile.roles
    mine = [*roles.primary, *roles.also_fine, *roles.only_if_fresher_friendly]
    always = [r for r in config["roles"] if any(w in r for w in ("found", "fresher", "intern"))]
    if mine:
        out["roles"] = list(dict.fromkeys([*mine, *always]))
    if profile.locations.preferred:
        out["cities"] = list(dict.fromkeys(["India", *profile.locations.preferred]))
    return out


def build(config: dict) -> list[Query]:
    """Roles change fastest, then sites and places, so a day covers every role."""
    phrases, roles, cities = config["phrases"], config["roles"], config["cities"]
    out = []
    n = 0
    for c in range(len(cities)):
        for site in config.get("sites", ("linkedin", "x")):
            for r, role in enumerate(roles):
                # LinkedIn has far more India hiring posts, so X gets every third role.
                if site == "x" and (r + c) % 3:
                    continue
                phrase = phrases[n % len(phrases)]
                # The last day on LinkedIn brings posts a few hours old; asked for a week, it
                # gives ones 4 days old (seen live 2026-12-23). X has fewer, so the week.
                days = 1 if site == "linkedin" else 7
                text = f"{phrase} {role} {cities[(c + r) % len(cities)]}"
                out.append(Query(site, text, days))
                n += 1
    return out
