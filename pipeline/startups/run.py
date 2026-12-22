"""`python -m pipeline startups`: collect mentions, merge, link job boards, score, write.

Output: data/startups.json. `first_seen_at` is kept from the previous file so a
startup's age is real. Works with no LLM (rules only) and with any source failing.
"""

from __future__ import annotations

import json
from collections import Counter
from dataclasses import dataclass, field
from datetime import datetime, timedelta
from pathlib import Path

from pipeline.discover import registrable
from pipeline.http import PoliteClient
from pipeline.llm import LLM
from pipeline.models import Company
from pipeline.startups import hidden, merge
from pipeline.startups.model import Mention, Startup
from pipeline.startups.sources import discovery, news, portfolios, producthunt, sec

BOARD_URLS = {
    "greenhouse": "https://job-boards.greenhouse.io/{slug}",
    "lever": "https://jobs.lever.co/{slug}",
    "ashby": "https://jobs.ashbyhq.com/{slug}",
    "keka": "https://{slug}.keka.com/careers",
}
KEEP_DAYS = 120  # news-only startups older than this drop out


@dataclass
class Report:
    mentions: Counter = field(default_factory=Counter)  # by publisher
    problems: list[str] = field(default_factory=list)
    llm_calls: int = 0
    startups: int = 0
    hidden: int = 0
    with_board: int = 0


def collect(
    client: PoliteClient, companies: list[Company], now: datetime, contact: str, llm: LLM | None
) -> tuple[list[Mention], list[str]]:
    mentions, problems = [], []
    for got, bad in (
        news.fetch(client, now, llm),
        sec.fetch(client, now, contact),
        portfolios.fetch(client, now),
        producthunt.fetch(client),
    ):
        mentions += got
        problems += bad
    mentions += discovery.mentions(companies, now)
    return mentions, problems


def board_of(c: Company) -> dict | None:
    if c.ats == "unknown" or not c.ats_slug:
        return None
    url = BOARD_URLS.get(c.ats, "").format(slug=c.ats_slug) or str(c.careers_url or "")
    return {"ats": c.ats, "slug": c.ats_slug, "url": url or None}


def find(s: Startup, by_id: dict[str, Company]) -> Company | None:
    """The company we check for a startup's website: the same domain, or its main domain
    ("app.acme.com" -> "acme.com") when the names agree too."""
    if s.id in by_id:
        return by_id[s.id]
    c = by_id.get(registrable(s.id))
    return c if c and merge.name_key(c.name) == merge.name_key(s.name) else None


def link(
    startups: list[Startup],
    companies: list[Company],
    open_roles: dict[str, int],
    feed_jobs: dict[str, list[str]],
) -> None:
    """Attach the job board we check, open roles and the startup's jobs in the current
    feed. A startup with a known domain is linked by that domain only; one known by name
    only is linked by exact name and flagged, since two companies can share a name."""
    by_id = {c.id: c for c in companies}
    by_name = {merge.name_key(c.name): c for c in companies}
    for s in startups:
        named_only = s.id.startswith("name:")
        c = by_name.get(merge.name_key(s.name)) if named_only else find(s, by_id)
        if not c:
            continue
        s.board = board_of(c)
        s.company_id = None if named_only else c.id
        if s.board and named_only:
            s.board["matched_by"] = "name"  # same name, maybe not the same company
        s.open_roles = open_roles.get(c.id, 0)
        s.job_ids = feed_jobs.get(c.id, [])[:20]
        s.team_size = s.team_size or c.team_size


def keep(s: Startup, now: datetime) -> bool:
    if any(src.kind in ("portfolio", "discovery", "sec") for src in s.sources):
        return True
    return bool(s.last_activity_at and now - s.last_activity_at <= timedelta(days=KEEP_DAYS))


def carry_first_seen(startups: list[Startup], previous: Path, now: datetime) -> None:
    old = {}
    if previous.exists():
        try:
            rows = json.loads(previous.read_text(encoding="utf-8")).get("startups", [])
            old = {r["id"]: r.get("first_seen_at") for r in rows}
        except (ValueError, KeyError, AttributeError):
            old = {}
    for s in startups:
        seen = old.get(s.id)
        s.first_seen_at = datetime.fromisoformat(seen) if seen else now


def build(
    mentions: list[Mention],
    companies: list[Company],
    now: datetime,
    rules: hidden.HiddenRules,
    open_roles: dict[str, int] | None = None,
    feed_jobs: dict[str, list[str]] | None = None,
) -> list[Startup]:
    startups = [s for s in merge.build(mentions, companies) if keep(s, now)]
    link(startups, companies, open_roles or {}, feed_jobs or {})
    hidden.apply(startups, now, rules)
    startups.sort(key=lambda s: (s.hidden, s.hidden_score, s.last_activity_at or now), reverse=True)
    return startups


def write(path: Path, startups: list[Startup], report: Report, now: datetime) -> None:
    data = {
        "generated_at": now.isoformat(timespec="seconds"),
        "count": len(startups),
        "sources": dict(report.mentions.most_common()),
        "problems": report.problems,
        "startups": [s.model_dump(mode="json", exclude_none=True) for s in startups],
    }
    path.parent.mkdir(parents=True, exist_ok=True)
    tmp = path.with_suffix(".tmp")
    tmp.write_text(json.dumps(data, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    tmp.replace(path)
