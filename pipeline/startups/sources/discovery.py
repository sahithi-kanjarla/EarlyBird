"""A "new job board first seen this week" signal (PRD 6.7) from our own discovery.

Reads data/companies.yaml only (no network). These mentions only mark startups that
other sources found (merge.ENRICH_ONLY): discovery finds companies of every size. A
bulk seed gives thousands of companies the same `first_seen_at`; such a batch is not
news, so batches larger than `bulk` are skipped.
"""

from __future__ import annotations

from collections import Counter
from datetime import datetime, timedelta

from pipeline.models import Company
from pipeline.startups.model import Mention, Source

PUBLISHER = "JobScoop discovery"


def mentions(
    companies: list[Company], now: datetime, days: int = 7, bulk: int = 200
) -> list[Mention]:
    since = now - timedelta(days=days)
    batches = Counter(c.first_seen_at for c in companies if c.first_seen_at)
    out = []
    for c in companies:
        seen = c.first_seen_at
        if not seen or seen < since or batches[seen] > bulk or c.ats == "unknown":
            continue
        out.append(
            Mention(
                name=c.name,
                domain=c.id,
                location=c.location or "",
                team_size=c.team_size,
                tags=["New job board this week"],
                source=Source(
                    kind="discovery",
                    publisher=PUBLISHER,
                    url=str(c.careers_url or c.website or f"https://{c.id}"),
                    title=f"New {c.ats} job board found",
                    date=seen,
                ),
            )
        )
    return out
