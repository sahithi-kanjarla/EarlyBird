"""Freshteam (Freshworks) careers sites. Field notes: docs/ats-notes.md#freshteam.

Each company has `https://{slug}.freshteam.com/jobs`. robots.txt allows only `/jobs`
(the JSON API needs a key), so: the list page links every job as `/jobs/{id}/{title}`,
and each job page carries a schema.org JobPosting (verified live 2026-12-22 with
ninjacart and kwtsteel). List pages differ by theme, so only the links are read from
them. An unknown slug answers 200 with "We couldn't find"; no jobs: "No jobs found".
"""

from __future__ import annotations

import html
import re
from datetime import datetime

from pipeline.fetchers import jsonld
from pipeline.fetchers.base import BoardResult, build_job
from pipeline.http import PoliteClient, RobotsBlocked
from pipeline.models import Company, Job
from pipeline.text import html_to_text

LIST = "https://{slug}.freshteam.com/jobs"
JOB_LINK = re.compile(
    r"""href=["'](?:https://[\w-]+\.freshteam\.com)?(/jobs/([\w-]{6,})/[^"'#?]+)"""
)
# One request per job page. A board is read in full or not at all: a partial list would
# mark the unread jobs closed.
MAX_JOBS = 300


def job_links(page: str) -> dict[str, str]:
    """Job id -> path, in page order."""
    return {m.group(2): m.group(1) for m in JOB_LINK.finditer(page)}


def places(raw: dict) -> list[str]:
    """Freshteam puts the city in `addressRegion` and the state in `addressLocality`."""
    loc = raw.get("jobLocation")
    addr = loc.get("address") if isinstance(loc, dict) else None
    if not isinstance(addr, dict):
        return jsonld._places(raw)
    parts = (addr.get("addressRegion"), addr.get("addressLocality"), addr.get("addressCountry"))
    return [", ".join(str(p).strip() for p in parts if p and str(p).strip())]


def parse_job(raw: dict, company: Company, slug: str, now: datetime, job_id: str, url: str) -> Job:
    remote = str(raw.get("remote", "")).lower() == "true"
    return build_job(
        company=company,
        ats="freshteam",
        slug=slug,
        raw_id=job_id,
        title=html.unescape(str(raw.get("title") or "")),
        apply_url=url,
        now=now,
        locations=places(raw),
        # datePosted is not used: on some boards (cashflo-talent, remotestar-team) it moved
        # to a few minutes before each fetch, so it is not a publish date. Age comes from
        # when we first saw the job.
        posted_at=None,
        workplace="remote" if remote else None,
        type_hint=jsonld._type_hint(raw),
        description=html_to_text(html.unescape(str(raw.get("description") or ""))) or None,
        salary=jsonld._salary(raw.get("baseSalary")),
    )


def fetch(client: PoliteClient, company: Company, now: datetime, known: set[str]) -> BoardResult:
    slug = company.ats_slug or ""
    base = f"https://{slug}.freshteam.com"
    try:
        resp = client.get(LIST.format(slug=slug))
        if resp.status == 404 or "We couldn't find" in resp.text:
            return BoardResult("freshteam", slug, "not_found")
        if resp.status != 200:
            return BoardResult("freshteam", slug, "error", error=f"HTTP {resp.status}")
        links = job_links(resp.text)
        if not links:
            return BoardResult("freshteam", slug, "empty", from_cache=resp.from_cache)
        if len(links) > MAX_JOBS:
            return BoardResult(
                "freshteam", slug, "error", error=f"{len(links)} jobs, over {MAX_JOBS}"
            )
        jobs, name, failed = [], None, 0
        for job_id, path in links.items():
            page = client.get(base + path)
            if page.status != 200:
                failed += 1
                continue
            raw = next((p for p in jsonld.postings_in(page.text)), None)  # none: not public
            if raw:
                jobs.append(parse_job(raw, company, slug, now, job_id, base + path))
                org = raw.get("hiringOrganization")
                if isinstance(org, dict) and not name and org.get("name"):
                    name = html.unescape(str(org["name"]))
        if failed > 0.1 * len(links):
            error = f"{failed} of {len(links)} job pages failed"
            return BoardResult("freshteam", slug, "error", error=error)
        if not jobs:
            return BoardResult("freshteam", slug, "empty")
        return BoardResult("freshteam", slug, "ok", jobs, company_name=name)
    except RobotsBlocked as exc:
        return BoardResult("freshteam", slug, "blocked", error=str(exc))
    except Exception as exc:  # one bad board must not stop the run
        return BoardResult("freshteam", slug, "error", error=f"{type(exc).__name__}: {exc}")
