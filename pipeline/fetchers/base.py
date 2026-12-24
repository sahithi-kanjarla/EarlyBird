"""Shared pieces for ATS fetchers: the result type and one place that builds a Job."""

from __future__ import annotations

from dataclasses import dataclass, field
from datetime import UTC, date, datetime, time, timedelta
from typing import Literal

from pipeline import classify, region
from pipeline.models import Company, Job, Salary, make_job_id
from pipeline.text import snippet

BoardStatus = Literal["ok", "empty", "not_found", "error", "blocked"]
DESCRIPTION_CHARS = 1000
# Recent jobs the India feed shows keep (nearly) the whole posting: there are only hundreds
# of them, and the job page and resume tailoring need the requirements at its end.
FULL_CHARS = 8000
RECENT = timedelta(days=7)  # posting text of other jobs is read and kept this long
INDIA_RECENT = timedelta(days=30)  # and of jobs for India, which the site shows (jobs.FEED_DAYS)


@dataclass
class BoardResult:
    """What one fetch of one company's board produced."""

    ats: str
    slug: str
    status: BoardStatus
    jobs: list[Job] = field(default_factory=list)
    error: str | None = None
    from_cache: bool = False
    company_name: str | None = None  # when the ATS names the company (Workable, Recruitee)
    # Set when a very long board was read only back to this time: an older job that is missing
    # was not looked for, so it is not closed.
    read_back_to: datetime | None = None

    @property
    def fetched(self) -> bool:
        """True when we know the board's full current list (so missing jobs are closed)."""
        return self.status in ("ok", "empty")


def build_job(
    *,
    company: Company,
    ats: str,
    slug: str,
    raw_id: str | int,
    title: str,
    apply_url: str,
    now: datetime,
    locations: list[str],
    posted_at: datetime | None = None,
    workplace: str | None = None,
    type_hint: str | None = None,
    department: str | None = None,
    description: str | None = None,
    salary: Salary | None = None,
) -> Job:
    """Normalize one posting. `description` is plain text (may be None if not fetched)."""
    title = " ".join(title.split())
    locations = [loc.strip() for loc in locations if loc and loc.strip()]
    locations = list(dict.fromkeys(locations))
    kind = classify.job_type(title, type_hint, description or "")
    where = classify.remote(workplace, *locations, title)
    job = Job(
        id=make_job_id(ats, slug, raw_id),
        company_id=company.id,
        title=title,
        type=kind,
        level=classify.level(title, kind),
        locations=locations,
        remote=where,
        remote_scope=classify.remote_scope(where, locations),
        department=department or None,
        apply_url=apply_url,
        posted_at=posted_at,
        first_seen_at=now,
        last_seen_at=now,
        salary=salary,
        source=ats,
    )
    if description:
        age = now - posted_at if posted_at else timedelta(0)
        full = age <= INDIA_RECENT and region.open_to_india(job)
        recent = full or age <= RECENT
        job.description = snippet(description, FULL_CHARS if full else DESCRIPTION_CHARS)
        job.full_text = description if recent else None  # state.merge reads the facts off it
    return job


def day_time(day: date | str | None, now: datetime) -> datetime | None:
    """A posting date with no time of day (Workable, JSON-LD) as a datetime: noon UTC of
    that day, never later than `now`. Noon keeps the error within about half a day either
    way, so a job posted late yesterday in some time zone still counts as fresh today."""
    if not day:
        return None
    if isinstance(day, str):
        try:
            day = date.fromisoformat(day[:10])
        except ValueError:
            return None
    return min(datetime.combine(day, time(12), UTC), now)
