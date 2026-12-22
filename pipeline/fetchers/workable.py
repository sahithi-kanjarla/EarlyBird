"""Workable public job widget API. Field notes: docs/ats-notes.md#workable.

`GET apply.workable.com/api/v1/widget/accounts/{slug}?details=true` returns
`{"name", "description", "jobs": [...]}` (verified live 2026-12-22). robots.txt allows
everything. Workable throttles quickly, above all after requests for slugs that do not
exist (429 "temporarily throttled" for several minutes), so the client paces this host at
one request every 2 seconds, and a 429 is an error to retry later, never "gone".
"""

from __future__ import annotations

from datetime import datetime

from pipeline.fetchers.base import BoardResult, build_job, day_time
from pipeline.http import PoliteClient, RobotsBlocked
from pipeline.models import Company, Job
from pipeline.text import html_to_text

API = "https://apply.workable.com/api/v1/widget/accounts/{slug}"


def _place(loc: dict) -> str:
    parts = [loc.get("city"), loc.get("region") or loc.get("state"), loc.get("country")]
    return ", ".join(p.strip() for p in parts if p and p.strip())


def parse_job(raw: dict, company: Company, slug: str, now: datetime) -> Job:
    places = [_place(loc) for loc in raw.get("locations") or [] if not loc.get("hidden")]
    if not places:
        places = [_place(raw)]
    text = html_to_text(raw.get("description")) or None
    return build_job(
        company=company,
        ats="workable",
        slug=slug,
        raw_id=raw["shortcode"],
        title=raw["title"],
        apply_url=raw.get("url") or raw["shortlink"],
        now=now,
        locations=places,
        posted_at=day_time(raw.get("published_on") or raw.get("created_at"), now),
        workplace="remote" if raw.get("telecommuting") else None,
        type_hint=raw.get("employment_type") or raw.get("experience"),
        department=raw.get("department") or raw.get("function"),
        description=text,
    )


def fetch(client: PoliteClient, company: Company, now: datetime, known: set[str]) -> BoardResult:
    slug = company.ats_slug or ""
    try:
        resp = client.get(API.format(slug=slug), params={"details": "true"})
        if resp.status == 404:
            return BoardResult("workable", slug, "not_found")
        if resp.status != 200:
            return BoardResult("workable", slug, "error", error=f"HTTP {resp.status}")
        data = resp.json()
        name, listed = data.get("name") or None, data.get("jobs") or []
        if not listed:
            return BoardResult("workable", slug, "empty", company_name=name)
        jobs = [parse_job(j, company, slug, now) for j in listed]
        return BoardResult("workable", slug, "ok", jobs, company_name=name)
    except RobotsBlocked as exc:
        return BoardResult("workable", slug, "blocked", error=str(exc))
    except Exception as exc:
        return BoardResult("workable", slug, "error", error=f"{type(exc).__name__}: {exc}")
