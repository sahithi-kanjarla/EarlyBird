"""Freshness (PRD 6.1) and duplicate merging for the output feed (PRD 6.3)."""

from __future__ import annotations

from datetime import datetime, timedelta

from pipeline.models import Job
from pipeline.text import norm_title


def shown_time(job: Job) -> datetime | None:
    """The time behind "posted Xh ago": the ATS date, else when we first saw it.
    Jobs from a board's first fetch have no trustworthy first-seen time."""
    if job.posted_at:
        return job.posted_at
    return None if job.baseline else job.first_seen_at


def is_fresh(job: Job, hours: float, now: datetime) -> bool:
    """Open, not a repost, and new within `hours`.

    Normal case: first seen within the window AND (no ATS date OR ATS date within it).
    First fetch of a board (baseline): only the ATS date counts.
    """
    if job.closed_at or job.is_repost:
        return False
    since = now - timedelta(hours=hours)
    if job.baseline:
        return job.posted_at is not None and job.posted_at >= since
    return job.first_seen_at >= since and (job.posted_at is None or job.posted_at >= since)


def age_label(job: Job, now: datetime) -> str:
    when = shown_time(job)
    if when is None:
        return "date unknown"
    minutes = max(0, int((now - when).total_seconds() // 60))
    if minutes < 60:
        return f"{minutes}m ago"
    if minutes < 48 * 60:
        return f"{minutes // 60}h ago"
    return f"{minutes // 1440}d ago"


def merge_duplicates(jobs: list[Job]) -> list[Job]:
    """One item per (company, normalized title, department): many cities become one job
    with all `locations`, and the same role from two sources is kept once.
    The earliest-posted copy is kept as the main one."""
    groups: dict[tuple[str, str, str], list[Job]] = {}
    for job in jobs:
        key = (job.company_id, norm_title(job.title), (job.department or "").lower())
        groups.setdefault(key, []).append(job)
    merged = []
    for group in groups.values():
        group.sort(key=lambda j: (shown_time(j) or j.first_seen_at, j.id))
        main = group[0]
        if len(group) > 1:
            locations = list(dict.fromkeys(loc for j in group for loc in j.locations))
            main = main.model_copy(update={"locations": locations})
        merged.append(main)
    return merged
