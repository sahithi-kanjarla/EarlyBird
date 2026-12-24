"""The posts run: ask every source that is set up, read, dedupe, write `data/posts.json`."""

from __future__ import annotations

import hashlib
import json
import os
from collections import Counter
from dataclasses import dataclass, field, replace
from datetime import datetime, timedelta, timezone
from pathlib import Path

import httpx

from pipeline.http import PoliteClient
from pipeline.posts import sources
from pipeline.posts.budget import Budget
from pipeline.posts.dates import date_in_url
from pipeline.posts.model import Post, RawPost
from pipeline.posts.queries import build
from pipeline.posts.read import (
    DEFAULT_AGE,
    MAX_AGE,
    author_of,
    company_in_link,
    is_ad,
    is_service,
    posted_by_link,
    read,
    tidy_company,
)

KEEP = 400
IST = timezone(timedelta(hours=5, minutes=30))
CARRIED = {"tavily", "exa"}  # each run searches a few queries, so earlier finds are kept
LABELS = {"hn": "Hacker News", "reddit": "Reddit", "tavily": "Tavily", "exa": "Exa"}


@dataclass
class Keys:
    tavily: str = ""
    exa: str = ""
    exa_display_ok: bool = False
    reddit_id: str = ""
    reddit_secret: str = ""

    @classmethod
    def from_env(cls) -> Keys:
        env = lambda name: os.getenv(name, "").strip()  # noqa: E731
        return cls(
            tavily=env("TAVILY_API_KEY"),
            exa=env("EXA_API_KEY"),
            exa_display_ok=env("EXA_DISPLAY_ALLOWED").lower() in ("1", "true", "yes"),
            reddit_id=env("REDDIT_CLIENT_ID"),
            reddit_secret=env("REDDIT_CLIENT_SECRET"),
        )


@dataclass
class Report:
    status: dict[str, str] = field(default_factory=dict)  # source -> what happened
    found: Counter[str] = field(default_factory=Counter)
    dropped: Counter[str] = field(default_factory=Counter)
    search_dropped: Counter[str] = field(default_factory=Counter)  # the same, searches only
    searches: list[dict] = field(default_factory=list)  # what each search brought back
    serial: dict[str, str] = field(default_factory=dict)  # serial sharers (hashed) -> last seen


def search_time(config: dict, now: datetime) -> bool:
    """Is it within the hours (India time) when the limited searches are spent?"""
    hours = config.get("search_hours")
    return not hours or hours["from"] <= now.astimezone(IST).hour < hours["until"]


def collect(
    client: PoliteClient,
    http: httpx.Client,
    keys: Keys,
    config: dict,
    budget: Budget,
    now: datetime,
) -> tuple[list[RawPost], Report]:
    """Ask each source. One failing or missing source never stops the others."""
    report, out = Report(), []

    def ask(name: str, fn) -> None:
        try:
            got = fn()
        except sources.SourceError as e:
            report.status[name] = str(e)
        except (httpx.HTTPError, KeyError, ValueError) as e:
            report.status[name] = f"{LABELS[name]}: {type(e).__name__}"
        else:
            out.extend(got)
            report.found[name] += len(got)
            report.status[name] = "ok"

    ask("hn", lambda: sources.hn(client, now))
    if keys.reddit_id and keys.reddit_secret:
        subs = config.get("subreddits", [])
        ask("reddit", lambda: sources.reddit(http, keys.reddit_id, keys.reddit_secret, subs))
    else:
        report.status["reddit"] = "no key"

    queries = build(config)
    for name, key in (("tavily", keys.tavily), ("exa", keys.exa)):
        if not key:
            report.status[name] = "no key"
            continue
        if name == "exa" and not keys.exa_display_ok:
            report.status[name] = "off: Exa's terms need its written OK to show results"
            continue
        if not search_time(config, now):
            hours = config["search_hours"]
            report.status[name] = f"resting: searches {hours['from']}:00-{hours['until']}:00 IST"
            continue
        report.status[name] = "budget used up for now"
        while budget.spend(name, now):
            q = queries[budget.next_turn(name, len(queries))]
            # The last day often has nothing for one wording: then look back a week instead.
            if report.searches and not report.searches[-1]["found"]:
                q = replace(q, days=7)
            before = len(out)
            if name == "tavily":
                ask(name, lambda q=q: sources.tavily(http, keys.tavily, q))
            else:
                ask(name, lambda q=q: sources.exa(http, keys.exa, q, now))
            dates = [d for r in out[before:] if (d := date_in_url(r.url))]
            newest = round((now - max(dates)).total_seconds() / 3600) if dates else None
            report.searches.append(
                {"site": q.site, "days": q.days, "found": len(dates), "newest_hours": newest}
            )
            if report.status[name] != "ok":
                break  # a refused key or a spent limit will not change within this run
    return out, report


def assemble(
    raws: list[RawPost],
    old: list[tuple[Post, str]],
    now: datetime,
    report: Report,
    sites: list[str] | None = None,
) -> list[tuple[Post, str]]:
    """Read new posts, keep earlier search finds that are still recent, drop duplicates.
    The newest copy of a post wins; the time we first found it is kept."""
    first_found = {p.id: p.found_at for p, _ in old}
    # Hacker News is read in full each run; if it could not be reached, keep what we had.
    keep = CARRIED | ({"hn"} if report.status.get("hn") != "ok" else set())
    rows = [
        (p, fp)
        for p, fp in old
        if p.via in keep and now - p.posted_at <= MAX_AGE.get(p.site, DEFAULT_AGE)
    ]
    # Rules learned since a post was found apply to it too.
    rows = [(p, fp) for p, fp in rows if p.via not in CARRIED or not is_ad(p.url)]
    if sites is not None:  # a site no longer searched: its old finds go too
        rows = [(p, fp) for p, fp in rows if p.via not in CARRIED or p.site in sites]
    for p, _fp in rows:
        if p.via in CARRIED:
            p.company = tidy_company(p.company or "") or company_in_link(p.url)
            if posted_by_link(p.url, p.company) == "hirer":
                p.by = "hirer"
    rows = [(p, fp) for p, fp in rows if not (p.company and is_service(p.company))]
    for raw in raws:
        post, note = read(raw, now)
        if post is None:
            report.dropped[note] += 1
            if raw.via in CARRIED:
                report.search_dropped[note] += 1
            continue
        post.found_at = first_found.get(post.id, now)
        rows.append((post, note))
    rows = _without_serial_sharers(rows, report, now)
    rows.sort(key=lambda r: r[0].posted_at, reverse=True)
    out, ids, prints = [], set(), set()
    for post, fp in rows:
        if post.id in ids or fp in prints:
            report.dropped["duplicate"] += 1
            continue
        ids.add(post.id)
        prints.add(fp)
        out.append((post, fp))
    return out[:KEEP]


SERIAL = 3  # someone who passed on this many posts in two weeks collects followers


def _who(url: str) -> str:
    """A short hash of the writer's handle: enough to know them again, not to name them."""
    name = author_of(url)
    return hashlib.sha256(name.encode()).hexdigest()[:12] if name else ""


def _without_serial_sharers(
    rows: list[tuple[Post, str]], report: Report, now: datetime
) -> list[tuple[Post, str]]:
    """Drop posts passed on by people who do it again and again, for one company after another.
    They are remembered (`report.serial`), or the next run would count from zero again."""
    ids: dict[str, set[str]] = {}
    for p, _fp in rows:
        if p.by == "shared" and (who := _who(p.url)):
            ids.setdefault(who, set()).add(p.id)
    since = (now - DEFAULT_AGE).isoformat()
    report.serial = {who: seen for who, seen in report.serial.items() if seen >= since}
    for who, posts in ids.items():
        if len(posts) >= SERIAL or who in report.serial:
            report.serial[who] = now.isoformat(timespec="seconds")
    keep = [(p, fp) for p, fp in rows if p.by != "shared" or _who(p.url) not in report.serial]
    if len(keep) < len(rows):
        report.dropped["serial sharer"] += len(rows) - len(keep)
    return keep


def load_serial(path: Path) -> dict[str, str]:
    if not path.exists():
        return {}
    return json.loads(path.read_text(encoding="utf-8")).get("serial", {})


def load(path: Path) -> list[tuple[Post, str]]:
    if not path.exists():
        return []
    data = json.loads(path.read_text(encoding="utf-8"))
    rows = [(Post(**{k: v for k, v in p.items() if k != "fp"}), p["fp"]) for p in data["posts"]]
    for post, _ in rows:  # saved before `by` was kept: judge by the address
        if "by" not in post.model_fields_set and post.via in CARRIED:
            post.by = posted_by_link(post.url, post.company or company_in_link(post.url))
    return rows


def write(path: Path, rows: list[tuple[Post, str]], report: Report, now: datetime) -> None:
    data = {
        "generated_at": now.isoformat(timespec="seconds"),
        "count": len(rows),
        "sources": report.status,
        "searches": report.searches,
        "search_dropped": dict(report.search_dropped.most_common()),
        "serial": report.serial,
        "posts": [
            p.model_dump(mode="json", exclude_none=True, exclude_defaults=True)
            | {"by": p.by, "fp": fp}
            for p, fp in rows
        ],
    }
    path.parent.mkdir(parents=True, exist_ok=True)
    tmp = path.with_suffix(".tmp")
    tmp.write_text(json.dumps(data, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    tmp.replace(path)
