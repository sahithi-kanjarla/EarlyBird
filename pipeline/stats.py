"""Coverage numbers for `python -m pipeline stats`: companies by hiring system and the jobs
we hold (open, fresh in 24 hours, in India, internships and new-grad roles)."""

from __future__ import annotations

import re
from collections import Counter
from dataclasses import dataclass, field
from datetime import datetime

from pipeline.freshness import is_fresh
from pipeline.models import Company, Job
from pipeline.state import State

INDIA = re.compile(
    r"\bindia\b|\bbengaluru\b|\bbangalore\b|\bhyderabad\b|\bmumbai\b|\bpune\b|\bchennai\b"
    r"|\bgurugram\b|\bgurgaon\b|\bnoida\b|\bnew delhi\b|\bdelhi\b|\bkolkata\b|\bahmedabad\b",
    re.I,
)


def in_india(job: Job) -> bool:
    return job.remote_scope == "india" or any(INDIA.search(loc) for loc in job.locations)


@dataclass
class Stats:
    companies: Counter[str] = field(default_factory=Counter)
    verified: Counter[str] = field(default_factory=Counter)  # board linked from the website
    open_jobs: Counter[str] = field(default_factory=Counter)  # by system
    fresh_24h: Counter[str] = field(default_factory=Counter)
    india: int = 0
    india_fresh: int = 0
    early: Counter[str] = field(default_factory=Counter)  # internship / new_grad, open
    early_fresh: Counter[str] = field(default_factory=Counter)


def compute(companies: list[Company], state: State, now: datetime) -> Stats:
    s = Stats()
    for c in companies:
        s.companies[c.ats] += 1
        s.verified[c.ats] += c.ats_linked
    listed = {c.id for c in companies}
    for job in state.open_jobs():
        if job.company_id not in listed:
            continue
        fresh = is_fresh(job, 24, now)
        s.open_jobs[job.source] += 1
        s.fresh_24h[job.source] += fresh
        if in_india(job):
            s.india += 1
            s.india_fresh += fresh
        if job.type in ("internship", "new_grad"):
            s.early[job.type] += 1
            s.early_fresh[job.type] += fresh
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
        f"- Internships: {s.early['internship']:,} open, {s.early_fresh['internship']:,} fresh;"
        f" new grad: {s.early['new_grad']:,} open, {s.early_fresh['new_grad']:,} fresh"
    )
    return out
