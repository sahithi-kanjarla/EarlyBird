"""Basic job verification and scam flags (PRD 6.4)."""

from __future__ import annotations

import re

from pipeline.models import Company, Job

ATS_HOSTS = {
    "amazon": ("www.amazon.jobs",),
    "greenhouse": (
        "boards.greenhouse.io",
        "job-boards.greenhouse.io",
        "job-boards.eu.greenhouse.io",
    ),
    "lever": ("jobs.lever.co", "jobs.eu.lever.co"),
    "ashby": ("jobs.ashbyhq.com",),
    "gem": ("jobs.gem.com",),
    "kula": ("careers.kula.ai",),
    "workable": ("apply.workable.com",),
}
# One host per company: <slug>.keka.com, <slug>.recruitee.com, ...
ATS_SUFFIXES: dict[str, str | tuple[str, ...]] = {
    "eightfold": ".eightfold.ai",
    "keka": ".keka.com",
    "oracle": ".oraclecloud.com",
    "teamtailor": ".teamtailor.com",
    "recruitee": ".recruitee.com",
    "freshteam": ".freshteam.com",
    "zoho_recruit": (".zohorecruit.com", ".zohorecruit.in", ".zohorecruit.eu"),
}
ATS_NAMES = {
    "amazon": "Amazon Jobs",
    "eightfold": "Eightfold",
    "phenom": "Phenom",
    "greenhouse": "Greenhouse",
    "lever": "Lever",
    "ashby": "Ashby",
    "gem": "Gem",
    "keka": "Keka",
    "kula": "Kula",
    "oracle": "Oracle Recruiting",
    "workable": "Workable",
    "recruitee": "Recruitee",
    "teamtailor": "Teamtailor",
    "freshteam": "Freshteam",
    "zoho_recruit": "Zoho Recruit",
    "careers_page": "careers page",
    "careers_list": "careers page",
}

OWN_PAGE = ("careers_page", "careers_list")  # read from the company's own website

SCAM_PATTERNS = [
    (
        re.compile(
            r"\b(registration|application|processing|training|security|joining)\s+(fee|deposit)s?\b"
            r"|\bpay\s+(a\s+)?(fee|deposit)\b",
            re.I,
        ),
        "asks for a fee or deposit",
    ),
    (re.compile(r"\b[\w.+-]+@gmail\.com\b", re.I), "Gmail contact address"),
    (re.compile(r"\b(whatsapp|telegram)\b", re.I), "WhatsApp/Telegram contact"),
]


def apply_host_ok(job: Job, company: Company) -> bool:
    host = (job.apply_url.host or "").lower()
    if host in ATS_HOSTS.get(job.source, ()):
        return True
    if job.source == "phenom" and host == company.ats_slug:
        return True  # the careers host itself, e.g. careers.abb
    suffix = ATS_SUFFIXES.get(job.source)
    if suffix and host.endswith(suffix):
        return True
    return host == company.id or host.endswith("." + company.id)


def scam_flags(job: Job) -> list[str]:
    text = f"{job.title}\n{job.description or ''}"
    return [label for pattern, label in SCAM_PATTERNS if pattern.search(text)]


def verify(job: Job, company: Company) -> Job:
    """Set `verified` and `verify_reasons`. Verified = from the company's own ATS board,
    that board is linked from the company's website, the apply link is on the company's
    domain or ATS, it was live at the last check, and no scam flags."""
    if job.source in OWN_PAGE:
        reasons = [f"From {company.name}'s own careers page"]
    else:
        reasons = [f"From {company.name}'s own {ATS_NAMES.get(job.source, job.source)} board"]
    if company.ats_linked and job.source in OWN_PAGE:
        reasons.append(f"Careers page is on {company.id}")
        if job.source == "careers_list":
            reasons.append("Read from the page itself: it gives no posting date, so check it")
    elif company.ats_linked:
        reasons.append(f"Board linked from {company.id}")
    elif company.id.endswith(f".{company.ats}"):  # a board with no website (discovery)
        reasons.append("No company website found yet, so the board is not confirmed")
    else:
        reasons.append(f"Board not yet confirmed from {company.id}")
    host_ok = apply_host_ok(job, company)
    if host_ok:
        reasons.append(f"Apply link on {job.apply_url.host}")
    else:
        reasons.append(f"Apply link on unexpected site {job.apply_url.host}")
    live = job.closed_at is None
    if live:
        reasons.append("Live at last check")
    flags = scam_flags(job)
    reasons += [f"Warning: {flag}" for flag in flags]
    ok = company.ats_linked and host_ok and live and not flags
    return job.model_copy(update={"verified": ok, "verify_reasons": reasons})
