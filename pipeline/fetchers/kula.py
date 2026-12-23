"""Kula careers sites (Cashfree, CleverTap, Plum...). Field notes: docs/ats-notes.md#kula.

`https://careers.kula.ai/{slug}` is one page that carries every open job, with its whole text,
in the data its script starts from (`self.__next_f.push([1,"..."])`; verified live 2026-12-23).
robots.txt allows the pages and closes `/api/`, so only the page is read. `launch_at` is the
publish date. Long texts sit in rows of their own and the job points to them ("$1f").
An unknown slug is a 404.
"""

from __future__ import annotations

import json
import re
from datetime import datetime

from pipeline.fetchers.base import BoardResult, build_job
from pipeline.http import PoliteClient, RobotsBlocked
from pipeline.models import Company, Job
from pipeline.text import html_to_text

PAGE = "https://careers.kula.ai/{slug}"
CHUNK = re.compile(r'self\.__next_f\.push\(\[1,("(?:[^"\\]|\\.)*")\]\)')
JOB = re.compile(r'\{"id":\d+,"account_id":\d+,"title":')
TEXT_ROW = re.compile(rb"([0-9a-f]+):T([0-9a-f]+),")
NAME = re.compile(r'"property":"og:site_name","content":("(?:[^"\\]|\\.)*")')
WORKPLACE = {"office": "onsite", "remote": "remote", "hybrid": "hybrid"}


def page_data(page: str) -> tuple[str, dict[str, str]]:
    """The page's data as one text, and its long texts by row name ("1f")."""
    data = "".join(json.loads(c) for c in CHUNK.findall(page))
    raw, rows, at = data.encode(), {}, 0
    while at < len(raw):
        text = TEXT_ROW.match(raw, at)
        if text:  # a text row says its length in bytes and has no line end
            end = text.end() + int(text.group(2), 16)
            rows[text.group(1).decode()] = raw[text.end() : end].decode("utf-8", "replace")
            at = end
        else:
            line = raw.find(b"\n", at)
            at = len(raw) if line < 0 else line + 1
    return data, rows


def listed_jobs(data: str) -> list[dict]:
    found = {}
    decoder = json.JSONDecoder()
    for m in JOB.finditer(data):
        raw, _ = decoder.raw_decode(data, m.start())
        if raw.get("listed", True) and raw.get("on_career_page", True):
            found[raw["id"]] = raw
    return list(found.values())


def _slug(title: str) -> str:
    return re.sub(r"[^a-z0-9]+", "-", title.lower()).strip("-")


def parse_job(raw: dict, rows: dict[str, str], company: Company, slug: str, now: datetime) -> Job:
    more = raw.get("ats_job") or {}
    text = more.get("job_description") or ""
    if text.startswith("$"):
        text = rows.get(text[1:], "")
    launched = raw.get("launch_at")
    return build_job(
        company=company,
        ats="kula",
        slug=slug,
        raw_id=raw["id"],
        title=raw["title"],
        apply_url=f"{PAGE.format(slug=slug)}/{raw['id']}-{_slug(raw['title'])}",
        now=now,
        locations=[o.get("location") or "" for o in more.get("offices") or []],
        posted_at=min(datetime.fromisoformat(launched), now) if launched else None,
        workplace=WORKPLACE.get(more.get("workplace") or ""),
        type_hint=more.get("employment_type"),
        department=(more.get("ats_department") or {}).get("name"),
        description=html_to_text(text) or None,
    )


def fetch(client: PoliteClient, company: Company, now: datetime, known: set[str]) -> BoardResult:
    slug = (company.ats_slug or "").lower()
    try:
        resp = client.get(PAGE.format(slug=slug))
        if resp.status == 404:
            return BoardResult("kula", slug, "not_found")
        if resp.status != 200:
            return BoardResult("kula", slug, "error", error=f"HTTP {resp.status}")
        data, rows = page_data(resp.text)
        if not data:
            return BoardResult("kula", slug, "error", error="no data in the page")
        jobs = [parse_job(j, rows, company, slug, now) for j in listed_jobs(data)]
        name = NAME.search(data)
        return BoardResult(
            "kula",
            slug,
            "ok" if jobs else "empty",
            jobs,
            company_name=json.loads(name.group(1)) if name else None,
        )
    except RobotsBlocked as exc:
        return BoardResult("kula", slug, "blocked", error=str(exc))
    except Exception as exc:
        return BoardResult("kula", slug, "error", error=f"{type(exc).__name__}: {exc}")
