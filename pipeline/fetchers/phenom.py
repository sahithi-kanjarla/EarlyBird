"""Phenom careers sites (Adobe, Cisco, HPE, GE HealthCare...). Notes: docs/ats-notes.md#phenom.

One address serves the whole site: `POST https://{host}/widgets`. `refineSearch` lists jobs and
takes a country filter and a sort by date; `jobDetail` gives one job's text (verified live
2026-12-23). Big employers keep years of old jobs, so only those in India from the last month
are read, newest first, and the text only once, for new jobs in software, data and AI. The
slug is the careers host.
"""

from __future__ import annotations

from datetime import UTC, datetime

from pipeline.fetchers.base import INDIA_RECENT, BoardResult, build_job, day_time
from pipeline.fetchers.eightfold import TECH
from pipeline.http import PoliteClient, RobotsBlocked
from pipeline.match import title_keys
from pipeline.models import Company, Job, make_job_id
from pipeline.rules import load_rules
from pipeline.text import html_to_text

WIDGETS = "https://{host}/widgets"
PAGE = 100
MAX_PAGES = 10
DATE = "%Y-%m-%dT%H:%M:%S.%f%z"


def posted(raw: dict, now: datetime) -> datetime | None:
    """`postedDate`. Midnight means the site gave only the day."""
    try:
        when = datetime.strptime(raw.get("postedDate") or "", DATE).astimezone(UTC)
    except ValueError:
        return None
    return min(when, now) if when.time() != datetime.min.time() else day_time(when.date(), now)


def job_url(host: str, raw: dict) -> str:
    """Locale "en_GLOBAL" -> "/global/en/job/<id>"; any other path lands on the home page."""
    lang, _, country = (raw.get("locale") or "").lower().partition("_")
    return f"https://{host}/{country or 'us'}/{lang or 'en'}/job/{raw['jobSeqNo']}"


def parse_job(raw: dict, company: Company, host: str, now: datetime, text: str | None) -> Job:
    places = [p for p in raw.get("multi_location") or [] if isinstance(p, str)]
    return build_job(
        company=company,
        ats="phenom",
        slug=host,
        raw_id=raw["jobSeqNo"],
        title=raw["title"],
        apply_url=job_url(host, raw),
        now=now,
        locations=places or [raw.get("cityStateCountry") or raw.get("location") or "India"],
        posted_at=posted(raw, now),
        type_hint=raw.get("type"),
        department=raw.get("category"),
        description=text,
    )


def _text(client: PoliteClient, host: str, job_id: str) -> str | None:
    body = {"ddoKey": "jobDetail", "pageName": "job-details", "jobSeqNo": job_id}
    resp = client.post_json(WIDGETS.format(host=host), body)
    if resp.status != 200:
        return None
    job = ((resp.json().get("jobDetail") or {}).get("data") or {}).get("job") or {}
    return html_to_text(job.get("description")) or None


def fetch(client: PoliteClient, company: Company, now: datetime, known: set[str]) -> BoardResult:
    host = company.ats_slug or ""
    try:
        rows: dict[str, dict] = {}
        for page in range(MAX_PAGES):
            body = {
                "ddoKey": "refineSearch",
                "jobs": True,
                "from": page * PAGE,
                "size": PAGE,
                "sort": {"order": "desc", "field": "postedDate"},
                "selected_fields": {"country": ["India"]},
            }
            resp = client.post_json(WIDGETS.format(host=host), body)
            if resp.status == 404:
                return BoardResult("phenom", host, "not_found")
            if resp.status != 200:
                return BoardResult("phenom", host, "error", error=f"HTTP {resp.status}")
            found = resp.json()["refineSearch"]["data"]["jobs"]
            recent = [r for r in found if (posted(r, now) or now) >= now - INDIA_RECENT]
            rows |= {r["jobSeqNo"]: r for r in recent}
            if len(recent) < len(found) or len(found) < PAGE:
                break
        rules, jobs = load_rules(), []
        for raw in rows.values():
            new = make_job_id("phenom", host, raw["jobSeqNo"]) not in known
            wanted = new and TECH & set(title_keys(raw["title"], rules))
            text = _text(client, host, raw["jobSeqNo"]) if wanted else None
            jobs.append(parse_job(raw, company, host, now, text))
        return BoardResult("phenom", host, "ok" if jobs else "empty", jobs)
    except RobotsBlocked as exc:
        return BoardResult("phenom", host, "blocked", error=str(exc))
    except Exception as exc:
        return BoardResult("phenom", host, "error", error=f"{type(exc).__name__}: {exc}")
