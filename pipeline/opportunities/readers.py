"""Readers that fill in real dates from official sites (live-checked 2026-12-22,
see docs/opportunities.md). Each takes the fetched text and returns facts; nothing is
guessed. When a site words a date loosely ("early February"), the words are kept as
written and the entry says the date is approximate.
"""

from __future__ import annotations

import html as html_lib
import json
import re
from datetime import UTC, datetime, timedelta

from pipeline.opportunities.model import Milestone, Opportunity

GSOC_API = "https://summerofcode.withgoogle.com/api/program/"
OUTREACHY = "https://www.outreachy.org/apply/project-selection/"
MLH_EVENTS = "https://www.mlh.com/seasons/{season}/events"
GITHUB_SEARCH = "https://api.github.com/search/issues"

GSOC_SHOWN = [  # the milestones a contributor cares about, in order
    "org_announce_public",
    "contributor_proposals_open",
    "proposal_deadline",
    "project_announce_public",
    "project_work_start",
]


def _dt(text: str | None) -> datetime | None:
    if not text:
        return None
    try:
        d = datetime.fromisoformat(text.replace("Z", "+00:00"))
    except ValueError:
        return None
    return d if d.tzinfo else d.replace(tzinfo=UTC)


# --- Google Summer of Code (public JSON used by the official site) --------------------


def gsoc(base: Opportunity, text: str, now: datetime) -> Opportunity:
    programs = json.loads(text)
    active = [p for p in programs if p.get("is_active")] or programs
    program = max(active, key=lambda p: p.get("name", ""))
    when = {m["name"]: _dt(m.get("datetime")) for m in program.get("milestones", [])}
    labels = {m["name"]: m.get("label", m["name"]) for m in program.get("milestones", [])}
    opens, deadline = when.get("contributor_proposals_open"), when.get("proposal_deadline")
    status = "unknown"
    if opens and deadline:
        status = "upcoming" if now < opens else "open" if now <= deadline else "closed"
    return base.model_copy(
        update={
            "name": f"{base.name} {program.get('name', '')}".strip(),
            "status": status,
            "opens_at": opens,
            "deadline": deadline,
            "deadline_label": "Contributor proposals due",
            "starts_at": when.get("project_work_start"),
            "milestones": [
                Milestone(label=labels[k], at=when[k]) for k in GSOC_SHOWN if when.get(k)
            ],
            "source": GSOC_API,
            "checked_at": now,
        }
    )


# --- Outreachy (its own apply page) -----------------------------------------------------

CELL = re.compile(r"<t[dh][^>]*>(.*?)</t[dh]>", re.S)
ROW = re.compile(r"<tr[^>]*>(.*?)</tr>", re.S)


def _text(fragment: str) -> str:
    return " ".join(html_lib.unescape(re.sub(r"<[^>]+>", " ", fragment)).split())


def outreachy(base: Opportunity, text: str, now: datetime) -> Opportunity:
    low = text.lower()
    if "applications are currently closed" in low or "application period is now closed" in low:
        status = "closed"
    elif "applications are open" in low or "initial applications are open" in low:
        status = "open"
    else:
        status = "unknown"
    milestones = []
    table = text[text.find("Important Round Dates") :] if "Important Round Dates" in text else ""
    for row in ROW.findall(table[: table.find("</table>")] if table else ""):
        cells = [_text(c) for c in CELL.findall(row)]
        if len(cells) == 3 and cells[0] != "Important Round Dates":
            milestones.append(Milestone(label=cells[0], text=f"{cells[1]} / {cells[2]}"))
    return base.model_copy(
        update={
            "status": status,
            "milestones": milestones,
            "note": "Two rounds a year (mid-year / end of year). Dates as the site words them.",
            "source": OUTREACHY,
            "checked_at": now,
        }
    )


# --- MLH hackathons (schema.org Event markup on the season page) -------------------------

EVENT = re.compile(r'<a href="([^"]*)"[^>]*itemType="https://schema.org/Event">(.*?)</a>', re.S)


def _meta(block: str, prop: str) -> str:
    m = re.search(rf'itemProp="{prop}" content="([^"]*)"', block)
    return html_lib.unescape(m.group(1)) if m else ""


def mlh_season(now: datetime) -> int:
    """MLH seasons are named by the year they end in (the 2027 season starts mid-2026)."""
    return now.year + 1 if now.month >= 7 else now.year


def mlh(base: Opportunity, text: str, now: datetime, days: int = 60) -> list[Opportunity]:
    out = []
    for href, block in EVENT.findall(text):
        start, end = _dt(_meta(block, "startDate")), _dt(_meta(block, "endDate"))
        if not start or start < now - timedelta(days=1) or start > now + timedelta(days=days):
            continue
        name = re.search(r"<h4[^>]*>(.*?)</h4>", block, re.S)
        online = "OnlineEventAttendanceMode" in block
        country = _meta(block, "addressCountry")
        city = ", ".join(x for x in (_meta(block, "addressLocality"), country) if x)
        url = _meta(block, "url") or html_lib.unescape(href).split("?")[0]
        tags = ["hackathon", "online" if online else "in_person"]
        if online or country == "IN":
            tags.append("india_ok")
        out.append(
            Opportunity(
                id=f"mlh:{url}",
                name=_text(name.group(1)) if name else url,
                org="MLH",
                url=url,
                kind="hackathon",
                tags=tags,
                status="upcoming" if start > now else "open",
                starts_at=start,
                ends_at=end,
                location="Online" if online else city,
                what="Student hackathon." if not online else "Online student hackathon.",
                india_ok=True if online or country == "IN" else None,
                source=base.url,
                checked_at=now,
            )
        )
    return sorted(out, key=lambda o: o.starts_at or now)


# --- GitHub good first issues (search API) ----------------------------------------------


def github_query(repos: list[str]) -> str:
    scope = " ".join(f"repo:{r}" for r in repos)
    return f'{scope} is:issue is:open label:"good first issue" no:assignee'


def github_issues(text: str, skill: str, now: datetime) -> list[Opportunity]:
    out = []
    for it in json.loads(text).get("items", []):
        repo = it.get("repository_url", "").removeprefix("https://api.github.com/repos/")
        out.append(
            Opportunity(
                id=f"gh:{repo}#{it.get('number')}",
                name=it.get("title", "").strip(),
                org=repo,
                url=it.get("html_url", ""),
                kind="issue",
                what=f"Beginner-friendly issue, {it.get('comments', 0)} comments so far.",
                who="Anyone; comment on the issue before you start",
                cost="Free",
                grad_ok=True,
                india_ok=True,
                location="Online",
                tags=["open_source", "good_first_issue", skill],
                status="open",
                opens_at=_dt(it.get("created_at")),
                source="GitHub search",
                checked_at=now,
            )
        )
    return out
