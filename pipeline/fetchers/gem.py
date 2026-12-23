"""Gem's public job board API. Field notes: docs/ats-notes.md#gem.

`GET api.gem.com/job_board/v0/{slug}/job_posts/` returns a list of open jobs with their
whole text (verified live 2026-12-23). `first_published_at` is the publish date;
`updated_at` moves with every edit. An unknown slug is a 404. No ETag.
"""

from __future__ import annotations

from datetime import datetime

from pipeline.fetchers.base import BoardResult, build_job
from pipeline.http import PoliteClient, RobotsBlocked
from pipeline.models import Company, Job
from pipeline.text import html_to_text

API = "https://api.gem.com/job_board/v0/{slug}/job_posts/"
WORKPLACE = {"in_office": "onsite", "remote": "remote", "hybrid": "hybrid"}


def parse_job(raw: dict, company: Company, slug: str, now: datetime) -> Job:
    office = [(o.get("location") or {}).get("name") or "" for o in raw.get("offices") or []]
    places = [(raw.get("location") or {}).get("name") or "", *office]
    published = raw.get("first_published_at")
    return build_job(
        company=company,
        ats="gem",
        slug=slug,
        raw_id=raw["id"],
        title=raw["title"],
        apply_url=raw["absolute_url"],
        now=now,
        locations=places,
        posted_at=datetime.fromisoformat(published) if published else None,
        workplace=WORKPLACE.get(raw.get("location_type") or ""),
        type_hint=raw.get("employment_type"),
        department=next((d.get("name") for d in raw.get("departments") or []), None),
        description=html_to_text(raw.get("content")) or None,
    )


def fetch(client: PoliteClient, company: Company, now: datetime, known: set[str]) -> BoardResult:
    slug = company.ats_slug or ""
    try:
        resp = client.get(API.format(slug=slug))
        if resp.status == 404:
            return BoardResult("gem", slug, "not_found")
        if resp.status != 200:
            return BoardResult("gem", slug, "error", error=f"HTTP {resp.status}")
        jobs = [parse_job(j, company, slug, now) for j in resp.json()]
        return BoardResult("gem", slug, "ok" if jobs else "empty", jobs)
    except RobotsBlocked as exc:
        return BoardResult("gem", slug, "blocked", error=str(exc))
    except Exception as exc:
        return BoardResult("gem", slug, "error", error=f"{type(exc).__name__}: {exc}")
