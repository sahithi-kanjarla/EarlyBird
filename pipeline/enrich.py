"""Facts read off a job post for matching in the browser (PRD 6.6): the skills and
domains it mentions and the minimum years of experience it asks for.

Rule-based only. `read_facts` reads the full posting once, when a job is first seen, and
keeps the result on the job. A job without them is read from its saved description.
"""

from __future__ import annotations

import re
from dataclasses import dataclass, field

from pipeline import company_facts, company_type
from pipeline.models import Company, Job
from pipeline.rules import Rules, load_rules

# "20 years ago", "over the past 5 years", "a 3 year plan": company history, not a requirement.
NOT_ASKED_AFTER = re.compile(r"\s*(?:ago|old|in a row|in business|track record|history)\b", re.I)
NOT_ASKED_BEFORE = re.compile(r"\b(?:past|last|next|within|every|founded|for over)\s+$", re.I)
YEARS = re.compile(r"(?:years?|yrs?)", re.I)
OR_ELSE = re.compile(r"\bor (?:at least )?$")
PLAUSIBLE = 12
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
    """The years of experience the post asks for; 0 if it welcomes freshers; None if silent.

    The overall requirement comes first and parts of it after ("4+ years building software,
    3+ of them in Java, 1+ with React"), so the first number counts, not the smallest. A first
    number over PLAUSIBLE is more likely the company's own history when others follow."""
    rules = rules or load_rules()
    if rules.freshers_ok.search(text):
        return 0
    label = rules.experience_label.search(text)
    if label and int(label.group(1)) <= MAX_YEARS:  # what the post itself calls the experience
        return int(label.group(1))
    found: dict[int, tuple[int, int]] = {}  # where it ends -> (start, years)
    for pat in rules.experience:
        for m in pat.finditer(text):
            years, at = int(m.group(1)), m.start(1)
            if years > MAX_YEARS or NOT_ASKED_AFTER.match(text, m.end()):
                continue
            if NOT_ASKED_BEFORE.search(text, max(0, m.start() - 20), m.start()):
                continue
            # "3-6 years" is also read as "6 years": of two that end together, the first counts
            unit = YEARS.search(text, at)
            end = unit.end() if unit else m.end()
            if end not in found or at < found[end][0]:
                found[end] = (at, years)
    asked = sorted(found.values())
    if not asked:
        return 0 if rules.fresher.search(text) else None
    asked = [x for x in asked if x[1] <= PLAUSIBLE] or asked
    years = asked[0][1]
    for start, other in asked[1:]:
        if not OR_ELSE.search(text, max(0, start - 14), start):
            break
        years = min(years, other)  # "5 years, or 2+ years in a startup": either will do
    return years


def read_facts(job: Job) -> None:
    """Fill the job's skills, domains and years from its full text, then let the text go."""
    if job.full_text is None:
        return
    facts = job_facts(job)
    job.skills, job.domains, job.exp_min = facts.skills, facts.domains, facts.exp_min
    job.full_text = None


PART = 2000  # a cut posting this long still holds its requirements, more often than not


def is_whole(description: str | None) -> bool:
    """Not cut short by `text.snippet`."""
    return bool(description) and not description.endswith(" ...")


def job_facts(job: Job) -> JobFacts:
    """Read once and kept; the years are read again while the whole posting is at hand, so a
    better rule helps jobs we already have."""
    if job.skills is not None:
        exp = job.exp_min
        text = job.description or ""
        again = min_years(f"{job.title}\n{job.department or ''}\n{text}") if text else None
        if is_whole(text) or (len(text) > PART and again is not None):
            exp = again
            if exp is None and job.type in ("new_grad", "internship"):
                exp = 0
        return JobFacts(skills=job.skills, domains=job.domains or [], exp_min=exp)
    rules = load_rules()
    head = f"{job.title}\n{job.department or ''}"
    text = f"{head}\n{job.full_text or job.description or ''}"
    exp = min_years(text, rules)
    if exp is None and job.type in ("new_grad", "internship"):
        exp = 0
    return JobFacts(skills=skills_in(text, rules), domains=domains_in(text, rules), exp_min=exp)


def hints(job: Job) -> dict:
    """What the posting asks for in words: an experienced person (with no number of years),
    or an MBA."""
    rules, text = load_rules(), job.description or ""
    out = {}
    if rules.seasoned.search(text[:1500]) and job.type not in ("new_grad", "internship"):
        out["seasoned"] = True
    if rules.mba.search(text) and not re.search(r"\bB\.?\s?Tech|\bB\.?E\b|engineering", text, re.I):
        out["mba"] = True
    return out


def company_row(
    company: Company,
    jobs: list[Job],
    open_roles: int,
    startup: dict | None = None,
    open_jobs: list[Job] | None = None,
) -> dict:
    """What the feed says about a company: basics, product/service type with its reason,
    domains read from its posts, size and stage when known, the famous flag, and the sourced
    facts of pipeline/company_facts.py. `startup`: its entry in data/startups.json."""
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
    known = startup or {}
    for key in ("stage", "team_size", "location"):
        if value := getattr(company, key) or known.get(key):
            row[key] = value
    batch = next((s.split(":", 1)[1] for s in company.sources if s.startswith("yc:")), None)
    if batch:
        row["yc"] = batch
    row["facts"] = company_facts.facts(
        company, startup, [j.description for j in jobs if j.description], open_jobs or []
    )
    if company_type.is_famous(company):
        row["famous"] = True
    return row
