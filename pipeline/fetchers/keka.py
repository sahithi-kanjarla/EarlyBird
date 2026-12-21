"""Keka careers API (popular with Indian companies). Field notes: docs/ats-notes.md#keka.

Each company has its own host, `<slug>.keka.com`. robots.txt allows only `/careers`, and
the job list lives at `/careers/api/jobs/default/active` (verified live 2026-12-21).
An unknown slug redirects to `/careers/Content/TenantNotFound.html` ("Invalid Tenant").
"""

from __future__ import annotations

import json
from datetime import UTC, datetime

from pipeline.fetchers.base import BoardResult, build_job
from pipeline.http import PoliteClient, RobotsBlocked
from pipeline.models import Company, Job, Salary
from pipeline.text import html_to_text

API = "https://{slug}.keka.com/careers/api/jobs/default/active"
JOB_URL = "https://{slug}.keka.com/careers/jobdetails/{id}"


def parse_date(value: str | None) -> datetime | None:
    """Keka sends 1-7 fraction digits ('...55.9Z'), which older Pythons reject."""
    if not value:
        return None
    main, _, frac = value.rstrip("Z").partition(".")
    try:
        when = datetime.fromisoformat(main)
    except ValueError:
        return None
    micro = int((frac + "000000")[:6]) if frac.isdigit() else 0
    return when.replace(microsecond=micro, tzinfo=UTC)


def _location(loc: dict) -> str:
    city = (loc.get("city") or "").strip()
    name = (loc.get("name") or "").strip()
    country = (loc.get("countryName") or "").strip()
    place = city if len(city) > 2 else name  # some tenants put state codes in `city`
    return ", ".join(p for p in (place, country) if p)


def _salary(raw: dict | None, text: str | None) -> Salary | None:
    if not raw or not (raw.get("minimum") or raw.get("maximum")):
        return None
    return Salary(
        min=raw.get("minimum") or None,
        max=raw.get("maximum") or None,
        currency=raw.get("currency"),
        text=text,
    )


def parse_job(raw: dict, company: Company, slug: str, now: datetime) -> Job:
    return build_job(
        company=company,
        ats="keka",
        slug=slug,
        raw_id=raw["id"],
        title=raw["title"],
        apply_url=JOB_URL.format(slug=slug, id=raw["id"]),
        now=now,
        locations=[_location(loc) for loc in raw.get("jobLocations") or []],
        posted_at=parse_date(raw.get("publishedOn")),
        department=raw.get("departmentName"),
        description=html_to_text(raw.get("description")) or raw.get("excerpt"),
        salary=_salary(raw.get("salaryRange"), raw.get("salaryRangeFormat")),
    )


def fetch(client: PoliteClient, company: Company, now: datetime, known: set[str]) -> BoardResult:
    slug = (company.ats_slug or "").lower()
    try:
        resp = client.get(API.format(slug=slug))
        head = resp.text[:2000]
        if resp.status == 404 or "Invalid Tenant" in head or "TenantNotFound" in head:
            return BoardResult("keka", slug, "not_found")
        if resp.status != 200:
            return BoardResult("keka", slug, "error", error=f"HTTP {resp.status}")
        try:
            listed = resp.json()
        except json.JSONDecodeError:
            return BoardResult("keka", slug, "error", error="not JSON")
        if not listed:
            return BoardResult("keka", slug, "empty", from_cache=resp.from_cache)
        jobs = [parse_job(j, company, slug, now) for j in listed]
        return BoardResult("keka", slug, "ok", jobs, from_cache=resp.from_cache)
    except RobotsBlocked as exc:
        return BoardResult("keka", slug, "blocked", error=str(exc))
    except Exception as exc:
        return BoardResult("keka", slug, "error", error=f"{type(exc).__name__}: {exc}")
