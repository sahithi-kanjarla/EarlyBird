"""Funding news from publisher RSS feeds (free, no key).

Live-checked 2026-12-22 (see docs/startups.md). Headlines are read by rules first
(`extract.from_title`); the ones the rules cannot read go to the LLM if one is set.
Google News RSS search is not used: news.google.com/robots.txt disallows /rss/search.
Items that carry their own publisher (`<source>`, as aggregators do) keep it.
"""

from __future__ import annotations

from datetime import datetime, timedelta

from pipeline.http import PoliteClient
from pipeline.llm import LLM
from pipeline.startups import extract
from pipeline.startups.model import Mention, Source
from pipeline.startups.rss import Item, parse_feed

FEEDS = {
    "Inc42": "https://inc42.com/feed/",
    "Entrackr": "https://entrackr.com/rss",
    "YourStory": "https://yourstory.com/feed",
    "YourStory Funding": "https://yourstory.com/category/funding/feed",
    "Indian Startup News": "https://indianstartupnews.com/rss",
    "StartupTalky": "https://startuptalky.com/rss/",
    "TechCrunch": "https://techcrunch.com/category/venture/feed/",
    "Crunchbase News": "https://news.crunchbase.com/feed/",
}
# Two feeds of one site are one publisher: they do not confirm each other.
PUBLISHER = {"YourStory Funding": "YourStory"}
MAX_AGE_DAYS = 30


def mentions_from_items(
    items: list[Item], publisher: str, now: datetime, llm: LLM | None = None
) -> list[Mention]:
    """Funding mentions in feed items. `publisher` "" means each item names its own."""
    since = now - timedelta(days=MAX_AGE_DAYS)
    fresh = [i for i in items if not i.published or i.published >= since]
    titles = [extract.strip_publisher(i.title, i.source) for i in fresh]
    found = {k: extract.from_title(titles[k], i.summary) for k, i in enumerate(fresh)}
    unread = [k for k, f in found.items() if f is None and _maybe_funding(titles[k])]
    for k, f in extract.with_llm(llm, [titles[k] for k in unread]).items():
        found[unread[k]] = f
    out = []
    for k, f in found.items():
        if f is None:
            continue
        item = fresh[k]
        out.append(
            Mention(
                name=f.name,
                location=f.location,
                round=f.round,
                amount_usd=f.amount_usd,
                amount_text=f.amount_text,
                investors=f.investors,
                one_liner=f.what,
                source=Source(
                    kind="news",
                    publisher=PUBLISHER.get(publisher, publisher) or item.source or "news",
                    url=item.link,
                    title=titles[k],
                    date=item.published,
                ),
            )
        )
    return out


def _maybe_funding(title: str) -> bool:
    """Worth asking the LLM about: mentions money but the rules could not read it."""
    t = title.lower()
    return any(w in t for w in ("fund", "raise", "seed", "series", "invest")) and not (
        extract.NOT_A_RAISE.search(title)
    )


def fetch(client: PoliteClient, now: datetime, llm: LLM | None = None) -> tuple[list, list]:
    """(mentions, problems) from every feed."""
    mentions, problems = [], []
    for publisher, url in FEEDS.items():
        try:
            r = client.get(url)
        except Exception as e:  # noqa: BLE001 - one bad feed must not stop the run
            problems.append(f"{publisher}: {type(e).__name__}")
            continue
        if r.status != 200:
            problems.append(f"{publisher}: HTTP {r.status}")
            continue
        mentions += mentions_from_items(parse_feed(r.text), publisher, now, llm)
    return mentions, problems
