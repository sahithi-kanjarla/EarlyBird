"""Oracle Recruiting careers sites. Field notes: docs/ats-notes.md#oracle-recruiting.

Large employers host their careers site on `{pod}.oraclecloud.com`. The slug is that host and
the site's number: `eeho.fa.us2.oraclecloud.com/CX_45001` (Oracle itself; verified live
2026-12-23). The list gives a day, not a time, and no text; the text is one request per job,
so it is read once, for new software, data and AI jobs. Only jobs in India from the last month
are read, newest first.
"""

from __future__ import annotations

from datetime import datetime

from pipeline.fetchers.base import INDIA_RECENT, BoardResult, build_job, day_time
from pipeline.fetchers.eightfold import TECH
from pipeline.http import PoliteClient, RobotsBlocked
from pipeline.match import title_keys
from pipeline.models import Company, Job, make_job_id
from pipeline.rules import load_rules
from pipeline.text import html_to_text

API = "https://{host}/hcmRestApi/resources/latest/"
LIST = (
    "recruitingCEJobRequisitions?onlyData=true&expand=requisitionList.secondaryLocations"
    "&finder=findReqs;siteNumber={site},limit=100,offset={offset},"
    "sortBy=POSTING_DATES_DESC,location=India"
)
DETAILS = (
    "recruitingCEJobRequisitionDetails?onlyData=true&expand=all"
    "&finder=ById;Id=%22{id}%22,siteNumber={site}"
)
JOB_URL = "https://{host}/hcmUI/CandidateExperience/en/sites/{site}/job/{id}"
MAX_PAGES = 15
TEXTS = ("ExternalDescriptionStr", "ExternalResponsibilitiesStr", "ExternalQualificationsStr")


def _places(raw: dict) -> list[str]:
    more = raw.get("secondaryLocations") or []
    return [raw.get("PrimaryLocation") or "", *(x.get("Name") or "" for x in more)]


def in_india(raw: dict) -> bool:
    more = raw.get("secondaryLocations") or []
    return "IN" in (raw.get("PrimaryLocationCountry"), *(x.get("CountryCode") for x in more))


def parse_job(raw: dict, company: Company, slug: str, now: datetime, text: str | None) -> Job:
    host, _, site = slug.partition("/")
    return build_job(
        company=company,
        ats="oracle",
        slug=slug,
        raw_id=raw["Id"],
        title=raw["Title"],
        apply_url=JOB_URL.format(host=host, site=site, id=raw["Id"]),
        now=now,
        locations=_places(raw),
        posted_at=day_time(raw.get("PostedDate"), now),
        workplace=raw.get("WorkplaceType"),
        description=text,
    )


def _text(client: PoliteClient, host: str, site: str, job_id: str) -> str | None:
    url = API.format(host=host) + DETAILS.format(id=job_id, site=site)
    resp = client.get(url, cache=False)
    rows = resp.json().get("items") if resp.status == 200 else None
    if not rows:
        return None
    return "\n".join(html_to_text(rows[0].get(k)) or "" for k in TEXTS).strip() or None


def fetch(client: PoliteClient, company: Company, now: datetime, known: set[str]) -> BoardResult:
    slug = company.ats_slug or ""
    host, _, site = slug.partition("/")
    try:
        rows: dict[str, dict] = {}
        since = (now - INDIA_RECENT).date().isoformat()
        for page in range(MAX_PAGES):
            url = API.format(host=host) + LIST.format(site=site, offset=page * 100)
            resp = client.get(url, cache=False)
            if resp.status == 404:
                return BoardResult("oracle", slug, "not_found")
            if resp.status != 200:
                return BoardResult("oracle", slug, "error", error=f"HTTP {resp.status}")
            items = resp.json().get("items") or []
            if not items:
                return BoardResult("oracle", slug, "error", error="no search result")
            found = items[0].get("requisitionList") or []
            recent = [r for r in found if (r.get("PostedDate") or "") >= since]
            rows |= {r["Id"]: r for r in recent if in_india(r)}
            if len(recent) < len(found) or not found:
                break
        rules, jobs = load_rules(), []
        for raw in rows.values():
            new = make_job_id("oracle", slug, raw["Id"]) not in known
            wanted = new and TECH & set(title_keys(raw["Title"], rules))
            text = _text(client, host, site, raw["Id"]) if wanted else None
            jobs.append(parse_job(raw, company, slug, now, text))
        return BoardResult("oracle", slug, "ok" if jobs else "empty", jobs)
    except RobotsBlocked as exc:
        return BoardResult("oracle", slug, "blocked", error=str(exc))
    except Exception as exc:
        return BoardResult("oracle", slug, "error", error=f"{type(exc).__name__}: {exc}")
