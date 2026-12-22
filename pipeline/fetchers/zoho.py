"""Zoho Recruit careers sites. Field notes: docs/ats-notes.md#zoho-recruit.

A company's careers site is `https://{host}/jobs/Careers`, where the host is
`{name}.zohorecruit.com`, `.in` or `.eu`; the slug is that whole host. The page carries
every job as JSON in `<input type="hidden" value="[...]" id="jobs">` (verified live
2026-12-22 with cheq and drinkprime). The JSON API the page's script also calls
(`/recruit/v2/public/Job_Openings`) is not used: robots.txt allows only `/jobs`,
`/careers` and a few form paths, then says `Disallow: /`. Pages are big (about 1.7 MB,
mostly script), with no ETag. An unknown name answers 200 with an error page.
"""

from __future__ import annotations

import html
import json
import re
from datetime import datetime

from pipeline.fetchers.base import BoardResult, build_job, day_time
from pipeline.http import PoliteClient, RobotsBlocked
from pipeline.models import Company, Job
from pipeline.text import html_to_text

PAGE = "https://{host}/jobs/Careers"
HOSTS = ("zohorecruit.com", "zohorecruit.in", "zohorecruit.eu")
INPUT = re.compile(r'<input type="hidden" value="([^"]*)" id="(jobs|meta)">')


def hidden(page: str) -> dict[str, object]:
    """The page's `jobs` and `meta` JSON inputs."""
    return {name: json.loads(html.unescape(value)) for value, name in INPUT.findall(page)}


def _title_slug(title: str) -> str:
    return re.sub(r"[^A-Za-z0-9]+", "-", title).strip("-") or "job"


def parse_job(raw: dict, company: Company, host: str, now: datetime) -> Job:
    title = str(raw.get("Posting_Title") or raw.get("Job_Opening_Name") or "")
    place = ", ".join(
        str(raw[k]).strip() for k in ("City", "State", "Country") if str(raw.get(k) or "").strip()
    )
    opened = str(raw.get("Date_Opened") or "")
    remote = raw.get("Remote_Job") in (True, "true", "Yes")
    return build_job(
        company=company,
        ats="zoho_recruit",
        slug=host,
        raw_id=raw["id"],
        title=title,
        apply_url=f"https://{host}/jobs/Careers/{raw['id']}/{_title_slug(title)}?source=CareerSite",
        now=now,
        locations=[place],
        posted_at=day_time(opened, now) if re.fullmatch(r"\d{4}-\d{2}-\d{2}", opened) else None,
        workplace="remote" if remote else None,
        type_hint=str(raw.get("Job_Type") or "") or None,
        description=html_to_text(str(raw.get("Job_Description") or "")) or None,
    )


def fetch(client: PoliteClient, company: Company, now: datetime, known: set[str]) -> BoardResult:
    host = (company.ats_slug or "").lower()
    try:
        if not host.endswith(HOSTS):
            return BoardResult("zoho_recruit", host, "not_found")  # not a Zoho Recruit host
        resp = client.get(PAGE.format(host=host))
        if resp.status in (404, 410):
            return BoardResult("zoho_recruit", host, "not_found")
        if resp.status != 200:
            return BoardResult("zoho_recruit", host, "error", error=f"HTTP {resp.status}")
        data = hidden(resp.text)
        if "jobs" not in data:
            return BoardResult("zoho_recruit", host, "not_found")  # error page: no such company
        rows = [r for r in data["jobs"] if r.get("Publish", True)]  # type: ignore[union-attr]
        if not rows:
            return BoardResult("zoho_recruit", host, "empty")
        org = (data.get("meta") or {}).get("org_info") or {}  # type: ignore[union-attr]
        jobs = [parse_job(r, company, host, now) for r in rows]
        return BoardResult("zoho_recruit", host, "ok", jobs, company_name=org.get("company_name"))
    except RobotsBlocked as exc:
        return BoardResult("zoho_recruit", host, "blocked", error=str(exc))
    except Exception as exc:  # one bad board must not stop the run
        return BoardResult("zoho_recruit", host, "error", error=f"{type(exc).__name__}: {exc}")
