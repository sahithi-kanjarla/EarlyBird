"""Fallback for a company's own careers page that carries schema.org `JobPosting` data.

Many careers sites put each job into the page as JSON-LD (`<script type=
"application/ld+json">`), the structured data search engines read. The board is the page
itself: `ats` is `careers_page` and the slug is the page address without `https://`
(`acme.com/careers`). Only pages on the company's own domain are used (checked in
discovery and again by `verify`), so this never reads a job board.

1. JobPostings on the careers page itself (some sites list every job there).
2. Otherwise, links on that page that look like job pages (same site, path under the
   careers path or containing job/position/opening/vacancy), up to MAX_LINKS, each read
   for its own JobPosting. Pages go through the ETag cache, so unchanged ones are cheap.

Postings whose `validThrough` has passed are skipped, and so are postings whose
`hiringOrganization` is someone else (a page that lists other employers' jobs is a job
board, not a careers page): the employer must have the company's domain in its `url` /
`sameAs`, or a name that matches the company.
"""

from __future__ import annotations

import hashlib
import html
import json
import re
from datetime import datetime
from urllib.parse import urljoin, urlparse

from pipeline.fetchers.base import BoardResult, build_job, day_time
from pipeline.http import Fetched, PoliteClient, RobotsBlocked
from pipeline.models import Company, Job, Salary
from pipeline.text import html_to_text

MAX_LINKS = 30
LD_BLOCK = re.compile(
    r"<script[^>]+type=[\"']application/ld\+json[\"'][^>]*>(.*?)</script>", re.I | re.S
)
HREF = re.compile(r"""href=["']([^"'#]+)["']""", re.I)
JOB_PATH = re.compile(r"/(jobs?|positions?|openings?|vacanc(y|ies)|roles?|careers?)/[^/?]+", re.I)
TYPES = {
    "full_time": "fulltime",
    "fulltime": "fulltime",
    "part_time": "part-time",
    "intern": "intern",
    "internship": "intern",
    "contractor": "contract",
    "contract": "contract",
    "temporary": "temporary",
}


def postings_in(page: str) -> list[dict]:
    """Every JSON-LD object of @type JobPosting in a page (also inside @graph lists and
    ItemList elements). Broken JSON blocks are skipped."""
    found: list[dict] = []

    def walk(node: object) -> None:
        if isinstance(node, list):
            for item in node:
                walk(item)
        elif isinstance(node, dict):
            kind = node.get("@type")
            kinds = kind if isinstance(kind, list) else [kind]
            if "JobPosting" in kinds:
                found.append(node)
                return
            for key in ("@graph", "itemListElement", "item", "mainEntity"):
                if key in node:
                    walk(node[key])

    for block in LD_BLOCK.findall(page):
        # As written first: unescaping would turn &quot; inside a JSON string (Freshteam's
        # descriptions) into a bare quote. Some sites escape the whole block instead.
        for text in (block.strip(), html.unescape(block.strip())):
            try:
                walk(json.loads(text, strict=False))
                break
            except (json.JSONDecodeError, ValueError):
                continue
    return found


def _text(value: object) -> str:
    if isinstance(value, dict):
        return str(value.get("name") or value.get("value") or "")
    return str(value or "")


def _places(raw: dict) -> list[str]:
    spots = raw.get("jobLocation") or []
    out = []
    for spot in spots if isinstance(spots, list) else [spots]:
        addr = spot.get("address") if isinstance(spot, dict) else None
        if isinstance(addr, dict):
            parts = [addr.get("addressLocality"), addr.get("addressRegion")]
            parts.append(_text(addr.get("addressCountry")))
            out.append(", ".join(str(p).strip() for p in parts if p and str(p).strip()))
        elif isinstance(addr, str):
            out.append(addr)
    return out


def _when(value: object, now: datetime) -> datetime | None:
    text = str(value or "").strip()
    if not text:
        return None
    if len(text) <= 10:
        return day_time(text, now)
    try:
        when = datetime.fromisoformat(text.replace("Z", "+00:00"))
    except ValueError:
        return day_time(text[:10], now)
    return when if when.tzinfo else day_time(text[:10], now)


def _salary(raw: object) -> Salary | None:
    if not isinstance(raw, dict):
        return None
    value = raw.get("value") if isinstance(raw.get("value"), dict) else {}
    low = value.get("minValue", value.get("value"))
    high = value.get("maxValue")
    try:
        low = float(low) if low not in (None, "") else None
        high = float(high) if high not in (None, "") else None
    except (TypeError, ValueError):
        return None
    if low is None and high is None:
        return None
    return Salary(min=low, max=high, currency=raw.get("currency"), interval=value.get("unitText"))


def _type_hint(raw: dict) -> str | None:
    kind = raw.get("employmentType")
    kind = kind[0] if isinstance(kind, list) and kind else kind
    return TYPES.get(str(kind or "").strip().lower().replace("-", "_").replace(" ", "_"))


def posting_id(raw: dict, url: str) -> str:
    """The posting's own identifier when it has one, else a short hash of its address."""
    ident = raw.get("identifier")
    value = _text(ident) if ident else ""
    value = re.sub(r"[^\w.-]+", "-", value).strip("-")[:60]
    return value or hashlib.sha1(url.encode()).hexdigest()[:12]


def parse_job(raw: dict, company: Company, slug: str, now: datetime, url: str) -> Job:
    remote = "remote" if str(raw.get("jobLocationType", "")).upper() == "TELECOMMUTE" else None
    places = _places(raw)
    if remote and raw.get("applicantLocationRequirements"):
        reqs = raw["applicantLocationRequirements"]
        places += [_text(r) for r in (reqs if isinstance(reqs, list) else [reqs])]
    link = raw.get("url") if str(raw.get("url", "")).startswith("http") else url
    return build_job(
        company=company,
        ats="careers_page",
        slug=slug,
        raw_id=posting_id(raw, link),
        title=html.unescape(str(raw.get("title") or "")),
        apply_url=link,
        now=now,
        locations=places,
        posted_at=_when(raw.get("datePosted"), now),
        workplace=remote,
        type_hint=_type_hint(raw),
        department=_text(raw.get("occupationalCategory")) or None,
        description=html_to_text(html.unescape(str(raw.get("description") or ""))) or None,
        salary=_salary(raw.get("baseSalary")),
    )


def _plain(text: str) -> str:
    return re.sub(r"[^a-z0-9]", "", text.lower())


def own_posting(raw: dict, company: Company) -> bool:
    """Is the posting's employer the company itself? A posting that names no employer is
    taken as the site's own."""
    org = raw.get("hiringOrganization")
    if not org:
        return True
    if not isinstance(org, dict):
        org = {"name": str(org)}
    home = company.id.lower()
    for key in ("url", "sameAs"):
        links = org.get(key)
        for link in links if isinstance(links, list) else [links]:
            parts = urlparse(str(link or ""))
            host = parts.netloc.lower().removeprefix("www.")
            # The employer's homepage on the company's domain. A deeper path there
            # (lobox.com/<employer>) is a profile on a platform that hosts other employers.
            own = host == home or host.endswith("." + home)
            if own and parts.path.strip("/") == "":
                return True
    name = _plain(str(org.get("name") or ""))
    label = _plain(home.split(".")[0])
    names = {label, _plain(company.name)} - {""}
    return bool(name) and any(n in name or name in n for n in names)


def _live(raw: dict, now: datetime) -> bool:
    until = _when(raw.get("validThrough"), now) if raw.get("validThrough") else None
    return bool(raw.get("title")) and (until is None or until >= now.replace(hour=0, minute=0))


def job_links(page: str, page_url: str) -> list[str]:
    """Links on the careers page that look like single job pages on the same site."""
    here = urlparse(page_url)
    out: dict[str, None] = {}
    for href in HREF.findall(page):
        link = urljoin(page_url, html.unescape(href)).split("#")[0]
        parts = urlparse(link)
        if parts.netloc != here.netloc or parts.path.rstrip("/") == here.path.rstrip("/"):
            continue
        deeper = parts.path.startswith(here.path.rstrip("/") + "/") and here.path not in ("", "/")
        if deeper or JOB_PATH.search(parts.path):
            out[link] = None
    return list(out)[:MAX_LINKS]


def fetch(client: PoliteClient, company: Company, now: datetime, known: set[str]) -> BoardResult:
    return read(client, company, now)


def read(
    client: PoliteClient,
    company: Company,
    now: datetime,
    max_links: int = MAX_LINKS,
    page: str | None = None,
) -> BoardResult:
    """Read the careers page (and up to `max_links` job pages it links to). `page`: its HTML,
    when the caller has just read it."""
    slug = company.ats_slug or ""
    url = f"https://{slug}"
    try:
        resp = client.get(url) if page is None else Fetched(url, 200, page)
        if resp.status in (404, 410):
            return BoardResult("careers_page", slug, "not_found")
        if resp.status != 200:
            return BoardResult("careers_page", slug, "error", error=f"HTTP {resp.status}")
        found = [(raw, url) for raw in postings_in(resp.text)]
        if not found:
            for link in job_links(resp.text, url)[:max_links]:
                job_page = client.get(link)
                if job_page.status == 200:
                    found += [(raw, link) for raw in postings_in(job_page.text)]
        jobs = {}
        for raw, where in found:
            if _live(raw, now) and own_posting(raw, company):
                job = parse_job(raw, company, slug, now, where)
                jobs.setdefault(job.id, job)
        if not jobs:
            return BoardResult("careers_page", slug, "empty", from_cache=resp.from_cache)
        return BoardResult("careers_page", slug, "ok", list(jobs.values()))
    except RobotsBlocked as exc:
        return BoardResult("careers_page", slug, "blocked", error=str(exc))
    except Exception as exc:
        return BoardResult("careers_page", slug, "error", error=f"{type(exc).__name__}: {exc}")
