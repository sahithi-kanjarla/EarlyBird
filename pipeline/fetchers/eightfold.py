"""Eightfold careers sites (Microsoft, NVIDIA, Qualcomm, PayPal...). Notes: docs/ats-notes.md.

`GET {host}/api/pcsx/search?domain={company}` lists jobs, 10 a page, newest first; the text
is in `/api/pcsx/position_details` (verified live 2026-12-23). Their robots.txt closes the
site but says "Allow: /api/pcsx". These companies have thousands of jobs, so only those in
India from the last month are read, and the text only once, for new jobs in software, data
and AI. The slug is the careers host; the company's id is the `domain` they ask for.
"""

from __future__ import annotations

import re
from datetime import UTC, datetime

from pipeline.fetchers.base import INDIA_RECENT, BoardResult, build_job
from pipeline.http import PoliteClient, RobotsBlocked
from pipeline.match import title_keys
from pipeline.models import Company, Job, make_job_id
from pipeline.region import INDIA
from pipeline.rules import load_rules
from pipeline.text import html_to_text

SEARCH = "https://{host}/api/pcsx/search"
DETAILS = "https://{host}/api/pcsx/position_details"
MAX_PAGES = 40
TECH = {"product_engineer", "data_engineering", "data_science", "ai", "fullstack", "backend"}
TECH |= {"frontend", "mobile", "devops", "software", "solutions"}


def _place(text: str) -> str:
    """ "India, Telangana, Hyderabad" -> "Hyderabad, Telangana, India"; some sites already
    end with the country, and some leave it out ("Bangalore BTP")."""
    text = re.sub(r"^IN-|\(\d+\)", "", text)  # Lam: "IN-Bangalore (3811)"
    parts = ["India" if p.strip() == "IND" else p.strip() for p in text.split(",") if p.strip()]
    if parts and parts[0] == "India":
        parts.reverse()
    elif "India" not in parts and INDIA.search(text):
        parts.append("India")
    return ", ".join(parts)


def parse_job(raw: dict, company: Company, host: str, now: datetime, text: str | None) -> Job:
    return build_job(
        company=company,
        ats="eightfold",
        slug=host,
        raw_id=raw["id"],
        title=raw["name"],
        apply_url=f"https://{host}{raw['positionUrl']}",
        now=now,
        locations=[_place(x) for x in raw.get("locations") or []],
        posted_at=min(datetime.fromtimestamp(raw["postedTs"], UTC), now),
        workplace=raw.get("workLocationOption"),
        department=raw.get("department"),
        description=text,
    )


def _text(client: PoliteClient, host: str, company: Company, job_id: int) -> str | None:
    params = {"position_id": str(job_id), "domain": company.id, "hl": "en"}
    resp = client.get(DETAILS.format(host=host), params=params, cache=False)
    if resp.status != 200:
        return None
    return html_to_text(resp.json()["data"].get("jobDescription")) or None


def fetch(client: PoliteClient, company: Company, now: datetime, known: set[str]) -> BoardResult:
    host = company.ats_slug or ""
    try:
        rows: dict[int, dict] = {}
        for page in range(MAX_PAGES):
            params = {
                "domain": company.id,
                "query": "",
                "location": "India",
                "start": str(page * 10),
                "sort_by": "timestamp",
            }
            resp = client.get(SEARCH.format(host=host), params=params, cache=False)
            if resp.status == 404:
                return BoardResult("eightfold", host, "not_found")
            if resp.status != 200:
                return BoardResult("eightfold", host, "error", error=f"HTTP {resp.status}")
            found = resp.json()["data"]["positions"]
            since = (now - INDIA_RECENT).timestamp()
            recent = [r for r in found if r["postedTs"] >= since]
            rows |= {r["id"]: r for r in recent}
            if len(recent) < len(found) or not found:
                break
        rules, jobs = load_rules(), []
        for raw in rows.values():
            new = make_job_id("eightfold", host, raw["id"]) not in known
            wanted = new and TECH & set(title_keys(raw["name"], rules))
            text = _text(client, host, company, raw["id"]) if wanted else None
            jobs.append(parse_job(raw, company, host, now, text))
        return BoardResult("eightfold", host, "ok" if jobs else "empty", jobs)
    except RobotsBlocked as exc:
        return BoardResult("eightfold", host, "blocked", error=str(exc))
    except Exception as exc:
        return BoardResult("eightfold", host, "error", error=f"{type(exc).__name__}: {exc}")
