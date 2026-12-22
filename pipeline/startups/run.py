"""`python -m pipeline startups`: collect mentions, merge, link job boards, score, write.

Output: data/startups.json (new ones, hidden ones and the best of the rest: what the page
shows first) and data/startups_older.json (everything else, loaded when asked for). Every
startup ever found is kept: a run starts from both files, so a company that has left the
feeds stays, with the date it was first seen. Works with no LLM (rules only) and with any
source failing.
"""

from __future__ import annotations

import json
from collections import Counter
from dataclasses import dataclass, field
from datetime import datetime, timedelta
from pathlib import Path

from pipeline.discover import registrable
from pipeline.http import PoliteClient
from pipeline.links import board_url
from pipeline.llm import LLM
from pipeline.models import Company
from pipeline.startups import hidden, merge
from pipeline.startups.model import Mention, Startup
from pipeline.startups.sources import discovery, news, portfolios, producthunt, sec, vc_lists

NEW_DAYS = 7  # "This week" on the Startups page
FRONT_ROWS = 300  # startups.json is filled up to this many
OLDER_FILE = "startups_older.json"


@dataclass
class Report:
    mentions: Counter = field(default_factory=Counter)  # by publisher
    problems: list[str] = field(default_factory=list)
    llm_calls: int = 0
    startups: int = 0
    hidden: int = 0
    with_board: int = 0


@dataclass
class Archive:
    """What earlier runs found."""

    startups: dict[str, Startup] = field(default_factory=dict)
    publishers: set[str] = field(default_factory=set)  # sources read at least once


def collect(
    client: PoliteClient,
    companies: list[Company],
    now: datetime,
    contact: str,
    llm: LLM | None,
    archive: Archive | None = None,
) -> tuple[list[Mention], list[str]]:
    mentions, problems = [], []
    seen = (archive or Archive()).startups.values()
    have_site = {merge.match_key(s.name) for s in seen if s.website}
    for got, bad in (
        news.fetch(client, now, llm),
        sec.fetch(client, now, contact),
        portfolios.fetch(client, now),
        vc_lists.fetch(client, lambda name: merge.match_key(name) in have_site),
        producthunt.fetch(client),
    ):
        mentions += got
        problems += bad
    mentions += discovery.mentions(companies, now)
    return mentions, problems


def board_of(c: Company) -> dict | None:
    if c.ats == "unknown" or not c.ats_slug:
        return None
    return {"ats": c.ats, "slug": c.ats_slug, "url": board_url(c)}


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


def older_path(path: Path) -> Path:
    return path.with_name(OLDER_FILE)


def load_archive(path: Path) -> Archive:
    """Both output files of the last run. A file that exists but cannot be read is an error:
    going on would write a new archive without everything it held."""
    out = Archive()
    for file in (path, older_path(path)):
        if not file.exists():
            continue
        data = json.loads(file.read_text(encoding="utf-8"))
        rows = data["startups"]
        old_format = bool(rows) and "baseline" not in rows[0]
        for row in rows:
            s = Startup(**row)
            # Files from before `baseline` hold only the very first read of every list.
            s.baseline = s.baseline or (old_format and not recent_news(s, s.first_seen_at))
            out.startups[s.id] = s
        out.publishers |= set(data.get("read_before") or data.get("sources") or {})
    return out


def recent_news(s: Startup, now: datetime | None) -> bool:
    """In the news within the last week: worth showing as new even on a first read."""
    return any(
        src.kind == "news" and src.date and now and now - src.date <= timedelta(days=NEW_DAYS)
        for src in s.sources
    )


def with_archive(found: list[Startup], archive: Archive, now: datetime) -> list[Startup]:
    """`found` plus every startup from earlier runs. A startup seen before keeps its first
    date and the rounds, sources and facts that have since left the feeds."""
    left = dict(archive.startups)
    by_name: dict[tuple[bool, str], str] = {}  # (known by name only?, name) -> id
    for s in left.values():
        by_name[s.id.startswith("name:"), merge.match_key(s.name)] = s.id
    out = []
    for s in found:
        old = left.pop(s.id, None)
        if old is None:
            # One of the two is known by name only: the same company, as within one run
            # (merge.resolve_keys). The one with a website gives the id.
            named = s.id.startswith("name:")
            old = left.pop(by_name.get((not named, merge.match_key(s.name)), ""), None)
            if old and named:
                s.id, s.website = old.id, old.website
        if old:
            _add_old(s, old)
        else:
            s.first_seen_at = now
            first_read = all(src.publisher not in archive.publishers for src in s.sources)
            s.baseline = first_read and not recent_news(s, now)
        out.append(s)
    return out + list(left.values())


def _add_old(s: Startup, old: Startup) -> None:
    s.first_seen_at, s.baseline = old.first_seen_at, old.baseline
    have = {r.id for r in s.rounds}
    # an old round keyed by name ("name:foo:seed:2026-12") is the same round under the domain
    have |= {r.id.replace(f"{s.id}:", f"{old.id}:", 1) for r in s.rounds}
    s.rounds = merge.join_vague(s.rounds + [r for r in old.rounds if r.id not in have])
    urls = {x.url for x in s.sources}
    s.sources += [x for x in old.sources if x.url not in urls and x.kind != "discovery"]
    for name in ("one_liner", "location", "stage", "team_size", "founders", "batch", "tags"):
        if not getattr(s, name):
            setattr(s, name, getattr(old, name))
    if s.region == "unknown":
        s.region = old.region
    s.total_raised_usd = sum(r.amount_usd for r in s.rounds if r.amount_usd) or None
    s.coverage = len({x.publisher.lower() for x in s.sources if x.kind == "news"})
    levels = ("unconfirmed", "likely", "verified")
    s.verification = max(s.verification, old.verification, key=levels.index)
    s.last_activity_at = max((x.date for x in s.sources if x.date), default=None)


def is_new(s: Startup, now: datetime) -> bool:
    seen = s.first_seen_at
    return bool(seen and not s.baseline and now - seen <= timedelta(days=NEW_DAYS))


def build(
    mentions: list[Mention],
    companies: list[Company],
    now: datetime,
    rules: hidden.HiddenRules,
    open_roles: dict[str, int] | None = None,
    feed_jobs: dict[str, list[str]] | None = None,
    archive: Archive | None = None,
) -> list[Startup]:
    startups = with_archive(merge.build(mentions, companies), archive or Archive(), now)
    link(startups, companies, open_roles or {}, feed_jobs or {})
    hidden.apply(startups, now, rules)
    startups.sort(key=lambda s: (s.hidden, s.hidden_score, s.last_activity_at or now), reverse=True)
    return startups


def split(startups: list[Startup], now: datetime) -> tuple[list[Startup], list[Startup]]:
    """(front, older): new and hidden startups, then the best ranked until the front is full."""
    front = [s for s in startups if is_new(s, now) or s.hidden]
    rest = [s for s in startups if not (is_new(s, now) or s.hidden)]
    room = max(0, FRONT_ROWS - len(front))
    return front + rest[:room], rest[room:]


def write(
    path: Path,
    startups: list[Startup],
    report: Report,
    now: datetime,
    read_before: set[str] | None = None,
) -> None:
    front, older = split(startups, now)
    stamp = now.isoformat(timespec="seconds")
    read = sorted({p for p, n in report.mentions.items() if n} | (read_before or set()))
    data = {
        "generated_at": stamp,
        "count": len(startups),
        "older": len(older),
        "sources": dict(report.mentions.most_common()),
        "read_before": read,
        "problems": report.problems,
        "startups": [s.model_dump(mode="json", exclude_none=True) for s in front],
    }
    rows = [s.model_dump(mode="json", exclude_none=True) for s in older]
    # The older file first: if the run stops in between, a startup is in both, not in neither.
    _write_json(older_path(path), {"generated_at": stamp, "startups": rows})
    _write_json(path, data)


def _write_json(path: Path, data: dict) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    tmp = path.with_suffix(".tmp")
    tmp.write_text(json.dumps(data, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    tmp.replace(path)
