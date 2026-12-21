"""Ashby public posting API. Field notes: docs/ats-notes.md#ashby.

Uses `api.ashbyhq.com/posting-api` (allowed), never the `jobs.ashbyhq.com/api` GraphQL
path (disallowed by robots.txt). Responses are large, so the ETag cache matters most here.
"""

from __future__ import annotations

from datetime import datetime

from pipeline.fetchers.base import BoardResult, build_job
from pipeline.http import PoliteClient, RobotsBlocked
from pipeline.models import Company, Job, Salary

API = "https://api.ashbyhq.com/posting-api/job-board/{slug}"


def parse_job(raw: dict, company: Company, slug: str, now: datetime) -> Job:
    locations = [raw.get("location") or ""] + [
        s.get("location") or "" for s in raw.get("secondaryLocations") or []
    ]
    workplace = raw.get("workplaceType") or ("Remote" if raw.get("isRemote") else None)
    return build_job(
        company=company,
        ats="ashby",
        slug=slug,
        raw_id=raw["id"],
        title=raw["title"],
        apply_url=raw["jobUrl"],
        now=now,
        locations=locations,
        posted_at=datetime.fromisoformat(raw["publishedAt"]) if raw.get("publishedAt") else None,
        workplace=workplace,
        type_hint=raw.get("employmentType"),
        department=raw.get("department") or raw.get("team"),
        description=raw.get("descriptionPlain"),
        salary=_salary(raw.get("compensation") or {}),
    )


def _salary(comp: dict) -> Salary | None:
    parts = [
        c for c in comp.get("summaryComponents") or [] if c.get("compensationType") == "Salary"
    ]
    text = comp.get("scrapeableCompensationSalarySummary")
    if not parts and not text:
        return None
    first = parts[0] if parts else {}
    return Salary(
        min=first.get("minValue"),
        max=first.get("maxValue"),
        currency=first.get("currencyCode"),
        interval=first.get("interval"),
        text=text,
    )


def fetch(client: PoliteClient, company: Company, now: datetime, known: set[str]) -> BoardResult:
    slug = company.ats_slug or ""
    try:
        resp = client.get(API.format(slug=slug), params={"includeCompensation": "true"})
        if resp.status == 404:
            return BoardResult("ashby", slug, "not_found")
        if resp.status != 200:
            return BoardResult("ashby", slug, "error", error=f"HTTP {resp.status}")
        listed = [j for j in resp.json().get("jobs") or [] if j.get("isListed", True)]
        if not listed:
            return BoardResult("ashby", slug, "empty", from_cache=resp.from_cache)
        jobs = [parse_job(j, company, slug, now) for j in listed]
        return BoardResult("ashby", slug, "ok", jobs, from_cache=resp.from_cache)
    except RobotsBlocked as exc:
        return BoardResult("ashby", slug, "blocked", error=str(exc))
    except Exception as exc:
        return BoardResult("ashby", slug, "error", error=f"{type(exc).__name__}: {exc}")
