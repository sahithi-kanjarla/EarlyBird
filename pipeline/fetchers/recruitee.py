"""Recruitee careers site API. Field notes: docs/ats-notes.md#recruitee.

Each company has `https://{slug}.recruitee.com`; the job list is `GET /api/offers/`,
`{"offers": [...]}` (verified live 2026-12-22 with bunq, channable, lenskartcareers).
Job pages (`careers_url`) are often on the company's own domain (careers.bunq.com).
Unknown slug: 404 `{"error":"Not Found"}`. No ETag, and offers carry their full
application form, so a big board is over 1 MB: the 12-hour schedule matters.
"""

from __future__ import annotations

from datetime import UTC, datetime

from pipeline.fetchers.base import BoardResult, build_job
from pipeline.http import PoliteClient, RobotsBlocked
from pipeline.models import Company, Job, Salary
from pipeline.text import html_to_text

API = "https://{slug}.recruitee.com/api/offers/"


def parse_date(value: str | None) -> datetime | None:
    """'2026-12-15 10:26:39 UTC' -> aware datetime."""
    if not value:
        return None
    try:
        return datetime.strptime(value.removesuffix(" UTC"), "%Y-%m-%d %H:%M:%S").replace(
            tzinfo=UTC
        )
    except ValueError:
        return None


def _place(loc: dict) -> str:
    parts = [loc.get("city") or loc.get("name"), loc.get("country")]
    return ", ".join(p.strip() for p in parts if p and p.strip())


def _workplace(raw: dict) -> str | None:
    if raw.get("remote"):
        return "remote"
    if raw.get("hybrid"):
        return "hybrid"
    return "onsite" if raw.get("on_site") else None


def _salary(raw: dict | None) -> Salary | None:
    if not raw or not (raw.get("min") or raw.get("max")):
        return None

    def num(v: object) -> float | None:
        try:
            return float(v) if v not in (None, "") else None  # type: ignore[arg-type]
        except (TypeError, ValueError):
            return None

    return Salary(
        min=num(raw.get("min")),
        max=num(raw.get("max")),
        currency=raw.get("currency"),
        interval=raw.get("period"),
    )


def parse_job(raw: dict, company: Company, slug: str, now: datetime) -> Job:
    places = [_place(loc) for loc in raw.get("locations") or []] or [raw.get("location") or ""]
    text = "\n\n".join(
        t
        for t in (html_to_text(raw.get("description")), html_to_text(raw.get("requirements")))
        if t
    )
    return build_job(
        company=company,
        ats="recruitee",
        slug=slug,
        raw_id=raw["id"],
        title=raw["title"],
        apply_url=raw.get("careers_url") or f"https://{slug}.recruitee.com/o/{raw['slug']}",
        now=now,
        locations=places,
        posted_at=parse_date(raw.get("published_at")),
        workplace=_workplace(raw),
        type_hint=raw.get("employment_type_code"),
        department=raw.get("department"),
        description=text or None,
        salary=_salary(raw.get("salary")),
    )


def fetch(client: PoliteClient, company: Company, now: datetime, known: set[str]) -> BoardResult:
    slug = (company.ats_slug or "").lower()
    try:
        resp = client.get(API.format(slug=slug))
        if resp.status == 404:
            return BoardResult("recruitee", slug, "not_found")
        if resp.status != 200:
            return BoardResult("recruitee", slug, "error", error=f"HTTP {resp.status}")
        offers = [
            o
            for o in resp.json().get("offers") or []
            if o.get("status", "published") == "published"
        ]
        if not offers:
            return BoardResult("recruitee", slug, "empty", from_cache=resp.from_cache)
        jobs = [parse_job(o, company, slug, now) for o in offers]
        name = offers[0].get("company_name") or None
        return BoardResult(
            "recruitee", slug, "ok", jobs, from_cache=resp.from_cache, company_name=name
        )
    except RobotsBlocked as exc:
        return BoardResult("recruitee", slug, "blocked", error=str(exc))
    except Exception as exc:
        return BoardResult("recruitee", slug, "error", error=f"{type(exc).__name__}: {exc}")
