"""Look over a company's website for the place its jobs are listed.

`visit` reads the homepage and up to a handful of careers pages once. `find` then picks, in
order: a hiring system we can read, job data (JSON-LD) in the careers page, a plain job list
on it. When there is none it says why, naming the hiring system if it is one we cannot
read, so `check` can report which systems are worth adding.
"""

from __future__ import annotations

import re
from collections import Counter
from dataclasses import dataclass, field
from datetime import datetime
from urllib.parse import urljoin, urlparse

from pipeline.fetchers import joblist, jsonld
from pipeline.http import PoliteClient, RobotsBlocked
from pipeline.links import CAREER_LINK, board_from_url, boards_in, domain_of
from pipeline.models import Company

MAX_PAGES = 6
JOB_PAGES = 10  # job pages read per careers page while checking a company

# Hiring systems and hosted job pages we do not read (yet): name -> what a link looks like.
OTHER_SYSTEMS = {
    "rippling": r"ats\.rippling\.com/(?:[a-z]{2}-[A-Z]{2}/)?([\w-]+)",
    "teamtailor": r"([\w-]+)\.teamtailor\.com",
    "personio": r"([\w-]+)\.jobs\.personio\.(?:com|de)",
    "bamboohr": r"([\w-]+)\.bamboohr\.com",
    "breezy": r"([\w-]+)\.breezy\.hr",
    "pinpoint": r"([\w-]+)\.pinpointhq\.com",
    "dover": r"app\.dover\.(?:com|io)/(?:apply/|jobs/)?([\w-]+)",
    "smartrecruiters": r"(?:careers|jobs)\.smartrecruiters\.com/([\w-]+)",
    "workday": r"([\w-]+)\.wd\d+\.myworkdayjobs\.com",
    "darwinbox": r"([\w-]+)\.darwinbox\.(?:in|com)",
    "turbohire": r"([\w-]+)\.turbohire\.co",
    "zwayam": r"([\w-]+)\.zwayam\.com",
    "ripplehire": r"([\w-]+)\.ripplehire\.com",
    "peoplestrong": r"([\w-]+)\.peoplestrong\.com",
    "springrecruit": r"([\w-]+)\.springrecruit\.com",
    "pyjamahr": r"([\w-]+)\.pyjamahr\.com|pyjamahr\.com/([\w-]+)",
    "hrone": r"([\w-]+)\.hrone\.cloud",
    "greythr": r"([\w-]+)\.greythr\.com",
    "skillate": r"([\w-]+)\.skillate\.com",
    "jazzhr": r"([\w-]+)\.applytojob\.com",
    "jobvite": r"jobs\.jobvite\.com/([\w-]+)",
    "icims": r"([\w-]+)\.icims\.com",
    "join.com": r"join\.com/companies/([\w-]+)",
    "homerun": r"([\w-]+)\.homerun\.co",
    "polymer": r"jobs\.polymer\.co/([\w-]+)",
    "trakstar": r"([\w-]+)\.hire\.trakstar\.com",
    "careers-page.com": r"careers-page\.com/([\w-]+)",
    "workatastartup": r"workatastartup\.com/(?:companies|jobs)/([\w-]+)",
    "yc jobs": r"ycombinator\.com/companies/([\w-]+)/jobs",
    "wellfound": r"(?:wellfound\.com|angel\.co)/company/([\w-]+)",
    "linkedin jobs": r"linkedin\.com/company/([\w-]+)/jobs",
    "instahyre": r"instahyre\.com/(?:employer|jobs)[\w/-]*?/([\w-]+)",
    "cutshort": r"cutshort\.io/(?:company|job)/([\w-]+)",
    "notion": r"([\w-]+)\.notion\.site",
    "google form": r"(?:docs\.google\.com/forms|forms\.gle)/([\w-]+)",
    "typeform": r"([\w-]+)\.typeform\.com",
    "tally": r"tally\.so/r/([\w-]+)",
}
OTHER = {name: re.compile(p, re.I) for name, p in OTHER_SYSTEMS.items()}
NOT_NAMES = {"www", "app", "support", "help", "api", "static", "assets", "cdn", "docs", "blog"}
PLAIN_CAREERS = re.compile(r"^/(?:[a-z]{2}(?:-[a-z]{2})?/)?(careers?|jobs|join-us|hiring)/?$", re.I)
CAREERS_BASE = re.compile(r"^.*?/(?:careers?|jobs|join-us)(?=/)", re.I)
EIGHTFOLD = re.compile(r"static\.vscdn\.net", re.I)  # where Eightfold keeps its scripts
NOT_CAREERS = re.compile(r"/(blog|news|docs|guides?|resources|customers|login|signin|legal)/", re.I)


@dataclass
class Visit:
    home: str
    pages: dict[str, str] = field(default_factory=dict)  # address -> html, in reading order
    boards: Counter[tuple[str, str]] = field(default_factory=Counter)
    problem: str = ""  # why the homepage could not be read
    shell: bool = False  # /careers answers, but with the same empty page as the homepage

    @property
    def careers(self) -> dict[str, str]:
        """The pages that are careers pages, by their address."""
        return {u: p for u, p in self.pages.items() if joblist.CAREERS_URL.search(_tail(u))}


@dataclass
class Found:
    ats: str | None = None
    slug: str = ""
    note: str = ""  # when nothing was found: why


def _tail(url: str) -> str:
    parts = urlparse(url)
    return parts.netloc.split(".")[0] + parts.path


def main_domain(host: str) -> str:
    parts = host.lower().split(".")
    two = len(parts) > 2 and parts[-2] in ("co", "com", "org", "net") and len(parts[-1]) == 2
    return ".".join(parts[-3:] if two else parts[-2:])


def _careers_links(page: str, url: str) -> list[str]:
    """Links that look like careers pages on the same site, plain /careers first."""
    home = main_domain(domain_of(url))
    out = {}
    for href in CAREER_LINK.findall(page):
        link = urljoin(url, href.strip()).split("#")[0]
        parts = urlparse(link)
        if parts.scheme != "https" or main_domain(parts.netloc) != home:
            continue
        if NOT_CAREERS.search(parts.path + "/"):
            continue
        base = CAREERS_BASE.match(parts.path)
        for path in {parts.path, base.group(0) if base else parts.path}:
            # a homepage may link one job directly; the list is the page above it
            out[f"{parts.scheme}://{parts.netloc}{path}"] = (
                not PLAIN_CAREERS.match(path),
                len(path),
            )
    return sorted(out, key=lambda x: out[x])


def visit(client: PoliteClient, website: str, max_pages: int = MAX_PAGES) -> Visit:
    root = f"https://{domain_of(website)}"
    v = Visit(root)
    queue, seen = [website, root, f"{root}/careers", f"{root}/jobs"], set()
    while queue and len(seen) < max_pages:
        url = queue.pop(0)
        if url.rstrip("/") in seen:
            continue
        seen.add(url.rstrip("/"))
        try:
            page = client.get(url, cache=False, quick=True)
        except RobotsBlocked:
            v.problem = v.problem or "robots.txt"
            continue
        except Exception as exc:
            if len(seen) == 1:  # the homepage itself: the rest would fail the same way
                v.problem = f"unreachable ({type(exc).__name__})"
                return v
            continue
        if page.status != 200:
            if len(seen) == 1:
                v.problem = f"the page answered HTTP {page.status}"
            continue
        if page.text in v.pages.values():
            # an app that answers every address with the same shell, drawn by JavaScript
            v.shell = v.shell or bool(joblist.CAREERS_URL.search(_tail(url)))
            continue
        v.pages[url] = page.text
        v.boards.update(boards_in(page.text))
        if EIGHTFOLD.search(page.text) and url.split("://", 1)[1] != domain_of(website):
            v.boards[("eightfold", urlparse(url).netloc)] += 1
        if v.boards:
            return v
        links = _careers_links(page.text, url)[:3]
        for link in CAREER_LINK.findall(page.text):
            if hit := board_from_url(urljoin(url, link)):
                v.boards[hit] += 1
        if v.boards:
            return v
        queue = [x for x in links if x.rstrip("/") not in seen] + queue
    return v


def other_systems(v: Visit) -> list[str]:
    """Hiring systems we do not read that the careers pages (or else the homepage) link to."""
    out: Counter[str] = Counter()
    for page in (v.careers or v.pages).values():
        for name, pattern in OTHER.items():
            for m in pattern.finditer(page):
                slug = next((g for g in m.groups() if g), "")
                if slug.lower() not in NOT_NAMES:
                    out[f"{name}:{slug}"] += 1
    return [name for name, _ in out.most_common(3)]


def find(
    client: PoliteClient, website: str, supported: set[str], now: datetime, name: str | None = None
) -> Found:
    direct = board_from_url(website)
    if direct:
        return Found(*direct) if direct[0] in supported else Found(note=f"uses {direct[0]}")
    v = visit(client, website)
    for (ats, slug), _ in v.boards.most_common():
        if ats in supported:
            return Found(ats, slug)
    careers = v.careers
    if not careers:
        return Found(note=v.problem or ("needs JavaScript" if v.shell else "no careers page"))
    home = main_domain(domain_of(website))
    why = ""
    for url, page in careers.items():
        slug = url.split("://", 1)[1].split("?")[0].rstrip("/")
        probe = Company(id=home, name=home, ats="careers_page", ats_slug=slug)
        if jsonld.read(client, probe, now, JOB_PAGES, page=page).status == "ok":
            return Found("careers_page", slug)
    for url, page in careers.items():
        if "?" in url:
            continue  # the address we keep has no query
        if joblist.is_one_job(page):
            continue  # one job with links to others, not the list
        jobs, problem = joblist.probe(client, page, url, [home.split(".")[0], name or ""])
        if problem == joblist.PLATFORM:
            return Found(note=problem)
        if jobs:
            return Found(joblist.ATS, url.split("://", 1)[1].rstrip("/"))
        why = why if why and problem == "no job list" else problem
    systems = other_systems(v)
    if systems:
        return Found(note=f"uses {', '.join(systems)}")
    return Found(note=f"careers page, {why or 'no job list'}")
