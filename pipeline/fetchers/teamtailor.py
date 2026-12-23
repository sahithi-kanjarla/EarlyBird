"""Teamtailor careers sites. Field notes: docs/ats-notes.md#teamtailor.

`https://{slug}.teamtailor.com/jobs.rss` lists a company's open jobs with their whole text and
real posting times (verified live 2026-12-23 on two companies). robots.txt closes only
messages, the app and internal jobs. An unknown slug is a 404.
"""

from __future__ import annotations

from datetime import UTC, datetime
from email.utils import parsedate_to_datetime
from xml.etree import ElementTree

from pipeline.fetchers.base import BoardResult, build_job
from pipeline.http import PoliteClient, RobotsBlocked
from pipeline.models import Company, Job
from pipeline.text import html_to_text

FEED = "https://{slug}.teamtailor.com/jobs.rss?per_page={n}"
PER_PAGE = 200
NS = {"tt": "https://teamtailor.com/locations"}
WORKPLACE = {"fully": "remote", "hybrid": "hybrid", "onsite": "onsite"}


def _place(loc: ElementTree.Element) -> str:
    city = loc.findtext("tt:city", "", NS) or loc.findtext("tt:name", "", NS)
    return ", ".join(p for p in (city.strip(), loc.findtext("tt:country", "", NS).strip()) if p)


def parse_job(item: ElementTree.Element, company: Company, slug: str, now: datetime) -> Job:
    link = item.findtext("link", "").strip()
    posted = item.findtext("pubDate")
    return build_job(
        company=company,
        ats="teamtailor",
        slug=slug,
        raw_id=link.rsplit("/", 1)[1].split("-")[0],
        title=item.findtext("title", ""),
        apply_url=link,
        now=now,
        locations=[_place(x) for x in item.iterfind("tt:locations/tt:location", NS)],
        posted_at=min(parsedate_to_datetime(posted).astimezone(UTC), now) if posted else None,
        workplace=WORKPLACE.get(item.findtext("remoteStatus", "")),
        department=item.findtext("tt:department", "", NS) or None,
        description=html_to_text(item.findtext("description")) or None,
    )


def fetch(client: PoliteClient, company: Company, now: datetime, known: set[str]) -> BoardResult:
    slug = (company.ats_slug or "").lower()
    try:
        resp = client.get(FEED.format(slug=slug, n=PER_PAGE))
        if resp.status == 404:
            return BoardResult("teamtailor", slug, "not_found")
        if resp.status != 200:
            return BoardResult("teamtailor", slug, "error", error=f"HTTP {resp.status}")
        channel = ElementTree.fromstring(resp.content or resp.text).find("channel")
        if channel is None:
            return BoardResult("teamtailor", slug, "error", error="not a job feed")
        jobs = [parse_job(i, company, slug, now) for i in channel.iterfind("item")]
        name = channel.findtext("title") or None
        status = "ok" if jobs else "empty"
        return BoardResult("teamtailor", slug, status, jobs, company_name=name)
    except RobotsBlocked as exc:
        return BoardResult("teamtailor", slug, "blocked", error=str(exc))
    except Exception as exc:
        return BoardResult("teamtailor", slug, "error", error=f"{type(exc).__name__}: {exc}")
