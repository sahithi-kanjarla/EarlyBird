"""Accelerator and VC portfolio pages (live-checked 2026-12-22, see docs/startups.md).

Being in a portfolio is the investor's own word, so these mentions count as verified.
Founders are taken only where the page itself lists them, with the profile link it
gives; nothing is guessed. Pages that need JavaScript to show their list (100X.VC) or
do not list startups (T-Hub) are not read.
"""

from __future__ import annotations

import html as html_lib
import json
import re
from collections.abc import Callable
from datetime import UTC, datetime

from pipeline.http import PoliteClient
from pipeline.links import domain_of
from pipeline.startups.model import Founder, Mention, Source
from pipeline.text import html_to_text

YC_META = "https://yc-oss.github.io/api/meta.json"
YC_ALL = "https://yc-oss.github.io/api/companies/all.json"
ANTLER = "https://www.antler.co/portfolio"
EF = "https://www.joinef.com/portfolio/"
GOOGLE_INDIA = "https://startup.google.com/programs/accelerator/india/"
ATOMS = "https://atoms.accel.com/portfolio-old"
SURGE = "https://surge.peakxv.com/companies"
SEASONS = {"winter": "W", "summer": "S", "spring": "X", "fall": "F"}


def _source(publisher: str, url: str, now: datetime, title: str = "") -> Source:
    """A portfolio page has no date for the company, so none is claimed (`now` unused)."""
    return Source(kind="portfolio", publisher=publisher, url=url, title=title)


def _text(fragment: str) -> str:
    return html_to_text(fragment).strip()


def _domain(url: str | None) -> str | None:
    d = domain_of(url) if url else ""
    return d if "." in d else None


# --- Y Combinator (yc-oss: a daily public mirror of YC's directory) ------------------


def yc_batches(meta: dict, count: int = 2, min_size: int = 10) -> list[tuple[str, str]]:
    """(name, api url) of the latest batches with at least `min_size` companies."""
    out = []
    for b in (meta.get("batches") or {}).values():
        if b.get("count", 0) >= min_size:
            out.append((b["name"], b["api"]))
    return out[:count]


def yc_wanted(companies: list[dict], latest: set[str]) -> list[dict]:
    """The YC companies worth listing: the latest batches, any that say they are hiring, and
    every active one in India."""
    return [
        c
        for c in companies
        if c.get("batch") in latest or c.get("isHiring") or "India" in (c.get("regions") or [])
    ]


def yc_short(batch: str) -> str:
    season, _, year = batch.partition(" ")
    return f"YC {SEASONS.get(season.lower(), season[:1])}{year[-2:]}" if year else batch


def yc_mentions(
    companies: list[dict], now: datetime, latest: set[str] | None = None
) -> list[Mention]:
    """`latest`: names of the newest batches. Companies of older batches get a publisher of
    their own, so the first read of that long list is not shown as 1,500 new startups."""
    out = []
    for c in companies:
        if c.get("status") not in (None, "Active"):
            continue
        new = latest is None or c.get("batch") in latest
        out.append(
            Mention(
                name=c["name"],
                domain=_domain(c.get("website")),
                one_liner=c.get("one_liner") or "",
                location=c.get("all_locations") or "",
                team_size=c.get("team_size") or None,
                stage=c.get("stage") or None,
                batch=yc_short(c.get("batch") or ""),
                tags=(["Hiring"] if c.get("isHiring") else []) + (c.get("industries") or [])[:3],
                source=_source(
                    "Y Combinator" if new else "Y Combinator, earlier batches",
                    c.get("url") or YC_META,
                    now,
                    c.get("batch", ""),
                ),
            )
        )
    return out


# --- Antler (India fund and companies based in India) ---------------------------------

ANTLER_CARD = re.compile(
    r'<article class="company_wrap"(?P<attrs>[^>]*)>(?P<body>.*?)</article>', re.S
)


def _attr(attrs: str, name: str) -> str:
    m = re.search(rf'{name}="([^"]*)"', attrs)
    return html_lib.unescape(m.group(1)) if m else ""


def antler_mentions(page: str, now: datetime, since_year: int) -> list[Mention]:
    out = []
    for m in ANTLER_CARD.finditer(page):
        a, body = m.group("attrs"), m.group("body")
        india = "India" in (_attr(a, "data-filter-fund"), _attr(a, "data-filter-country"))
        year = _attr(a, "data-filter-year")
        if not india or not year.isdigit() or int(year) < since_year:
            continue
        site = re.search(r'class="company_visual" href="([^"]+)"', body)
        about = re.search(r'class="clamp-text">(.*?)</span>', body, re.S)
        out.append(
            Mention(
                name=_attr(a, "data-ph-capture-attribute-company"),
                domain=_domain(site.group(1) if site else None),
                one_liner=_text(about.group(1)) if about else "",
                location=_attr(a, "data-filter-country") or "India",
                round=_round(_attr(a, "data-filter-lastround")),
                batch=f"Antler India {year}",
                tags=_attr(a, "data-filter-sectors").split("|")[:3],
                source=_source("Antler India", ANTLER, now),
            )
        )
    return out


def _round(text: str) -> str | None:
    t = text.lower().replace("-", "_").replace(" ", "_")
    return t if t in {"pre_seed", "seed", "series_a", "series_b"} else None


# --- Entrepreneurs First ----------------------------------------------------------------

EF_TILE = re.compile(r'<div class="tile tile--company[^"]*">(.*?)<!-- /tile--company -->', re.S)
EF_FOUNDER = re.compile(
    r"meta__row__role[^>]*>([^<]*)</div>.*?meta__row__founder[^>]*>\s*"
    r'(?:<a[^>]*href="([^"]+)"[^>]*>)?([^<]+)',
    re.S,
)


def ef_mentions(page: str, now: datetime, since_year: int) -> list[Mention]:
    out = []
    for tile in EF_TILE.findall(page):
        name = re.search(r'data-companyname="([^"]+)"', tile)
        founded = re.search(r">Founded</div>.*?text-xsml\">(\d{4})<", tile, re.S)
        if not name or not founded or int(founded.group(1)) < since_year:
            continue
        about = re.search(r"tile__description[^>]*>(.*?)</div>", tile, re.S)
        founders = [
            Founder(name=_text(n), url=u or None)
            for role, u, n in EF_FOUNDER.findall(tile)
            if _text(n) and role.strip().lower() != "founded"
        ]
        out.append(
            Mention(
                name=html_lib.unescape(name.group(1)),
                one_liner=_text(about.group(1)) if about else "",
                batch=f"Entrepreneurs First {founded.group(1)}",
                founders=founders[:4],
                source=_source("Entrepreneurs First", EF, now),
            )
        )
    return out


# --- Google for Startups Accelerator: India (alumni cards on the programme page) --------

GOOGLE_CARD = re.compile(
    r'<a class="accelerator-alumni-card glue-card" href="([^"]+)"[^>]*data-label="([^"]+)"'
    r"(.*?)</a>",
    re.S,
)


def google_mentions(page: str, now: datetime) -> list[Mention]:
    out = []
    for url, label, body in GOOGLE_CARD.findall(page):
        about = re.search(r'card-description">\s*<p[^>]*>(.*?)</p>', body, re.S)
        place = re.search(r'class="glue-label[^"]*location">([^<]*)<', body)
        out.append(
            Mention(
                name=html_lib.unescape(re.sub(r"\s+-\s+India$", "", label)),
                domain=_domain(url),
                one_liner=_text(about.group(1)) if about else "",
                location=html_lib.unescape(place.group(1)).strip() if place else "India",
                batch="Google for Startups Accelerator India",
                source=_source("Google for Startups India", GOOGLE_INDIA, now),
            )
        )
    return out


# --- Accel Atoms -----------------------------------------------------------------------

ATOMS_ITEM = re.compile(
    r'class="portfolio-company-item w-dyn-item">(.*?)'
    r'(?=class="portfolio-company-item w-dyn-item"|$)',
    re.S,
)
ATOMS_FOUNDER = re.compile(
    r'<a data-link="linkedin" href="([^"]+)"[^>]*>.*?text-style-2lines is-font-poppins">([^<]+)<',
    re.S,
)


def atoms_mentions(page: str, now: datetime, since_year: int) -> list[Mention]:
    out = []
    for item in ATOMS_ITEM.findall(page):
        name = re.search(r'portfolio-company-name">([^<]+)<', item)
        cohort = re.search(r'fs-cmsfilter-field="cohorts"[^>]*>(\d{4})<', item)
        if not name or not cohort or int(cohort.group(1)) < since_year:
            continue
        about = re.search(r'portfolio-company-description"><div[^>]*>(.*?)</div>', item, re.S)
        site = re.search(r'data-link="website" href="([^"]+)"', item)
        founders = [
            Founder(name=_text(n), url=u)
            for u, n in ATOMS_FOUNDER.findall(item)
            if u and _text(n) and _text(n) != "Meet the founders"
        ]
        out.append(
            Mention(
                name=_text(name.group(1)),
                domain=_domain(site.group(1) if site else None),
                one_liner=_text(about.group(1)) if about else "",
                location="India",
                batch=f"Accel Atoms {cohort.group(1)}",
                founders=founders[:4],
                source=_source("Accel Atoms", ATOMS, now),
            )
        )
    return out


# --- Peak XV Surge (the page lists names only) -----------------------------------------

SURGE_NAME = re.compile(
    r'com-header_mobile-card w-dyn-item"><div fs-list-field="name"[^>]*>([^<]+)<'
)


def surge_mentions(page: str, now: datetime) -> list[Mention]:
    names = dict.fromkeys(_text(n) for n in SURGE_NAME.findall(page))
    return [
        Mention(name=n, batch="Peak XV Surge", source=_source("Peak XV Surge", SURGE, now))
        for n in names
        if n and n.lower() != "stealth"
    ]


# --- fetch all -------------------------------------------------------------------------


def _page(client: PoliteClient, url: str, problems: list[str], who: str) -> str | None:
    try:
        r = client.get(url)
    except Exception as e:  # noqa: BLE001
        problems.append(f"{who}: {type(e).__name__}")
        return None
    if r.status != 200:
        problems.append(f"{who}: HTTP {r.status}")
        return None
    return r.text


def fetch(client: PoliteClient, now: datetime | None = None) -> tuple[list, list]:
    now = now or datetime.now(UTC)
    since = now.year - 1
    out: list[Mention] = []
    problems: list[str] = []
    meta = _page(client, YC_META, problems, "YC")
    if meta:
        latest = {name for name, _ in yc_batches(json.loads(meta))}
        body = _page(client, YC_ALL, problems, "YC")
        out += yc_mentions(yc_wanted(json.loads(body), latest), now, latest) if body else []
    readers: list[tuple[str, str, Callable[[str], list[Mention]]]] = [
        ("Antler", ANTLER, lambda p: antler_mentions(p, now, since)),
        ("Entrepreneurs First", EF, lambda p: ef_mentions(p, now, since)),
        ("Google for Startups India", GOOGLE_INDIA, lambda p: google_mentions(p, now)),
        ("Accel Atoms", ATOMS, lambda p: atoms_mentions(p, now, since)),
        ("Peak XV Surge", SURGE, lambda p: surge_mentions(p, now)),
    ]
    for who, url, read in readers:
        page = _page(client, url, problems, who)
        found = read(page) if page else []
        if page and not found:
            problems.append(f"{who}: page read but no companies found (layout changed?)")
        out += found
    return out, problems
