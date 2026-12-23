"""Amazon's own jobs site. Field notes: docs/ats-notes.md#amazon.

`GET www.amazon.jobs/en/search.json` lists jobs with their whole text, 100 a page (verified
live 2026-12-23; robots.txt only keeps crawlers out of /internal). Amazon has tens of
thousands of open jobs, so only the ones in India from the last month are read: that is
what the site shows. `posted_date` is a day with no time.
"""

from __future__ import annotations

from datetime import datetime

from pipeline.fetchers.base import INDIA_RECENT, BoardResult, build_job, day_time
from pipeline.http import PoliteClient, RobotsBlocked
from pipeline.models import Company, Job
from pipeline.text import html_to_text

SITE = "https://www.amazon.jobs"
API = SITE + "/en/search.json"
PAGE = 100
MAX_PAGES = 15


def _day(text: str | None) -> str | None:
    """ "December 23, 2026" -> "2026-12-23"."""
    try:
        return datetime.strptime(text or "", "%B %d, %Y").date().isoformat()
    except ValueError:
        return None


def parse_job(raw: dict, company: Company, now: datetime) -> Job:
    parts = ("description", "basic_qualifications", "preferred_qualifications")
    text = "\n\n".join(html_to_text(raw[p]) for p in parts if raw.get(p))
    place = ", ".join(p for p in (raw.get("city"), "India") if p)
    return build_job(
        company=company,
        ats="amazon",
        slug="amazon",
        raw_id=raw["id_icims"],
        title=raw["title"],
        apply_url=SITE + raw["job_path"],
        now=now,
        locations=[place],
        posted_at=day_time(_day(raw.get("posted_date")), now),
        type_hint="internship" if raw.get("is_intern") else raw.get("job_schedule_type"),
        department=raw.get("job_category"),
        description=text or None,
    )


def fetch(client: PoliteClient, company: Company, now: datetime, known: set[str]) -> BoardResult:
    slug = company.ats_slug or "amazon"
    try:
        jobs: dict[str, Job] = {}
        for page in range(MAX_PAGES):
            params = {
                "normalized_country_code[]": "IND",
                "sort": "recent",
                "result_limit": str(PAGE),
                "offset": str(page * PAGE),
            }
            resp = client.get(API, params=params, cache=False)
            if resp.status != 200:
                return BoardResult("amazon", slug, "error", error=f"HTTP {resp.status}")
            rows = [parse_job(r, company, now) for r in resp.json()["jobs"]]
            # The order is only roughly newest first, so stop at a page with nothing recent.
            recent = [j for j in rows if not j.posted_at or now - j.posted_at <= INDIA_RECENT]
            jobs |= {j.id: j for j in recent}
            if not recent or len(rows) < PAGE:
                break
        return BoardResult("amazon", slug, "ok" if jobs else "empty", list(jobs.values()))
    except RobotsBlocked as exc:
        return BoardResult("amazon", slug, "blocked", error=str(exc))
    except Exception as exc:
        return BoardResult("amazon", slug, "error", error=f"{type(exc).__name__}: {exc}")
