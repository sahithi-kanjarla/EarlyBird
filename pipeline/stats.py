"""Coverage numbers for `python -m pipeline stats`: companies by hiring system and the jobs
we hold (open, fresh in 24 hours, in India, internships and new-grad roles)."""

from __future__ import annotations

import re
from collections import Counter
from dataclasses import dataclass, field
from datetime import datetime, timedelta

from pipeline.freshness import is_fresh, shown_time
from pipeline.match import title_keys
from pipeline.models import Company
from pipeline.region import INDIA, in_india, open_to_india
from pipeline.rules import load_rules
from pipeline.state import State


@dataclass
class Stats:
    companies: Counter[str] = field(default_factory=Counter)
    verified: Counter[str] = field(default_factory=Counter)  # board linked from the website
    open_jobs: Counter[str] = field(default_factory=Counter)  # by system
    fresh_24h: Counter[str] = field(default_factory=Counter)
    india: int = 0
    india_fresh: int = 0
    remote_india: int = 0  # remote and open to India (worldwide or Asia-Pacific), not in India
    remote_india_fresh: int = 0
    early: Counter[str] = field(default_factory=Counter)  # internship / new_grad, open
    early_fresh: Counter[str] = field(default_factory=Counter)
    active_boards: int = 0  # boards with a job new in the last 7 days


ACTIVE_DAYS = 7  # as in jobs.ACTIVE_DAYS
SLOTS = 12  # as in jobs.SLOTS: hourly runs, quiet boards every 12 hours


def compute(companies: list[Company], state: State, now: datetime) -> Stats:
    s = Stats()
    for c in companies:
        s.companies[c.ats] += 1
        s.verified[c.ats] += c.ats_linked
    listed = {c.id for c in companies}
    active: set[str] = set()
    for job in state.open_jobs():
        if job.company_id not in listed:
            continue
        fresh = is_fresh(job, 24, now)
        when = shown_time(job) or job.posted_at
        if when and now - when < timedelta(days=ACTIVE_DAYS):
            active.add(job.id.rsplit(":", 1)[0])
        s.open_jobs[job.source] += 1
        s.fresh_24h[job.source] += fresh
        if in_india(job):
            s.india += 1
            s.india_fresh += fresh
        elif open_to_india(job):
            s.remote_india += 1
            s.remote_india_fresh += fresh
        if job.type in ("internship", "new_grad"):
            s.early[job.type] += 1
            s.early_fresh[job.type] += fresh
    s.active_boards = len(active)
    return s


def lines(s: Stats) -> list[str]:
    systems = sorted(s.companies, key=lambda a: -s.companies[a])
    out = [
        "| System | Companies | Website-verified | Open jobs | Fresh 24h |",
        "|---|---|---|---|---|",
    ]
    for ats in systems:
        out.append(
            f"| {ats} | {s.companies[ats]:,} | {s.verified[ats]:,} | "
            f"{s.open_jobs[ats]:,} | {s.fresh_24h[ats]:,} |"
        )
    out.append(
        f"| **all** | **{sum(s.companies.values()):,}** | **{sum(s.verified.values()):,}** | "
        f"**{sum(s.open_jobs.values()):,}** | **{sum(s.fresh_24h.values()):,}** |"
    )
    out.append("")
    out.append(f"- India jobs: {s.india:,} open, {s.india_fresh:,} fresh in 24h")
    out.append(
        f"- Remote and open to India (worldwide or Asia-Pacific): {s.remote_india:,} open, "
        f"{s.remote_india_fresh:,} fresh in 24h"
    )
    out.append(
        f"- Internships: {s.early['internship']:,} open, {s.early_fresh['internship']:,} fresh;"
        f" new grad: {s.early['new_grad']:,} open, {s.early_fresh['new_grad']:,} fresh"
    )
    total = sum(s.companies.values())
    per_run = s.active_boards + (total - s.active_boards) // SLOTS
    out.append(
        f"- Boards with a job new in 7 days: {s.active_boards:,}; a scheduled run checks about "
        f"{per_run:,} of {total:,} (those, plus a twelfth of the quiet ones)"
    )
    return out


# Titles that name the founder's office or the person beside the chief executive.
FOUNDERS_OFFICE = re.compile(r"founder.{0,3}\s*office|chief of staff|\bceo.{0,2}\s*office", re.I)
CODE_ROLES = {
    "product_engineer", "data_engineering", "data_science", "ai", "fullstack", "backend",
    "frontend", "mobile", "devops", "software", "solutions", "security", "data_analyst",
}  # fmt: skip
PAST_ENTRY = {"senior", "staff", "director"}


def useful_line(rows: list[dict]) -> str:
    """The numbers that matter most to the site's readers, from jobs.json rows: entry-level
    software, AI and data jobs (intern, new grad, "junior", or at most 1 year asked), and the
    Founder's Office."""
    rules = load_rules()
    code = [
        r
        for r in rows
        if r.get("level") not in PAST_ENTRY and CODE_ROLES & set(title_keys(r["title"], rules))
    ]
    entry = [
        r
        for r in code
        if r["type"] in ("internship", "new_grad")
        or r.get("level") == "entry"
        or r.get("exp_min", 99) <= 1
    ]
    remote = sum(not any(INDIA.search(p) for p in r["locations"]) for r in entry)
    office = sum(bool(FOUNDERS_OFFICE.search(r["title"])) for r in rows)
    return (
        f"- Software, AI and data: {len(code):,} not senior, {len(entry):,} of them entry level "
        f"({remote:,} remote from abroad); Founder's Office: {office:,}"
    )


def found_after(state: State, now: datetime, days: int = 2) -> list[float]:
    """Hours between a company posting a job for India and us first seeing it, for jobs found
    in the last `days`. Only boards we already followed, and only posting times with a time
    of day (a bare date is stored as 12:00:00)."""
    out = []
    for j in state.jobs.values():
        if (
            j.baseline
            or j.is_repost
            or not j.posted_at
            or now - j.first_seen_at > timedelta(days=days)
        ):
            continue
        t = j.posted_at
        if (t.hour, t.minute, t.second) in ((12, 0, 0), (0, 0, 0)) or not open_to_india(j):
            continue
        wait = (j.first_seen_at - t).total_seconds() / 3600
        if 0 <= wait <= 7 * 24:  # older: an evergreen post, or a date kept from a draft
            out.append(wait)
    return sorted(out)


def speed_line(state: State, now: datetime) -> str:
    waits = found_after(state, now)
    if not waits:
        return "- Speed: no newly posted India job in the last 2 days to measure"
    within = sum(w <= 1 for w in waits)
    return (
        f"- Speed: {len(waits):,} India jobs found in the last 2 days, half of them within "
        f"{waits[len(waits) // 2]:.1f} h of being posted, {within:,} within the hour"
    )


def feed_lines(feed: dict) -> list[str]:
    """How much we know about the jobs on the site (`feed`: data/jobs.json)."""
    rows, companies = feed.get("jobs", []), feed.get("companies", {}).values()
    if not rows:
        return []
    systems = Counter(r["source"] for r in rows if r.get("source"))
    undated = Counter(r["source"] for r in rows if r.get("source") and not r.get("posted_at"))
    kinds = Counter(c.get("type", "unknown") for c in companies)
    return [
        f"- On the site: {len(rows):,} jobs from {len(companies):,} companies; "
        f"{sum(bool(r.get('skills')) for r in rows):,} name skills, "
        f"{sum('exp_min' in r for r in rows):,} give years of experience",
        useful_line([r for r in rows if r.get("title")]),
        f"- Company type: {kinds['product']:,} product, {kinds['service']:,} service, "
        f"{kinds['unknown']:,} unknown",
        "- By system: " + ", ".join(f"{a} {n:,}" for a, n in systems.most_common()),
        f"- No posting date (age unknown): {undated.total():,}: "
        + ", ".join(f"{a} {n:,}" for a, n in undated.most_common()),
    ]
