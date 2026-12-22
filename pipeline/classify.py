"""Rule-based classification (PRD 6.5): job type, level, remote and remote scope.

Title keywords win over ATS fields, because ATS fields are sometimes wrong
(Ramp lists "Risk Strategy Intern" as FullTime). No AI here.
"""

from __future__ import annotations

import re

from pipeline.models import JobType, Remote, RemoteScope

INTERN = re.compile(r"\bintern(s|ship|ships)?\b|\bco-?op\b|\bsummer\s+20\d\d\b|\bapprentice", re.I)
NEW_GRAD_TITLE = re.compile(
    r"\bnew\s*grad(uate)?s?\b|\bgraduate\b|\bentry[\s-]level\b|\bfresher|\buniversity\b"
    r"|\bcampus\b|\bearly[\s-]career\b",
    re.I,
)
NEW_GRAD_TEXT = re.compile(
    r"\bnew\s*grad(uate)?s?\b|\brecent\s+graduates?\b|\bfreshers?\b|\b0\s*(-|to|–)\s*[12]\s*years?\b"
    r"|\bentry[\s-]level\b",
    re.I,
)
CONTRACT = re.compile(r"\bcontract(or)?\b|\bfreelance|\bfixed[\s-]term\b|\btemporary\b", re.I)
SENIOR = re.compile(
    r"\b(senior|snr\.?|sr\.?|staff|principal|lead|manager|director|head|vp|chief|architect)\b", re.I
)

# ATS employment-type values seen live (docs/ats-notes.md), lowercased.
HINTS: dict[str, JobType] = {
    "fulltime": "full_time",
    "full-time": "full_time",
    "full time": "full_time",
    "full time employee": "full_time",
    "permanent": "full_time",
    "intern": "internship",
    "internship": "internship",
    "contract": "contract",
    "contractor": "contract",
    "consultant": "contract",
    "temporary": "contract",
    "fixed-term": "contract",
    # Recruitee `employment_type_code`
    "fulltime_permanent": "full_time",
    "fulltime_fixed_term": "contract",
    "freelance": "contract",
    "traineeship": "internship",
}


def job_type(title: str, hint: str | None = None, description: str = "") -> JobType:
    """Internship / new grad / contract from the title first, then the ATS hint,
    then a look at the start of the description. Defaults to full_time."""
    if INTERN.search(title):
        return "internship"
    if NEW_GRAD_TITLE.search(title) and not SENIOR.search(title):
        return "new_grad"
    if CONTRACT.search(title):
        return "contract"
    mapped = HINTS.get((hint or "").strip().lower())
    if mapped and mapped != "full_time":
        return mapped
    if not SENIOR.search(title) and NEW_GRAD_TEXT.search(description[:3000]):
        return "new_grad"
    return "full_time"


def level(title: str, kind: JobType) -> str | None:
    if kind == "internship":
        return "intern"
    if kind == "new_grad":
        return "entry"
    t = title.lower()
    if re.search(r"\b(director|head|vp|chief)\b", t):
        return "director"
    if re.search(r"\b(staff|principal|architect)\b", t):
        return "staff"
    if re.search(r"\b(senior|snr\.?|sr\.?|lead)\b", t):
        return "senior"
    if re.search(r"\b(junior|jr\.?|associate)\b|\b(i|1)$", t):
        return "entry"
    return None


def remote(workplace_type: str | None, *texts: str) -> Remote:
    value = (workplace_type or "").strip().lower().replace("-", "").replace(" ", "")
    if value in {"remote"}:
        return "remote"
    if value in {"hybrid"}:
        return "hybrid"
    if value in {"onsite", "inoffice"}:
        return "onsite"
    joined = " ".join(texts).lower()
    if "remote" in joined:
        return "remote"
    if "hybrid" in joined:
        return "hybrid"
    return "unknown"


US_HINT = re.compile(
    r"\b(us|u\.s\.|usa|united states|americas?|north america)\b|,\s*[A-Z]{2}\b(?!\w)", re.I
)


def remote_scope(kind: Remote, locations: list[str]) -> RemoteScope:
    """Where a remote job can be done from. Unknown unless the location says so."""
    if kind != "remote":
        return "unknown"
    text = " | ".join(locations)
    low = text.lower()
    if re.search(r"\b(worldwide|anywhere|global|international)\b", low):
        return "global"
    if re.search(r"\bindia\b", low):  # not "Indiana" or "Indianapolis"
        return "india"
    if US_HINT.search(text):
        return "us_only"
    return "unknown"
