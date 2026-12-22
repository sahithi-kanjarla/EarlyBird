"""Portfolio lists of Indian early-stage investors and one incubator (live-checked
2026-12-22, see docs/startups.md). Being listed there is the investor's own word.

Two shapes cover them all:
- a table or cards naming each company next to its website (Better Capital, India Quotient,
  NSRCEL);
- a list of links to one page per company (Blume, Together, Stellaris, 3one4, Surge). That
  page gives the name (title), what it does (meta description) and a link to its website.
  It is read only until we know the company's website, so once, not every day.

These are companies of every age and size, unlike an accelerator batch, so each carries the
tag PORTFOLIO and is never called hidden on the word of the list alone (startups/hidden.py).
"""

from __future__ import annotations

import html as html_lib
import re
from collections.abc import Callable
from concurrent.futures import ThreadPoolExecutor
from dataclasses import dataclass
from urllib.parse import urljoin

from pipeline.discover import _ignored, registrable
from pipeline.http import PoliteClient
from pipeline.links import domain_of
from pipeline.startups.hidden import PORTFOLIO
from pipeline.startups.model import Mention, Source
from pipeline.text import html_to_text

MAX_PAGES = 100  # company pages read per list and run


def _clean(fragment: str) -> str:
    return " ".join(html_to_text(html_lib.unescape(fragment)).split())


def _site(url: str) -> str | None:
    d = domain_of(html_lib.unescape(url).strip())
    return None if "." not in d or _ignored(d) else d


def _mention(who: str, page: str, name: str, site: str | None, about: str = "") -> Mention:
    source = Source(kind="portfolio", publisher=who, url=page)
    return Mention(name=name, domain=site, one_liner=about, tags=[PORTFOLIO], source=source)


# ---- lists that give the website themselves ------------------------------------------

BETTER = "https://www.bettercapital.vc/portfolio"
BETTER_ROW = re.compile(
    r'<tr class="bg-w">\s*<td[^>]*>\s*<a href="([^"]+)"[^>]*>(.*?)</a>\s*</td>'
    r"\s*<td[^>]*>(.*?)</td>",
    re.S,
)
QUOTIENT = "https://www.indiaquotient.in/portfolio"
QUOTIENT_BOX = re.compile(r'<div id="([^"]*)" class="com_box')
QUOTIENT_LINK = re.compile(r'<a href="(https?://[^"]+)"[^>]*class="link_logo')
QUOTIENT_ABOUT = re.compile(r'class="com_desc"><div>(.*?)</div>', re.S)
NSRCEL = "https://nsrcel.org/startups"
NSRCEL_SITE = re.compile(r'<a href="([^"]+)">(?:(?!</a>).)*?Website: ', re.S)


def better_capital(page: str) -> list[Mention]:
    return [
        _mention("Better Capital", BETTER, _clean(name), _site(url), _clean(about))
        for url, name, about in BETTER_ROW.findall(page)
        if _clean(name)
    ]


def india_quotient(page: str) -> list[Mention]:
    """The page names companies only by logo and by an id usually made from the name.
    Companies marked as exited are left out."""
    out = []
    parts = QUOTIENT_BOX.split(page)[1:]  # id, box, id, box, ...
    for slug, box in zip(parts[::2], parts[1::2], strict=True):
        link, about = QUOTIENT_LINK.search(box), QUOTIENT_ABOUT.search(box)
        site = _site(link.group(1)) if link else None
        if not slug or not site or "exited_txt w-dyn-bind-empty" not in box:
            continue
        # Some ids are left over from another company ("care24" on giva.co): then the
        # website gives the name.
        label = registrable(site).split(".")[0]
        fits = _plain(slug)[:4] in _plain(label) or _plain(label) in _plain(slug)
        text = _clean(about.group(1)) if about else ""
        name = _title(slug if fits else label)
        out.append(_mention("India Quotient", QUOTIENT, name, site, text))
    return out


def nsrcel(page: str) -> list[Mention]:
    """NSRCEL (IIM Bangalore's incubator) gives the website but the name only as a logo, so
    the name is the website's."""
    sites = dict.fromkeys(s for u in NSRCEL_SITE.findall(page) if (s := _site(u)))
    return [_mention("NSRCEL", NSRCEL, _title(registrable(s).split(".")[0]), s) for s in sites]


def _title(slug: str) -> str:
    return " ".join(w[:1].upper() + w[1:] for w in re.split(r"[-_ ]+", slug) if w)


# ---- lists that link to one page per company -----------------------------------------


@dataclass(frozen=True)
class Linked:
    who: str
    url: str
    link: re.Pattern[str]  # the company pages linked from the list


LINKED = [
    Linked(
        "Blume Ventures",
        "https://blume.vc/startups",
        re.compile(r'href="(https://blume\.vc/[a-z0-9-]+)"><figure'),
    ),
    Linked(
        "Together Fund",
        "https://www.together.fund/portfolio",
        re.compile(r'href="(/portfolio/[a-z0-9-]+)"'),
    ),
    Linked(
        "Stellaris",
        "https://www.stellarisvp.com/portfolio/",
        re.compile(r'href="(/portfolio/[a-z0-9-]+)"'),
    ),
    Linked(
        "3one4 Capital",
        "https://www.3one4capital.com/portfolio",
        re.compile(r'href="(/portfolio-companies/[a-z0-9-]+)"'),
    ),
    Linked(
        "Peak XV Surge",
        "https://surge.peakxv.com/companies",
        re.compile(r'href="(/companies/(?!stealth)[a-z0-9-]+)"'),
    ),
]
TITLE = re.compile(r"<title>\s*(.*?)\s*</title>", re.S | re.I)
META = re.compile(r"<meta\b[^>]*>", re.I)
OUT_LINK = re.compile(r'<a\b[^>]*href="(https?://[^"]+)"', re.I)


def _slug_name(url: str) -> str:
    return _title(url.rstrip("/").rsplit("/", 1)[1])


def _plain(text: str) -> str:
    return re.sub(r"[^a-z0-9]", "", text.lower())


def company_page(who: str, url: str, page: str) -> Mention:
    """Name, one-liner and website from one company's page on the investor's site. The
    website is the first outside link whose name looks like the company's; without such a
    link none is claimed."""
    slug = _slug_name(url)
    title = TITLE.search(page)
    name = re.split(r"\s+[|–-]\s+", _clean(title.group(1)))[0] if title else ""
    if not name or _plain(name)[:3] != _plain(slug)[:3]:  # some sites title every page alike
        name = slug
    about = ""
    for tag in META.findall(page):
        if re.search(r'name="description"', tag):
            found = re.search(r'content="([^"]*)"', tag)
            about = _clean(found.group(1)) if found else ""
    own = registrable(domain_of(url))
    site = None
    for link in OUT_LINK.findall(page):
        d = _site(link)
        if not d or registrable(d) == own:
            continue
        label = _plain(registrable(d).split(".")[0])
        if len(label) >= 3 and (label in _plain(name) or _plain(name) in label):
            site = d
            break
    return _mention(who, url, name, site, about)


def linked(
    client: PoliteClient, src: Linked, page: str, known: Callable[[str], bool]
) -> list[Mention]:
    urls = list(dict.fromkeys(urljoin(src.url, u) for u in src.link.findall(page)))
    out, asked = [], 0
    for url in urls:
        name = _slug_name(url)
        if known(name) or asked >= MAX_PAGES:
            out.append(_mention(src.who, url, name, None))  # still listed; details are saved
            continue
        asked += 1
        try:
            resp = client.get(url, cache=False)
        except Exception:  # one page failing: keep the name, try again tomorrow
            out.append(_mention(src.who, url, name, None))
            continue
        ok = resp.status == 200
        out.append(
            company_page(src.who, url, resp.text) if ok else _mention(src.who, url, name, None)
        )
    return out


def fetch(client: PoliteClient, known: Callable[[str], bool]) -> tuple[list[Mention], list[str]]:
    """`known`: is this company's website already in our archive?"""
    out: list[Mention] = []
    problems: list[str] = []
    readers: list[tuple[str, str, Callable[[str], list[Mention]]]] = [
        ("Better Capital", BETTER, better_capital),
        ("India Quotient", QUOTIENT, india_quotient),
        ("NSRCEL", NSRCEL, nsrcel),
        *(
            (s.who, s.url, lambda page, s=s: linked(client, s, page, known))  # type: ignore[misc]
            for s in LINKED
        ),
    ]

    def one(who: str, url: str, read: Callable[[str], list[Mention]]) -> list[Mention]:
        try:
            resp = client.get(url)
        except Exception as exc:
            problems.append(f"{who}: {type(exc).__name__}")
            return []
        if resp.status != 200:
            problems.append(f"{who}: HTTP {resp.status}")
            return []
        found = read(resp.text)
        if not found:
            problems.append(f"{who}: page read but no companies found (layout changed?)")
        return found

    # One worker per list: each is a different site, and the client paces each site.
    with ThreadPoolExecutor(max_workers=len(readers)) as pool:
        for found in pool.map(lambda r: one(*r), readers):
            out += found
    return out, problems
