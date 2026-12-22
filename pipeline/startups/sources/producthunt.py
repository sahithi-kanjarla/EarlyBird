"""Product Hunt launches (public Atom feed, live-checked 2026-12-22).

A launch alone says nothing about funding or hiring, so these mentions only add a
"launched on Product Hunt" note to startups other sources found (see merge.ENRICH_ONLY).
"""

from __future__ import annotations

from pipeline.http import PoliteClient
from pipeline.startups.model import Mention, Source
from pipeline.startups.rss import Item, parse_feed

FEED = "https://www.producthunt.com/feed"


def mentions_from_items(items: list[Item]) -> list[Mention]:
    out = []
    for i in items:
        tagline = i.summary.split("\n")[0].strip()
        out.append(
            Mention(
                name=i.title,
                one_liner=tagline,
                tags=["Product Hunt launch"],
                source=Source(
                    kind="producthunt",
                    publisher="Product Hunt",
                    url=i.link,
                    title=i.title,
                    date=i.published,
                ),
            )
        )
    return out


def fetch(client: PoliteClient) -> tuple[list, list]:
    try:
        r = client.get(FEED)
    except Exception as e:  # noqa: BLE001
        return [], [f"Product Hunt: {type(e).__name__}"]
    if r.status != 200:
        return [], [f"Product Hunt: HTTP {r.status}"]
    return mentions_from_items(parse_feed(r.text)), []
