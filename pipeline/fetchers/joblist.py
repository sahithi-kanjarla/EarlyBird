"""Last resort for a company's own careers page with no hiring system and no job data
(JSON-LD): the plain list of jobs a person sees, as titles that link to job pages.

Precision first. A page is accepted (`probe`, when a company is checked) only when

- it is a careers page of the company's own site, readable without JavaScript;
- it links titles that name a role ("Backend Engineer", never "Engineering" or "Meet our
  engineers"), and most links of that kind lead to such titles;
- every job page tried (up to 3) loads, repeats the title and reads like a job post.

Later runs read the list again (`fetch`). A page that no longer shows a list is an error,
not "no jobs", unless it says there are none: a redesign must not close every job. There is
no posting date, so a job's age counts from when we first saw its title.
"""

from __future__ import annotations

import hashlib
import html
import re
from collections import defaultdict
from dataclasses import dataclass, field
from datetime import datetime
from html.parser import HTMLParser
from urllib.parse import urljoin, urlparse

from pipeline import region
from pipeline.fetchers.base import BoardResult, build_job
from pipeline.http import PoliteClient, RobotsBlocked
from pipeline.models import Company
from pipeline.text import html_to_text

ATS = "careers_list"
MAX_NEW = 30  # job pages read per run, for titles not seen before
SAMPLE = 3  # job pages tried before a careers page is accepted
PLATFORM = "lists other employers' jobs"
MIN_SHARE = 0.6  # of the links beside the jobs that are jobs too

SKIP_TAGS = {"script", "style", "nav", "header", "footer", "noscript", "svg", "template", "head"}
BLOCK_TAGS = {
    *("p", "div", "li", "ul", "ol", "tr", "td", "th", "table", "section", "article", "main"),
    *("br", "h1", "h2", "h3", "h4", "h5", "h6", "dt", "dd", "details", "summary", "span"),
}
HEADINGS = {"h1", "h2", "h3", "h4", "h5", "h6"}
VOID = {"br", "img", "input", "hr", "meta", "link", "source", "area", "base", "col", "wbr"}

# A person's role, in the singular: "engineer", not "engineering" or "engineers".
ROLE = re.compile(
    r"\b(engineer|developer|programmer|designer|manager|analyst|scientist|architect|intern|"
    r"internship|trainee|apprentice|associate|specialist|executive|consultant|coordinator|"
    r"administrator|director|head of|lead|recruiter|writer|editor|marketer|accountant|"
    r"researcher|technician|operator|representative|strategist|generalist|counsel|officer|"
    r"founder.s office|chief of staff|sde|sdet|sre|devops|qa|full[- ]?stack|bdr|sdr|"
    r"account executive|product owner|scrum master|evangelist|advocate|tester|buyer|planner|"
    r"controller|bookkeeper|nurse|pharmacist|therapist|teacher|tutor|mechanic|electrician|"
    r"driver|animator|illustrator|copywriter|producer|assistant|supervisor|partner manager)\b",
    re.I,
)
NOT_TITLE = re.compile(
    r"^(why|how|what|who|when|meet|our|life|join|about|read|learn|see|view|all|open|explore|"
    r"hire|hiring|become|find|get|for|from|inside|introducing|welcome|the|more|back|contact|"
    r"interview|case|customer|testimonial|download|watch|sign|log|book|request|start|we|your|"
    r"you|are|is|do|can|day in)\b"
    r"|[?!]$|\.$|\b(interview|questions|guide|salary|salaries|resume|template|course|"
    r"bootcamp|certification|jobs|careers|webinar|podcast|story|stories|tips|vs|platform|"
    r"software for|tool|report|agency)\b",
    re.I,
)
GENERIC_LINK = re.compile(
    r"^(apply( now| here| for this (job|role|position))?|view( (job|role|details|position|more|"
    r"opening))?|(see|know|learn|read|find out) more|details|more( info| details)?|see details|"
    r"job description|open|explore)?\W*$",
    re.I,
)
CLOSED = re.compile(r"\b(closed|filled|no longer (open|accepting))\b", re.I)
NOT_JOB_PATH = re.compile(
    r"/(blogs?|news|stories|press|docs?|guides?|resources|customers?|products?|solutions?|"
    r"features?|templates?|hire|courses?|events?|case-studies|services?|industries|authors?|"
    r"category|tag|people|team|legal|privacy|terms)(/|$)",
    re.I,
)
JOB_PATH = re.compile(
    r"/(jobs?|positions?|openings?|vacanc(y|ies)|roles?|careers?|join[\w-]*|opportunit(y|ies)|"
    r"hiring|work-with-us)(/|$|-)",
    re.I,
)
CAREERS_URL = re.compile(
    r"career|job|join|hiring|opening|vacanc|position|work-with|work-at|opportunit", re.I
)
JOB_TEXT = re.compile(
    r"\b(responsibilit(y|ies)|requirements?|qualifications?|what you.?(ll| will)|"
    r"you.?(ll| will) (be|do|work|own|build|have)|who you are|about the (role|job|position)|"
    r"years of experience|must[- ]have|nice[- ]to[- ]have|job description|key skills)\b",
    re.I,
)
NO_JOBS = re.compile(
    r"\b(no (current(ly)? )?(open |available |job )*"
    r"(openings?|positions?|roles?|vacanc(y|ies)|jobs)"
    r"|not (currently |actively )?hiring|no openings?)\b",
    re.I,
)
PLACE = re.compile(
    region.INDIA.pattern.split("|(?-i:")[0]
    + r"|\b(remote|hybrid|on-?site|worldwide|anywhere|united states|usa|san francisco|new york|"
    r"london|berlin|singapore|dubai|toronto|paris|amsterdam|sydney|austin|boston|seattle)\b",
    re.I,
)
PLACE_LABEL = re.compile(r"^\W*(?:job |work )?(?:locations?|based in)\b\s*[:\-–]?\s*(.*)$", re.I)
MODE_ONLY = re.compile(r"^\W*(remote|hybrid|on-?site|full[- ]?time|in[- ]?office)\W*$", re.I)
STREET = re.compile(r"\d{3,}|\b(street|road|floor|suite|avenue|blvd|sector)\b", re.I)


@dataclass
class Item:
    """One link of a page: its text lines, the last heading before it, and text around it."""

    href: str
    lines: list[str] = field(default_factory=list)
    heading: str = ""  # a heading inside the link, or else the last one before it
    before: list[str] = field(default_factory=list)  # lines between that heading and the link
    after: list[str] = field(default_factory=list)  # lines up to the next link or heading


class _Links(HTMLParser):
    def __init__(self) -> None:
        super().__init__(convert_charrefs=True)
        self.items: list[Item] = []
        self._skip = 0
        self._text = ""
        self._heading = 0
        self._title = ""  # last heading since the previous link that was a job
        self._inside: Item | None = None
        self._after = False
        self._since: list[str] = []  # lines since the last heading

    def _flush(self) -> None:
        text = " ".join(self._text.split())
        self._text = ""
        if not text:
            return
        if self._heading:
            self._title, self._since = text, []
            if self._inside:
                self._inside.heading = self._inside.heading or text
        if self._inside:
            self._inside.lines.append(text)
        elif self._heading:
            self._after = False  # what follows belongs to the next job
        else:
            self._since.append(text)
            if self._after and len(self.items[-1].after) < 8:
                self.items[-1].after.append(text)

    def handle_starttag(self, tag, attrs) -> None:
        if tag in VOID:
            if tag == "br":
                self._flush()
            return
        if self._skip or tag in SKIP_TAGS:
            self._skip += tag in SKIP_TAGS
            return
        if tag in BLOCK_TAGS or tag == "a":
            self._flush()
        if tag in HEADINGS:
            self._heading += 1
        if tag == "a":
            href = dict(attrs).get("href") or ""
            self._inside = Item(href, before=self._since[-8:])
            self.items.append(self._inside)

    def handle_endtag(self, tag) -> None:
        if tag in SKIP_TAGS and self._skip:
            self._skip -= 1
            return
        if self._skip:
            return
        if tag in BLOCK_TAGS or tag == "a":
            self._flush()
        if tag in HEADINGS and self._heading:
            self._heading -= 1
        if tag == "a" and self._inside:
            if not self._inside.heading and len(self._since) < 10:
                self._inside.heading = self._title
            self._inside, self._after = None, True

    def handle_data(self, data) -> None:
        if not self._skip:
            self._text += data


def links_of(page: str) -> list[Item]:
    parser = _Links()
    parser.feed(page)
    parser.close()
    return parser.items


def is_title(text: str) -> bool:
    words = text.split()
    return (
        1 <= len(words) <= 12
        and len(text) <= 100
        and bool(ROLE.search(text))
        and not NOT_TITLE.search(text)
    )


def title_of(item: Item) -> str | None:
    """The job title a link stands for: the heading or first line in it that names a role; for
    "Apply" and "View details" links, the heading above."""
    inside = [item.heading] if item.heading in item.lines else []
    for text in [*inside, *item.lines[:3]]:
        text = re.sub(r"\s*(→|›|»|apply( now)?|view (job|role|details))\s*$", "", text, flags=re.I)
        if is_title(text):
            return text.strip()
    if all(GENERIC_LINK.match(x) for x in item.lines) and is_title(item.heading):
        return item.heading
    return None


def places_in(lines: list[str]) -> list[str]:
    """Short lines that name a place ("Bengaluru, India", "Remote")."""
    out = []
    for line in lines:
        label = PLACE_LABEL.match(line)
        text = label.group(1) if label else line
        for part in re.split(r"\s+[|•·]\s+", text):
            part = part.strip(" ,|•·-–")
            if STREET.search(part) or ROLE.search(part):
                continue
            if 2 < len(part) <= 60 and PLACE.search(part):
                out.append(part)
    return list(dict.fromkeys(out))[:4]


@dataclass
class Listed:
    title: str
    url: str
    places: list[str]


def _parent(url: str) -> str:
    parts = urlparse(url)
    if parts.query and not re.search(r"utm_|ref=|source=", parts.query):
        return f"{parts.path}?{'&'.join(sorted(q.split('=')[0] for q in parts.query.split('&')))}"
    return parts.path.rstrip("/").rsplit("/", 1)[0]


def _site(host: str) -> str:
    return host.lower().removeprefix("www.")


def jobs_in(page: str, page_url: str) -> list[Listed]:
    """The jobs a careers page lists, or [] when it shows no convincing list."""
    here = urlparse(page_url)
    if not CAREERS_URL.search(here.netloc.split(".")[0] + here.path):
        return []
    groups: dict[str, list[tuple[str | None, str, Item]]] = defaultdict(list)
    for item in links_of(page):
        if not item.href or item.href.startswith(("#", "mailto:", "tel:", "javascript:")):
            continue
        url = urljoin(page_url, item.href.strip()).split("#")[0]
        parts = urlparse(url)
        same = _site(parts.netloc) == _site(here.netloc)
        if parts.scheme != "https" or not same or parts.path.rstrip("/") in ("", here.path):
            continue
        if parts.path.rstrip("/") == here.path.rstrip("/") and not parts.query:
            continue
        groups[_parent(url)].append((title_of(item), url, item))
    found: dict[str, Listed] = {}
    for parent, links in groups.items():
        urls = {u for _, u, _ in links}
        jobs = [(t, u, i) for t, u, i in links if t]
        titled = {u for _, u, _ in jobs}
        if not jobs or len(titled) < MIN_SHARE * len(urls):
            continue
        under = here.path.rstrip("/") and f"{parent}/".startswith(here.path.rstrip("/") + "/")
        sample = urlparse(jobs[0][1]).path
        if NOT_JOB_PATH.search(sample) and not JOB_PATH.search(sample):
            continue
        if not under and not JOB_PATH.search(sample):
            continue
        for title, url, item in jobs:
            above = item.before if item.heading == title and title not in item.lines else []
            around = [x for x in item.lines if x != title] + above + item.after
            if any(CLOSED.search(x) for x in around[:4]):
                continue
            found.setdefault(url, Listed(title, url, places_in(around)))
    return list(found.values())


def is_job_page(page: str, title: str) -> bool:
    """Does this page repeat the title and read like a job post?"""
    text = html_to_text(re.sub(r"(?is)<(script|style)\b.*?</\1>", " ", page))
    head = " ".join(re.findall(r"(?is)<(?:title|h1|h2)\b[^>]*>(.*?)</(?:title|h1|h2)>", page))
    words = {w for w in re.findall(r"[a-z0-9+#]+", title.lower()) if len(w) > 1}
    have = set(re.findall(r"[a-z0-9+#]+", html_to_text(head).lower()))
    return (
        len(words & have) >= 0.7 * len(words)
        and len(text.split()) >= 120
        and bool(JOB_TEXT.search(text))
        and not CLOSED.search(text[:600])
    )


def is_one_job(page: str) -> bool:
    """Is this page itself a single job post (whatever other jobs it links)?"""
    m = re.search(r"(?is)<h1\b[^>]*>(.*?)</h1>", page)
    title = " ".join(html_to_text(m.group(1)).split()) if m else ""
    return is_title(title) and is_job_page(page, title)


def page_places(page: str, title: str) -> list[str]:
    """Places a job page gives near its title or behind a "Location" label."""
    page = re.sub(r"(?is)<(script|style|nav|header|footer)\b.*?</\1>", " ", page)
    text = html.unescape(re.sub(r"<[^>]+>", "\n", page))  # every tag ends a line here
    lines = [" ".join(x.split()) for x in text.splitlines() if x.strip()]
    for i, line in enumerate(lines[:120]):
        label = PLACE_LABEL.match(line)
        if label:
            found = places_in([label.group(1) or (lines[i + 1] if i + 1 < len(lines) else "")])
            if found:
                return found
    start = next((i for i, x in enumerate(lines[:60]) if title.lower() in x.lower()), None)
    return places_in(lines[start + 1 : start + 8]) if start is not None else []


def _plain(text: str) -> str:
    return re.sub(r"[^a-z0-9]", "", text.lower())


def other_employer(page: str, title: str, names: list[str]) -> str | None:
    """The employer a job page's <title> gives when it is not this company: "Designer at
    Globex | Standout", "Designer | Globex". None when it names this company or nobody."""
    m = re.search(r"(?is)<title\b[^>]*>(.*?)</title>", page)
    head = " ".join(html.unescape(m.group(1)).split()) if m else ""
    at = head.lower().find(title.lower())
    rest = head[at + len(title) :] if at >= 0 else ""
    said = re.match(r"\s*(?:at|@)\s+([^|·,–—-]+)", rest) or re.match(
        r"\s*[|·–—-]\s*([^|·–—]+)$", rest
    )
    if not said or re.search(r"\b(careers?|jobs?|remote|hiring|roles?)\b", said.group(1), re.I):
        return None
    who = _plain(said.group(1))
    own = [_plain(n) for n in names if _plain(n)]
    if not who or PLACE.search(said.group(1)) or any(n in who or who in n for n in own):
        return None
    return said.group(1).strip()


def probe(
    client: PoliteClient, page: str, page_url: str, names: list[str]
) -> tuple[list[Listed], str]:
    """Is this careers page reliable enough to follow? (its jobs, why not). `names`: what the
    company is called (its name, its website's name)."""
    jobs = jobs_in(page, page_url)
    if not jobs:
        return [], "says no openings" if NO_JOBS.search(html_to_text(page)) else "no job list"
    step, others = max(1, len(jobs) // SAMPLE), set()
    for job in jobs[::step][:SAMPLE]:
        try:
            resp = client.get(job.url, cache=False, quick=True)
        except Exception as exc:
            return [], f"job page failed ({type(exc).__name__})"
        if resp.status != 200:
            return [], f"job page HTTP {resp.status}"
        if resp.text == page or not is_job_page(resp.text, job.title):
            return [], f"job page unlike a job post: {job.title}"
        others.add(other_employer(resp.text, job.title, names))
    others.discard(None)
    if len(others) > 1 or (others and len(jobs) == 1):
        return [], PLATFORM
    return jobs, ""


def job_id(url: str) -> str:
    return hashlib.sha1(url.encode()).hexdigest()[:12]


def fetch(client: PoliteClient, company: Company, now: datetime, known: set[str]) -> BoardResult:
    slug = company.ats_slug or ""
    url = f"https://{slug}"
    try:
        resp = client.get(url)
        if resp.status in (404, 410):
            return BoardResult(ATS, slug, "not_found")
        if resp.status != 200:
            return BoardResult(ATS, slug, "error", error=f"HTTP {resp.status}")
        listed = jobs_in(resp.text, url)
        if not listed:
            if NO_JOBS.search(html_to_text(resp.text)):
                return BoardResult(ATS, slug, "empty", from_cache=resp.from_cache)
            return BoardResult(ATS, slug, "error", error="the page no longer shows a job list")
        out, read = [], 0
        for item in listed:
            raw, text, places = job_id(item.url), None, item.places
            if f"{ATS}:{slug}:{raw}" not in known and read < MAX_NEW:
                read += 1
                page = client.get(item.url, quick=True)
                if page.status != 200 or not is_job_page(page.text, item.title):
                    continue  # seen again next run, when it may load
                text = html_to_text(re.sub(r"(?is)<(script|style)\b.*?</\1>", " ", page.text))
                places = places or page_places(page.text, item.title)
            out.append(
                build_job(
                    company=company,
                    ats=ATS,
                    slug=slug,
                    raw_id=raw,
                    title=item.title,
                    apply_url=item.url,
                    now=now,
                    locations=places,
                    description=text,
                )
            )
        if not out:
            return BoardResult(ATS, slug, "error", error="no listed job page could be read")
        return BoardResult(ATS, slug, "ok", out)
    except RobotsBlocked as exc:
        return BoardResult(ATS, slug, "blocked", error=str(exc))
    except Exception as exc:
        return BoardResult(ATS, slug, "error", error=f"{type(exc).__name__}: {exc}")
