"""Facts read off a job post for matching in the browser (PRD 6.6): the skills and
domains it mentions and the minimum years of experience it asks for.

Rule-based only. `read_facts` reads the full posting once, when a job is first seen, and
keeps the result on the job. A job without them is read from its saved description.
"""

from __future__ import annotations

import re
from dataclasses import dataclass, field

from pipeline import company_type
from pipeline.models import Company, Job
from pipeline.rules import Rules, load_rules

# "20 years ago", "over the past 5 years", "a 3 year plan": company history, not a requirement.
NOT_ASKED_AFTER = re.compile(r"\s*(?:ago|old|in a row|in business|track record|history)\b", re.I)
NOT_ASKED_BEFORE = re.compile(r"\b(?:past|last|next|within|every|founded|for over)\s+$", re.I)
MAX_YEARS = 20  # bigger numbers are company history ("since 2004"), not a requirement


@dataclass
class JobFacts:
    skills: list[str] = field(default_factory=list)
    domains: list[str] = field(default_factory=list)
    exp_min: int | None = None  # 0 = says freshers / new grads welcome

    def as_row(self) -> dict:
        row: dict = {"skills": self.skills, "domains": self.domains}
        if self.exp_min is not None:
            row["exp_min"] = self.exp_min
        return row


def skills_in(text: str, rules: Rules | None = None) -> list[str]:
    rules = rules or load_rules()
    return [name for name, pat in rules.skills.items() if pat.search(text)]


def domains_in(text: str, rules: Rules | None = None) -> list[str]:
    rules = rules or load_rules()
    return [key for key, (_label, _t, pat) in rules.domains.items() if pat.search(text)]


def min_years(text: str, rules: Rules | None = None) -> int | None:
    """Smallest "N years" requirement in the text; 0 if it welcomes freshers; None if silent."""
    rules = rules or load_rules()
    found = [
        int(m.group(1))
        for pat in rules.experience
        for m in pat.finditer(text)
        if int(m.group(1)) <= MAX_YEARS
        and not NOT_ASKED_AFTER.match(text, m.end())
        and not NOT_ASKED_BEFORE.search(text, max(0, m.start() - 20), m.start())
    ]
    if found:
        return min(found)
    return 0 if rules.fresher.search(text) else None


def read_facts(job: Job) -> None:
    """Fill the job's skills, domains and years from its full text, then let the text go."""
    if job.full_text is None:
        return
    facts = job_facts(job)
    job.skills, job.domains, job.exp_min = facts.skills, facts.domains, facts.exp_min
    job.full_text = None


def job_facts(job: Job) -> JobFacts:
    if job.skills is not None:
        return JobFacts(skills=job.skills, domains=job.domains or [], exp_min=job.exp_min)
    rules = load_rules()
    head = f"{job.title}\n{job.department or ''}"
    text = f"{head}\n{job.full_text or job.description or ''}"
    exp = min_years(text, rules)
    if exp is None and job.type in ("new_grad", "internship"):
        exp = 0
    return JobFacts(skills=skills_in(text, rules), domains=domains_in(text, rules), exp_min=exp)


def company_row(company: Company, jobs: list[Job], open_roles: int) -> dict:
    """What the feed says about a company: basics, product/service type with its reason,
    domains read from its posts, size and stage when known, and the famous flag."""
    texts = [f"{j.title}\n{j.description or ''}" for j in jobs]
    kind = company_type.classify(company, texts)
    domains: dict[str, int] = {}
    for text in texts:
        for d in domains_in(text):
            domains[d] = domains.get(d, 0) + 1
    row = company.model_dump(mode="json", include={"name", "website", "ats", "ats_linked"})
    row |= {
        "type": kind.type,
        "type_reason": kind.reason,
        "domains": sorted(domains, key=lambda d: -domains[d])[:4],
        "open_roles": open_roles,
    }
    if company.stage:
        row["stage"] = company.stage
    if company.team_size:
        row["team_size"] = company.team_size
    if company.location:
        row["location"] = company.location
    batch = next((s.split(":", 1)[1] for s in company.sources if s.startswith("yc:")), None)
    if batch:
        row["yc"] = batch
    if company_type.is_famous(company):
        row["famous"] = True
    return row
