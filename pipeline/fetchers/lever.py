"""Lever postings API. Field notes: docs/ats-notes.md#lever.

`createdAt` (epoch ms) is when the posting was created, which can be years ago for
evergreen roles; freshness also relies on our own first_seen_at. EU accounts live on
`api.eu.lever.co`, so a 404 on the global host is retried there.
"""

from __future__ import annotations

from datetime import UTC, datetime

from pipeline.fetchers.base import BoardResult, build_job
from pipeline.http import PoliteClient, RobotsBlocked
from pipeline.models import Company, Job, Salary
from pipeline.text import html_to_text

HOSTS = ("https://api.lever.co", "https://api.eu.lever.co")


def parse_job(raw: dict, company: Company, slug: str, now: datetime) -> Job:
    cats = raw.get("categories") or {}
    locations = cats.get("allLocations") or [cats.get("location") or ""]
    text = "\n\n".join(
        part
        for part in (
            raw.get("descriptionPlain"),
            *(f"{lst.get('text', '')}\n{lst.get('content', '')}" for lst in raw.get("lists") or []),
            raw.get("additionalPlain"),
        )
        if part
    )
    return build_job(
        company=company,
        ats="lever",
        slug=slug,
        raw_id=raw["id"],
        title=raw["text"],
        apply_url=raw["hostedUrl"],
        now=now,
        locations=locations,
        posted_at=datetime.fromtimestamp(raw["createdAt"] / 1000, UTC)
        if raw.get("createdAt")
        else None,
        workplace=raw.get("workplaceType"),
        type_hint=cats.get("commitment"),
        department=cats.get("team") or cats.get("department"),
        description=html_to_text(text) or None,
        salary=_salary(raw),
    )


def _salary(raw: dict) -> Salary | None:
    rng = raw.get("salaryRange") or {}
    text = raw.get("salaryDescriptionPlain")
    if not rng and not text:
        return None
    return Salary(
        min=rng.get("min"),
        max=rng.get("max"),
        currency=rng.get("currency"),
        interval=rng.get("interval"),
        text=(text or "").strip() or None,
    )


def fetch(client: PoliteClient, company: Company, now: datetime, known: set[str]) -> BoardResult:
    slug = company.ats_slug or ""
    try:
        for host in HOSTS:
            resp = client.get(f"{host}/v0/postings/{slug}", params={"mode": "json"})
            if resp.status != 404:
                break
        if resp.status == 404:
            return BoardResult("lever", slug, "not_found")
        if resp.status != 200:
            return BoardResult("lever", slug, "error", error=f"HTTP {resp.status}")
        postings = resp.json()
        if not postings:
            return BoardResult("lever", slug, "empty", from_cache=resp.from_cache)
        jobs = [parse_job(p, company, slug, now) for p in postings]
        return BoardResult("lever", slug, "ok", jobs, from_cache=resp.from_cache)
    except RobotsBlocked as exc:
        return BoardResult("lever", slug, "blocked", error=str(exc))
    except Exception as exc:
        return BoardResult("lever", slug, "error", error=f"{type(exc).__name__}: {exc}")
