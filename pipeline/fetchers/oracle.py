"""Oracle Recruiting careers sites. Field notes: docs/ats-notes.md#oracle-recruiting.

Large employers host their careers site on `{pod}.oraclecloud.com`. The slug is that host and
the site's number: `eeho.fa.us2.oraclecloud.com/CX_45001` (Oracle itself; verified live
2026-12-23). The list gives a day, not a time, and no text; the text is one request per job,
so it is read once, for new software, data and AI jobs. Only jobs in India from the last month
are read, newest first. A site with more than MAX_PAGES of them (Kotak posts 1,500 a week, mostly
sales) is also searched for the KEYWORDS, so its software and data jobs are all found.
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
PAGE = 100
MAX_PAGES = 15
KEYWORDS = ("software", "engineer", "data")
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


def _search(client: PoliteClient, slug: str, page: int, keyword: str = "") -> list[dict] | str:
    """One page of the site's jobs for India, newest first, or what went wrong."""
    host, _, site = slug.partition("/")
    url = API.format(host=host) + LIST.format(site=site, offset=page * PAGE)
    resp = client.get(url + (f",keyword={keyword}" if keyword else ""), cache=False)
    if resp.status != 200:
        return f"HTTP {resp.status}"
    items = resp.json().get("items") or []
    return items[0].get("requisitionList") or [] if items else "no search result"


def first_ids(client: PoliteClient, slug: str) -> set[str] | None:
    """The ids on the first page of a site's jobs for India, or None when it does not answer."""
    try:
        found = _search(client, slug, 0)
    except Exception:
        return None
    return None if isinstance(found, str) else {str(r["Id"]) for r in found}


def fetch(client: PoliteClient, company: Company, now: datetime, known: set[str]) -> BoardResult:
    slug = company.ats_slug or ""
    host, _, site = slug.partition("/")
    try:
        rows: dict[str, dict] = {}
        back_to = None
        since = (now - INDIA_RECENT).date().isoformat()
        for page in range(MAX_PAGES):
            found = _search(client, slug, page)
            if found == "HTTP 404":
                return BoardResult("oracle", slug, "not_found")
            if isinstance(found, str):
                return BoardResult("oracle", slug, "error", error=found)
            recent = [r for r in found if (r.get("PostedDate") or "") >= since]
            rows |= {r["Id"]: r for r in recent if in_india(r)}
            if len(recent) < len(found) or not found:
                break
        else:  # more recent jobs than we read
            back_to = day_time(min(r["PostedDate"] for r in recent), now)
            for word in KEYWORDS:
                found = _search(client, slug, 0, word)
                if isinstance(found, str):
                    return BoardResult("oracle", slug, "error", error=found)
                rows |= {
                    r["Id"]: r
                    for r in found
                    if (r.get("PostedDate") or "") >= since and in_india(r)
                }
        rules, jobs = load_rules(), []
        for raw in rows.values():
            new = make_job_id("oracle", slug, raw["Id"]) not in known
            wanted = new and TECH & set(title_keys(raw["Title"], rules))
            text = _text(client, host, site, raw["Id"]) if wanted else None
            jobs.append(parse_job(raw, company, slug, now, text))
        status = "ok" if jobs else "empty"
        return BoardResult("oracle", slug, status, jobs, read_back_to=back_to)
    except RobotsBlocked as exc:
        return BoardResult("oracle", slug, "blocked", error=str(exc))
    except Exception as exc:
        return BoardResult("oracle", slug, "error", error=f"{type(exc).__name__}: {exc}")
