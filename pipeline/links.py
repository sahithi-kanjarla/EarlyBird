"""Find a company's ATS board from its own website (the reliable way to link the two).

Guessing a slug from the company name finds wrong companies (a board named "clear" is
CLEAR in the US, not ClearTax), so a board counts as linked only when the company's own
pages point to it.
"""

from __future__ import annotations

import re
from collections import Counter
from urllib.parse import unquote, urljoin, urlparse

from pipeline.http import PoliteClient, RobotsBlocked
from pipeline.models import Company

# The page a person opens to see a company's jobs.
BOARD_URLS = {
    "amazon": "https://www.amazon.jobs/en/search?loc_query=India",
    "eightfold": "https://{slug}/careers?location=India",
    "phenom": "https://{slug}/global/en/search-results?qcountry=India",
    "greenhouse": "https://job-boards.greenhouse.io/{slug}",
    "lever": "https://jobs.lever.co/{slug}",
    "ashby": "https://jobs.ashbyhq.com/{slug}",
    "gem": "https://jobs.gem.com/{slug}",
    "kula": "https://careers.kula.ai/{slug}",
    "keka": "https://{slug}.keka.com/careers",
    "workable": "https://apply.workable.com/{slug}",
    "teamtailor": "https://{slug}.teamtailor.com/jobs",
    "recruitee": "https://{slug}.recruitee.com",
    "freshteam": "https://{slug}.freshteam.com/jobs",
    "zoho_recruit": "https://{slug}/jobs/Careers",
    "careers_page": "https://{slug}",
    "careers_list": "https://{slug}",
}


def board_url(c: Company) -> str | None:
    """Where a person can see this company's open jobs."""
    if c.ats == "oracle" and c.ats_slug:
        host, _, site = c.ats_slug.partition("/")
        return f"https://{host}/hcmUI/CandidateExperience/en/sites/{site}/jobs?location=India"
    if c.ats in BOARD_URLS and c.ats_slug:
        return BOARD_URLS[c.ats].format(slug=c.ats_slug)
    return str(c.careers_url) if c.careers_url else None


PATTERNS: list[tuple[str, re.Pattern[str]]] = [
    ("greenhouse", re.compile(r"boards-api\.greenhouse\.io/v1/boards/([\w-]+)", re.I)),
    ("greenhouse", re.compile(r"greenhouse\.io/[\w/]*\?(?:[^\"'\s<>]*&)?for=([\w-]+)", re.I)),
    ("greenhouse", re.compile(r"(?:job-)?boards(?:\.eu)?\.greenhouse\.io/([\w-]+)", re.I)),
    ("lever", re.compile(r"api\.(?:eu\.)?lever\.co/v0/postings/([\w.-]+)", re.I)),
    ("lever", re.compile(r"jobs\.(?:eu\.)?lever\.co/([\w.-]+)", re.I)),
    ("ashby", re.compile(r"api\.ashbyhq\.com/posting-api/job-board/([\w.%-]+)", re.I)),
    ("ashby", re.compile(r"jobs\.ashbyhq\.com/([\w.%-]+)", re.I)),
    ("gem", re.compile(r"api\.gem\.com/job_board/v0/([\w-]+)", re.I)),
    ("gem", re.compile(r"jobs\.gem\.com/([\w-]+)", re.I)),
    ("keka", re.compile(r"//([a-z0-9-]+)\.keka\.com/careers", re.I)),
    # Eightfold on its own host; on a company's own ("careers.acme.com") see careers.visit
    ("eightfold", re.compile(r"//((?!(?:app|www|static)\.)[a-z0-9-]+\.eightfold\.ai)", re.I)),
    ("kula", re.compile(r"careers\.kula\.ai/([\w-]+)", re.I)),
    (
        "oracle",  # slug: host and site number
        re.compile(
            r"([\w.-]+\.oraclecloud\.com)/hcmUI/CandidateExperience/[\w-]+/sites?/([\w-]+)", re.I
        ),
    ),
    ("workable", re.compile(r"apply\.workable\.com/api/v\d/(?:widget/)?accounts/([\w-]+)", re.I)),
    ("workable", re.compile(r"apply\.workable\.com/([\w-]+)", re.I)),
    ("teamtailor", re.compile(r"//((?!www\.|career\.)[a-z0-9-]+)\.teamtailor\.com", re.I)),
    ("recruitee", re.compile(r"//([a-z0-9-]+)\.recruitee\.com", re.I)),
    ("freshteam", re.compile(r"//([a-z0-9-]+)\.freshteam\.com", re.I)),
    ("zoho_recruit", re.compile(r"//((?!www\.)[a-z0-9-]+\.zohorecruit\.(?:com|in|eu))", re.I)),
]
NOT_SLUGS = {
    "www",
    "cdn",
    "app",
    "embed",
    "api",
    "v1",
    "jobs",
    "job_board",
    "js",
    "static",
    "assets",
}
NOT_SLUGS |= {"favicon.ico", "j", "careers", "login", "support", "assets", "help"}
CAREER_LINK = re.compile(
    r"""href=["']([^"'#]*(?:career|jobs|join|hiring|work-with-us|openings)[^"']*)["']""", re.I
)
MAX_PAGES = 4


def boards_in(text: str) -> Counter[tuple[str, str]]:
    """All (ats, slug) board references in a page, counted."""
    found: Counter[tuple[str, str]] = Counter()
    for ats, pattern in PATTERNS:
        for match in pattern.finditer(text):
            parts = [unquote(g).strip().rstrip(".") for g in match.groups()]
            if any(not p or p.lower() in NOT_SLUGS for p in parts):
                continue
            found[(ats, "/".join(parts))] += 1
    return found


def board_from_url(url: str) -> tuple[str, str] | None:
    """If the URL itself is an ATS board link, return (ats, slug)."""
    found = boards_in(url)
    return found.most_common(1)[0][0] if found else None


def find_board(client: PoliteClient, start_url: str) -> tuple[str, str] | None:
    """Look at the start page, its careers links and /careers, /jobs for an ATS board.
    Returns the most-referenced board, or None."""
    direct = board_from_url(start_url)
    if direct:
        return direct
    found = boards_on_site(client, start_url)
    return found.most_common(1)[0][0] if found else None


def boards_on_site(
    client: PoliteClient, start_url: str, max_pages: int = MAX_PAGES
) -> Counter[tuple[str, str]]:
    """Every board referenced on the first site pages that mention any (max 4 pages)."""
    found: Counter[tuple[str, str]] = Counter()
    queue = [start_url]
    seen: set[str] = set()
    root = f"{urlparse(start_url).scheme}://{urlparse(start_url).netloc}"
    while queue and len(seen) < max_pages:
        url = queue.pop(0)
        if url in seen:
            continue
        seen.add(url)
        try:
            page = client.get(url, cache=False, quick=True)
        except (RobotsBlocked, Exception):
            continue
        if page.status != 200:
            continue
        found.update(boards_in(page.text))
        if found:
            break
        links = [urljoin(url, h) for h in CAREER_LINK.findall(page.text)]
        for link in [*links[:3], f"{root}/careers", f"{root}/jobs"]:
            hit = board_from_url(link)
            if hit:
                found[hit] += 1
            elif link.startswith("http") and link not in seen:
                queue.append(link)
        if found:
            break
    return found


def domain_of(url: str) -> str:
    return urlparse(url if "://" in url else f"https://{url}").netloc.lower().removeprefix("www.")
