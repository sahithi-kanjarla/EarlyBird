"""Greenhouse job board API. Field notes: docs/ats-notes.md#greenhouse.

The list call skips descriptions (12x smaller). Descriptions are fetched only for job ids
we have not seen: one by one when there are few, or one `?content=true` call when many, or
when at least half the board is new (a first fetch): then that one call costs little more
than the jobs it brings, and the shared API host is paced, so requests are the cost.
"""

from __future__ import annotations

import re
from datetime import datetime

from pipeline.fetchers.base import BoardResult, build_job
from pipeline.http import PoliteClient, RobotsBlocked
from pipeline.models import Company, Job
from pipeline.text import html_to_text

API = "https://boards-api.greenhouse.io/v1/boards/{slug}"
ONE_BY_ONE_LIMIT = 10


def parse_job(raw: dict, company: Company, slug: str, now: datetime) -> Job:
    name = (raw.get("location") or {}).get("name") or ""
    departments = [d["name"] for d in raw.get("departments") or [] if d.get("name")]
    content = raw.get("content")
    return build_job(
        company=company,
        ats="greenhouse",
        slug=slug,
        raw_id=raw["id"],
        title=raw["title"],
        apply_url=raw["absolute_url"],
        now=now,
        locations=[part for part in re.split(r"\s*[;|]\s*", name) if part],
        posted_at=datetime.fromisoformat(raw["first_published"])
        if raw.get("first_published")
        else None,
        department=", ".join(departments) or None,
        description=html_to_text(content, escaped=True) if content else None,
    )


def fetch(client: PoliteClient, company: Company, now: datetime, known: set[str]) -> BoardResult:
    slug = company.ats_slug or ""
    base = API.format(slug=slug)
    try:
        resp = client.get(f"{base}/jobs")
        if resp.status == 404:
            return BoardResult("greenhouse", slug, "not_found")
        if resp.status != 200:
            return BoardResult("greenhouse", slug, "error", error=f"HTTP {resp.status}")
        listing = resp.json()["jobs"]
        if not listing:
            return BoardResult("greenhouse", slug, "empty", from_cache=resp.from_cache)
        new_ids = {j["id"] for j in listing} - {
            int(i.rsplit(":", 1)[1]) for i in known if i.startswith(f"greenhouse:{slug}:")
        }
        details = _descriptions(client, base, new_ids, len(listing))
        jobs = [
            parse_job({**raw, **details.get(raw["id"], {})}, company, slug, now) for raw in listing
        ]
        return BoardResult("greenhouse", slug, "ok", jobs, from_cache=resp.from_cache)
    except RobotsBlocked as exc:
        return BoardResult("greenhouse", slug, "blocked", error=str(exc))
    except Exception as exc:  # one bad board must not stop the run
        return BoardResult("greenhouse", slug, "error", error=f"{type(exc).__name__}: {exc}")


def _descriptions(
    client: PoliteClient, base: str, ids: set[int], total: int | None = None
) -> dict[int, dict]:
    """Fetch `content` and `departments` for new job ids (`total`: jobs on the board)."""
    if not ids:
        return {}
    if len(ids) > ONE_BY_ONE_LIMIT or (total and len(ids) > 1 and 2 * len(ids) >= total):
        resp = client.get(f"{base}/jobs", params={"content": "true"})
        if resp.status != 200:
            return {}
        return {j["id"]: j for j in resp.json()["jobs"] if j["id"] in ids}
    found = {}
    for job_id in sorted(ids):
        resp = client.get(f"{base}/jobs/{job_id}")
        if resp.status == 200:
            found[job_id] = resp.json()
    return found
