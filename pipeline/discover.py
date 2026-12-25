"""Company discovery: collect job boards worth checking, then check them one batch at a time.

1. `discover` gathers leads (a hiring system + a company slug) from public lists into
   `data/state/leads.json.gz`. Leads are never shown to users.
   - career-ops employer registry (CC BY 4.0, credited in THIRD_PARTY.md)
   - Brian's Job Search catalog (CC BY 4.0, credited in THIRD_PARTY.md): Oracle and Zoho
     Recruit boards, and the boards it places in India
   - Common Crawl's URL index: board pages seen on the open web
   - Workable's public feed: companies on Workable with a recent job in India
   - Hacker News "Ask HN: Who is hiring?" threads: founders posting their own jobs
   - Y Combinator companies in India, and the startups `pipeline startups` found
2. `check` decides a batch of due leads:
   - fetch the board; gone and empty boards are set aside (empty ones are retried later)
   - find the company's website: from the source, or the domain the job posts name, or
     (when neither gives one) a guess from the slug and name that counts only when the
     guessed website links to this exact board
   - verified when that website links to the board; otherwise added as "not verified
     yet" only if the names match and either the job posts mention the website's domain
     or the source gave that website and its name is exactly the board slug.
   Anything else stays out of `data/companies.yaml`.
"""

from __future__ import annotations

import gzip
import html
import json
import re
import tempfile
import threading
import zlib
from collections import Counter
from collections.abc import Callable
from concurrent.futures import ThreadPoolExecutor, as_completed
from dataclasses import asdict, dataclass, field, replace
from datetime import datetime, timedelta
from email.utils import parsedate_to_datetime
from pathlib import Path
from xml.etree import ElementTree

import yaml

from pipeline import careers, region
from pipeline.companies import SUPPORTED, load_companies, save_companies
from pipeline.company_type import is_agency, named_agency
from pipeline.fetchers import FETCHERS, oracle
from pipeline.fetchers.base import INDIA_RECENT
from pipeline.fetchers.eightfold import TECH
from pipeline.http import PoliteClient
from pipeline.links import (
    NOT_SLUGS,
    boards_in,
    boards_on_site,
    domain_of,
)
from pipeline.match import title_keys
from pipeline.models import Company, Job
from pipeline.rules import load_rules
from pipeline.verify import OWN_PAGE

# ---- leads ------------------------------------------------------------------------


@dataclass
class Lead:
    ats: str  # a supported ATS, or "site" for a company website with no board yet
    slug: str  # board slug, or the website domain for "site" leads
    name: str | None = None
    website: str | None = None
    sources: list[str] = field(default_factory=list)
    found_at: str = ""
    # pending|added|known|gone|empty|no_board|no_website|no_proof|no_india|no_fit|no_name|
    # agency|blocked|error
    status: str = "pending"
    checked_at: str | None = None
    tries: int = 0
    note: str | None = None

    @property
    def key(self) -> str:
        return f"{self.ats}:{self.slug.lower()}"


# How long to wait before checking a lead again, by its last result.
RECHECK = {
    "empty": timedelta(days=14),
    "error": timedelta(days=1),
    "no_board": timedelta(days=60),
    "no_website": timedelta(days=60),
    "no_proof": timedelta(days=60),
    "gone": timedelta(days=90),
    "blocked": timedelta(days=30),
    "no_india": timedelta(days=30),
    "no_fit": timedelta(days=30),
    "no_name": timedelta(days=90),
}
MAX_TRIES = 3
# One request at a time for all companies together, some with 1.7 MB pages: a board here is
# listed only while it has a job in India, or remote and open to India.
SLOW_ATS = ("keka", "zoho_recruit", "freshteam", "recruitee", "workable", "kula", "teamtailor")


def load_leads(path: Path) -> dict[str, Lead]:
    if not path.exists():
        return {}
    rows = json.loads(gzip.decompress(path.read_bytes()))
    return {r["ats"] + ":" + r["slug"].lower(): Lead(**r) for r in rows}


def save_leads(leads: dict[str, Lead], path: Path) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    rows = [asdict(lead) for lead in sorted(leads.values(), key=lambda x: x.key)]
    tmp = path.with_suffix(".tmp")
    tmp.write_bytes(gzip.compress(json.dumps(rows, separators=(",", ":")).encode()))
    tmp.replace(path)


def add_leads(leads: dict[str, Lead], found: list[Lead], now: datetime) -> int:
    """Merge newly found leads in; returns how many were new. Known leads gain sources
    and any missing name or website."""
    added = 0
    for lead in found:
        old = leads.get(lead.key)
        if old is None:
            lead.found_at = now.isoformat(timespec="seconds")
            leads[lead.key] = lead
            added += 1
            continue
        for s in lead.sources:
            if s not in old.sources:
                old.sources.append(s)
        if lead.ats == "oracle" and CATALOG_SOURCE in lead.sources:
            old.name = lead.name  # cleaned since (oracle_name)
        old.name = old.name or lead.name
        if lead.website and not old.website:
            old.website = lead.website
            if old.status in ("no_website", "no_proof"):
                old.status = "pending"
    return added


def recheck(leads: dict[str, Lead], which: list[str]) -> int:
    """Make leads with these results due again: "no_website", or "keka:gone" for one system."""
    wanted = set(which)
    hit = [x for x in leads.values() if x.status in wanted or f"{x.ats}:{x.status}" in wanted]
    for lead in hit:
        lead.status = "pending"
    return len(hit)


def lead_table(leads: dict[str, Lead]) -> list[str]:
    """Leads by system and result, with where they came from: shows a source gone quiet."""
    by: dict[str, Counter[str]] = {}
    origin: dict[str, Counter[str]] = {}
    for lead in leads.values():
        by.setdefault(lead.ats, Counter())[lead.status] += 1
        for s in lead.sources:
            origin.setdefault(lead.ats, Counter())[s.split(":")[0]] += 1
    return [f"  {a}: {dict(by[a].most_common())} from {dict(origin[a])}" for a in sorted(by)]


def import_leads(
    leads: dict[str, Lead], found: dict[str, Lead], listed: set[tuple[str, str]]
) -> Counter[str]:
    """Take over results from another leads file (a dry run's), so no site is asked twice.
    The newer check wins. A lead that file calls "added" is checked again unless its company
    is in `listed`, because a dry run never saved the companies it added."""
    took: Counter[str] = Counter()
    for key, theirs in found.items():
        ours = leads.get(key)
        if ours and (ours.checked_at or "") >= (theirs.checked_at or ""):
            continue
        took[theirs.status] += 1
        if theirs.status == "added" and (theirs.ats, theirs.slug.lower()) not in listed:
            theirs = replace(theirs, status="pending")
        leads[key] = theirs
    return took


_SLUG = re.compile(r"^[a-z0-9][a-z0-9._-]{0,80}$", re.I)


_FILE = re.compile(r"\.(txt|xml|json|js|css|png|jpe?g|svg|ico|html?|php)$", re.I)


def good_slug(slug: str) -> bool:
    return (
        bool(_SLUG.match(slug))
        and slug.lower() not in NOT_SLUGS
        and not slug.isdigit()
        and not _FILE.search(slug)
    )


# ---- source: career-ops registry ---------------------------------------------------

REGISTRY = "https://raw.githubusercontent.com/santifer/career-ops/main/employers/boards/{ats}/{part}.ndjson"
REGISTRY_PARTS = "0123456789abcdefghijklmnopqrstuvwxyz"
# Registry folders we can fetch. Its smartrecruiters and workday folders are not used:
# see docs/ats-notes.md for why those two systems are skipped.
REGISTRY_ATS = ("greenhouse", "lever", "ashby", "keka", "workable", "recruitee")


def registry_leads(client: PoliteClient) -> list[Lead]:
    """Boards from the career-ops employer registry (CC BY 4.0). Retired rows skipped."""
    out = []
    for ats in REGISTRY_ATS:
        for part in REGISTRY_PARTS:
            resp = client.get(REGISTRY.format(ats=ats, part=part))
            if resp.status != 200:
                continue
            for line in resp.text.splitlines():
                try:
                    row = json.loads(line)
                except json.JSONDecodeError:
                    continue
                if row.get("retired") or not good_slug(row.get("board") or ""):
                    continue
                site = row.get("website")
                out.append(
                    Lead(
                        ats=ats,
                        slug=row["board"],
                        name=row.get("name"),
                        website=f"https://{site}" if site and "://" not in site else site,
                        sources=["career-ops"],
                    )
                )
    return out


# ---- source: Brian's Job Search catalog ----------------------------------------------

# Board ids compiled by Brian Batt (CC BY 4.0, credited in THIRD_PARTY.md). Only the board
# ids, names and countries are read, and only to know which boards to ask: `check` decides.
CATALOG = (
    "https://raw.githubusercontent.com/elearningplugins/briansjobsearch-mcp/main/"
    "data/catalog/boards-v1.json.gz"
)
CATALOG_SOURCE = "briansjobsearch"
# Its other systems are either ones we cannot read or already come from the lists above, so
# of those only the companies it places in India are taken.
CATALOG_ALL = ("oracle", "zoho_recruit")
CATALOG_NAMES = {"zoho": "zoho_recruit"}
_ORACLE = re.compile(r"^([\w.-]+\.oraclecloud\.com):([\w-]+)$")
_ZOHO = re.compile(r"^([a-z0-9-]+)(?::(in|eu))?$", re.I)


def catalog_slug(ats: str, token: str) -> str | None:
    """The catalog's board id as ours: "acme:in" -> "acme.zohorecruit.in", and
    "x.fa.oraclecloud.com:CX_1" -> "x.fa.oraclecloud.com/CX_1"."""
    if ats == "oracle":
        m = _ORACLE.match(token)
        return f"{m[1]}/{m[2]}" if m else None
    if ats == "zoho_recruit":
        m = _ZOHO.match(token)
        return f"{m[1].lower()}.zohorecruit.{(m[2] or 'com').lower()}" if m else None
    return token if good_slug(token) else None


# What Oracle sites add after the employer's name. Only at the end, and "Global" or "Site" only
# together with "career": "Global Payments" and "SITE Centers" are names.
_SITE_WORDS = re.compile(
    r"\s*[-–|,]?\s*(?:\||\([^)]*\)|(?:(?:external|global|internal) )*(?:careers?|"
    r"candidate experience)(?: opportunities| sites?)?|"
    r"recommended jobs?|(?:lateral|campus) hiring)\s*$",
    re.I,
)


def oracle_name(name: str | None, host: str) -> str | None:
    """The employer's name without "External Career Site", or None when the catalog only
    repeats the server's name ("Fa Ekwr Saasfaprod1", "Hcfa (CX_5001)")."""
    clean, before = " ".join((name or "").split()), None
    while clean != before:  # "Acme Careers (CX_1)" has two endings
        clean, before = _SITE_WORDS.sub("", clean).strip(" -–|,"), clean
    server = _plain(host.split(".")[0])
    plain = _plain(clean)
    if len(plain) < 2 or "saasfaprod" in plain or "oraclecloud" in plain or plain in server:
        return None
    return clean


def _oracle_host(slug: str) -> str:
    return slug.partition("/")[0].lower()


def catalog_leads(client: PoliteClient) -> list[Lead]:
    resp = client.get(CATALOG, cache=False)
    if resp.status != 200:
        raise RuntimeError(f"HTTP {resp.status}")
    data = json.loads(gzip.decompress(resp.content))
    at = {name: i for i, name in enumerate(data["fields"])}
    out = []
    for row in data["rows"]:
        ats = CATALOG_NAMES.get(row[at["source"]], row[at["source"]])
        india = (row[at["country"]] or "").lower() == "india"
        if ats not in SUPPORTED or not (india or ats in CATALOG_ALL):
            continue
        slug = catalog_slug(ats, row[at["token"]])
        if slug:
            tags = [CATALOG_SOURCE, *(["india:catalog"] if india else [])]
            out.append(Lead(ats=ats, slug=slug, name=row[at["name"]] or None, sources=tags))
    # One Oracle server often has several sites of one employer, and only some are named.
    names: dict[str, str] = {}
    oracle = [x for x in out if x.ats == "oracle"]
    for lead in oracle:
        lead.name = oracle_name(lead.name, _oracle_host(lead.slug))
        old = names.get(_oracle_host(lead.slug))
        if lead.name and (not old or len(lead.name) < len(old)):
            names[_oracle_host(lead.slug)] = lead.name
    for lead in oracle:
        lead.name = lead.name or names.get(_oracle_host(lead.slug))
    return out


# `discover --source` names whose leads carry another tag.
SOURCE_TAGS = {"registry": "career-ops", "catalog": CATALOG_SOURCE}


def source_tag(name: str | None) -> str | None:
    """What a source writes on its leads, so `check --source catalog` finds them."""
    return SOURCE_TAGS.get(name or "", name)


# ---- source: Common Crawl URL index --------------------------------------------------

CC_INFO = "https://index.commoncrawl.org/collinfo.json"
CC_BASE = "https://data.commoncrawl.org/cc-index/collections/{id}/indexes/"
# SURT key prefixes of board pages, and how to read the slug out of a key: from the first
# path part ("path"), or from the subdomain ("host:<path the page must start with>"). "host:/"
# takes any page of a company's host, even its login page: `check` asks the board itself.
CC_PREFIXES: list[tuple[str, str, str]] = [
    ("greenhouse", "io,greenhouse,job-boards)/", "path"),
    ("greenhouse", "io,greenhouse,boards)/", "path"),
    ("greenhouse", "io,greenhouse,eu,job-boards)/", "path"),
    ("ashby", "com,ashbyhq,jobs)/", "path"),
    ("gem", "com,gem,jobs)/", "path"),
    ("keka", "com,keka,", "host:/"),
    ("kula", "ai,kula,careers)/", "path"),
    ("workable", "com,workable,apply)/", "path"),
    ("recruitee", "com,recruitee,", "host:/"),
    ("teamtailor", "com,teamtailor,", "host:/"),
    ("freshteam", "com,freshteam,", "host:/"),
    # Zoho Recruit's slug is the whole host (the same name can live on .com, .in or .eu)
    ("zoho_recruit", "com,zohorecruit,", "host:/"),
    ("zoho_recruit", "in,zohorecruit,", "host:/"),
    ("zoho_recruit", "eu,zohorecruit,", "host:/"),
]
# Hiring systems used mostly in India have few pages in any one crawl, so older crawls are
# read for them too. A crawl never changes, so each is read once (its name is kept as a
# source on the leads it gave).
CC_OLDER = 14  # crawls besides the newest, about a year and a half
CC_OLDER_ATS = ("keka", "kula", "zoho_recruit", "freshteam", "recruitee")


def _cc_slug(key: str, prefix: str, mode: str) -> str | None:
    rest = key[len(prefix) :]
    if mode == "path":
        slug = re.split(r"[/?#]", rest, maxsplit=1)[0]
    else:  # subdomain: "com,keka,acme)/careers/..."
        host, _, path = rest.partition(")")
        if "," in host or not path.startswith(mode.removeprefix("host:")):
            return None
        slug = host
    return slug if good_slug(slug) else None


class CommonCrawl:
    """Reads only the slices of Common Crawl's sorted URL index that cover board pages.
    The index file `cluster.idx` is binary-searched with HTTP range requests (about 60
    small reads), then the matching compressed blocks are fetched (a few MB in total)."""

    def __init__(self, client: PoliteClient, collection: str | None = None):
        self.client = client
        self.collection = collection or self._latest()
        self.base = CC_BASE.format(id=self.collection)
        head = client.get(self.base + "cluster.idx", headers={"Range": "bytes=0-0"})
        total = re.search(r"/(\d+)$", head.headers.get("content-range", ""))
        if head.status != 206 or not total:
            raise RuntimeError(f"Common Crawl index not readable (HTTP {head.status})")
        self.size = int(total.group(1))

    def _latest(self) -> str:
        return self.client.get(CC_INFO).json()[0]["id"]

    def _range(self, name: str, start: int, end: int) -> bytes:
        resp = self.client.get(self.base + name, headers={"Range": f"bytes={start}-{end}"})
        if resp.status not in (200, 206):
            raise RuntimeError(f"Common Crawl {name}: HTTP {resp.status}")
        return resp.content

    def _key_at(self, offset: int) -> str:
        text = self._range("cluster.idx", offset, offset + 4096).decode("utf-8", "replace")
        if offset:
            text = text.split("\n", 1)[1]
        return text.split(" ", 1)[0]

    def blocks(self, prefix: str) -> list[list[str]]:
        """Index rows (key, file, offset, length) whose blocks may hold keys with prefix."""
        lo, hi = 0, self.size
        while hi - lo > 8192:
            mid = (lo + hi) // 2
            if self._key_at(mid) < prefix:
                lo = mid
            else:
                hi = mid
        rows = []
        start = lo
        while True:
            chunk = self._range("cluster.idx", start, start + 400_000).decode("utf-8", "replace")
            lines = chunk.split("\n")[1:-1] if start else chunk.split("\n")[:-1]
            rows.extend(line.split("\t") for line in lines)
            last = rows[-1][0].split(" ", 1)[0] if rows else ""
            if last > prefix + "\uffff" or len(lines) < 10:
                break
            start += 400_000 - 5000  # overlap so no line is lost
        first = next((i for i, r in enumerate(rows) if r[0].split(" ")[0] >= prefix), len(rows))
        picked = []
        for r in rows[max(0, first - 1) :]:
            picked.append(r)
            if r[0].split(" ")[0] > prefix + "\uffff":
                break
        seen, out = set(), []
        for r in picked:
            if len(r) >= 4 and (r[1], r[2]) not in seen:
                seen.add((r[1], r[2]))
                out.append(r)
        return out

    def keys(self, prefix: str):
        for row in self.blocks(prefix):
            raw = self._range(row[1], int(row[2]), int(row[2]) + int(row[3]) - 1)
            for line in (
                zlib.decompress(raw, 16 + zlib.MAX_WBITS).decode("utf-8", "replace").splitlines()
            ):
                key = line.split(" ", 1)[0]
                if key.startswith(prefix):
                    yield key


def commoncrawl_leads(
    client: PoliteClient, collection: str | None = None, seen: set[str] | None = None
) -> list[Lead]:
    """Boards in the newest crawl (or `collection`), then in the older ones not in `seen`
    (names of crawls read before) for the systems in CC_OLDER_ATS."""
    out = _crawl_leads(CommonCrawl(client, collection), {ats for ats, _, _ in CC_PREFIXES})
    if collection:
        return out
    for row in client.get(CC_INFO).json()[1 : CC_OLDER + 1]:
        if row["id"] in (seen or set()):
            continue
        try:
            out += _crawl_leads(CommonCrawl(client, row["id"]), set(CC_OLDER_ATS))
        except Exception as exc:  # an older crawl is a bonus: keep what the others gave
            print(f"commoncrawl: {row['id']} skipped ({type(exc).__name__}: {exc})", flush=True)
    return out


def _crawl_leads(cc: CommonCrawl, systems: set[str]) -> list[Lead]:
    found: dict[tuple[str, str], None] = {}
    for ats, prefix, mode in CC_PREFIXES:
        if ats not in systems:
            continue
        for key in cc.keys(prefix):
            slug = _cc_slug(key, prefix, mode)
            if slug and ats == "zoho_recruit":
                slug = f"{slug}.{'.'.join(reversed(prefix.strip(',').split(',')))}"
            if slug:
                found[(ats, slug)] = None
    tag = f"commoncrawl:{cc.collection}"
    return [Lead(ats=a, slug=s, sources=[tag]) for a, s in found]


def crawls_read(leads: dict[str, Lead]) -> set[str]:
    """Common Crawl collections already read for the systems we read older crawls for."""
    return {
        s.removeprefix("commoncrawl:")
        for lead in leads.values()
        if lead.ats in CC_OLDER_ATS
        for s in lead.sources
        if s.startswith("commoncrawl:")
    }


# ---- source: Workable's public feed ----------------------------------------------------

# Every open Workable job in one file (about 145 MB packed), which Workable publishes for job
# sites. It gives each company's website, but not its board's slug: a job link shows that.
WORKABLE_FEED = "https://www.workable.com/boards/workable.xml"
WORKABLE_SLUG = re.compile(r"apply\.workable\.com/([\w-]+)/j/", re.I)
WORKABLE_DAYS = 45  # a company counts when it posted a job in India this recently


def workable_companies(path: Path, now: datetime) -> dict[str, dict[str, str]]:
    """Companies in the feed with a recent job in India: name -> website and one job link."""
    out: dict[str, dict[str, str]] = {}
    since = now - timedelta(days=WORKABLE_DAYS)
    for _, el in ElementTree.iterparse(path):
        if el.tag != "job":
            continue
        row = {c.tag: (c.text or "").strip() for c in el}
        el.clear()
        place = f"{row.get('city')}, {row.get('state')}"
        if row.get("country") != "IN" and not (
            not row.get("country") and region.INDIA.search(place)
        ):
            continue
        try:
            posted = parsedate_to_datetime(row["date"].replace("UTC", "+0000"))
        except (KeyError, ValueError):
            continue
        if posted >= since and row.get("company") and row.get("url"):
            out.setdefault(row["company"], {"website": row.get("website", ""), "url": row["url"]})
    return out


def workable_leads(client: PoliteClient, leads: dict[str, Lead], now: datetime) -> list[Lead]:
    """Boards of the feed's companies hiring in India. One we know by name needs no request; if
    it was set aside as empty or with no website, it is due for a check again."""
    known = {_plain(x.name): x for x in leads.values() if x.ats == "workable" and x.name}
    with tempfile.TemporaryDirectory() as folder:
        file = Path(folder) / "workable.xml"
        client.download(WORKABLE_FEED, file)
        companies = workable_companies(file, now)
    out = []
    for name, row in companies.items():
        old = known.get(_plain(name))
        if old:
            if old.status in ("empty", "no_website", "error"):
                old.status, old.tries = "pending", 0
            slug = old.slug
        else:
            try:
                found = WORKABLE_SLUG.search(client.get(row["url"], cache=False).text)
            except Exception as exc:
                print(f"workable feed: {name} skipped ({type(exc).__name__})", flush=True)
                continue
            if not found or not good_slug(found.group(1)):
                continue
            slug = found.group(1)
        domain = domain_of(row["website"]) if row["website"] else ""
        site = None if _ignored(domain) else f"https://{domain}"
        out.append(Lead("workable", slug, name, site, sources=["workable-feed"]))
    return out


# ---- source: Hacker News "Who is hiring?" ----------------------------------------------

HN_SEARCH = "https://hn.algolia.com/api/v1/search_by_date"
HN_ITEM = "https://hn.algolia.com/api/v1/items/{id}"
URL_IN_TEXT = re.compile(r"https?://[^\s\"'<>)]+", re.I)


def hn_leads(client: PoliteClient, months: int = 3) -> list[Lead]:
    """Boards and company sites from the last few monthly hiring threads."""
    hits = client.get(
        HN_SEARCH,
        params={"tags": "story,author_whoishiring", "hitsPerPage": "12"},
        cache=False,
    ).json()["hits"]
    threads = [h for h in hits if h["title"].startswith("Ask HN: Who is hiring?")][:months]
    out = []
    for t in threads:
        month = re.search(r"\((\w+ \d{4})\)", t["title"])
        tag = "hn:" + (month.group(1).lower().replace(" ", "-") if month else t["objectID"])
        item = client.get(HN_ITEM.format(id=t["objectID"])).json()
        for post in item.get("children") or []:
            out.extend(_hn_post_leads(post.get("text") or "", tag))
    return out


def _hn_post_leads(text: str, tag: str) -> list[Lead]:
    text = html.unescape(text)
    plain = re.sub(r"<[^>]+>", " ", text)
    name = plain.split("|", 1)[0].strip()[:60] or None if "|" in plain else None
    urls = [u.rstrip(".,;") for u in URL_IN_TEXT.findall(text)]
    sites = [u for u in urls if not boards_in(u) and not _ignored(domain_of(u))]
    site = sites[0] if sites else None
    boards = {(a, s) for a, s in boards_in(" ".join(urls)) if a in SUPPORTED and good_slug(s)}
    if boards:
        return [Lead(a, s, name=name, website=site, sources=[tag]) for a, s in boards]
    if site:
        root = "https://" + domain_of(site)
        return [Lead("site", domain_of(site), name=name, website=root, sources=[tag])]
    return []


YC_ALL = "https://yc-oss.github.io/api/companies/all.json"


def yc_leads(client: PoliteClient) -> list[Lead]:
    """Active Y Combinator companies that are hiring, plus every active one in India, from
    yc-oss (a daily public mirror of YC's directory, also read by pipeline/startups). Each
    becomes a website lead: `check` then looks for a job board or careers page on the site.
    The batch is kept as a source ("yc:Winter 2025"). About 11 MB."""
    out = []
    for c in client.get(YC_ALL).json():
        india = "India" in (c.get("regions") or [])
        domain = domain_of(c.get("website") or "")
        if c.get("status") != "Active" or not (india or c.get("isHiring")):
            continue
        if not domain or _ignored(domain):
            continue
        tags = [f"yc:{c.get('batch') or ''}".rstrip(":"), "yc-india" if india else "yc-hiring"]
        out.append(Lead("site", domain, c.get("name"), f"https://{domain}", sources=tags))
    return out


def _yc_tags(lead: Lead) -> list[str]:
    return [s for s in lead.sources if s == "yc" or s.startswith("yc:")]


def tag_yc(companies: list[Company], leads: list[Lead]) -> int:
    """Mark listed companies that are YC companies with their batch (a company found through
    another source does not say so). Returns how many were marked."""
    by_id = {c.id: c for c in companies}
    marked = 0
    for lead in leads:
        tags = _yc_tags(lead) if lead.ats == "site" else []
        if not tags:
            continue
        # The domain given, or its main domain ("jobs.acme.com" -> "acme.com") when the names
        # agree too: a host shared by many sites ("acme.vercel.app") must not match.
        company = by_id.get(lead.slug) or by_id.get(registrable(lead.slug))
        if company and (company.id == lead.slug or _plain(company.name) == _plain(lead.name or "")):
            marked += _add_tags(company, tags)
    return marked


def _add_tags(company: Company, tags: list[str]) -> bool:
    if any(s == "yc" or s.startswith("yc:") for s in company.sources):
        return False
    company.sources = [*company.sources, *tags]
    return True


def curated_leads(path: Path) -> list[Lead]:
    """Websites of well-known employers in India from our own list (data/seed_curated.yaml)."""
    rows = yaml.safe_load(path.read_text(encoding="utf-8")) or []
    return [
        Lead("site", domain_of(r["website"]), r["name"], r["website"], sources=["curated"])
        for r in rows
    ]


def startup_leads(files: list[Path]) -> list[Lead]:
    """Websites of the startups we found (pipeline/startups), so that `check` looks for
    their job board or careers page. Startups known by name only have no website to try."""
    out = {}
    for file in files:
        if not file.exists():
            continue
        for s in json.loads(file.read_text(encoding="utf-8")).get("startups", []):
            d = s["id"]
            if d.startswith("name:") or _ignored(d):
                continue
            tag = "india:startups" if s.get("region") == "india" else "startups"
            out[d] = Lead("site", d, name=s["name"], website=f"https://{d}", sources=[tag])
    return list(out.values())


# ---- check ---------------------------------------------------------------------------

IGNORED_DOMAINS = {
    "linkedin.com",
    "glassdoor.com",
    "indeed.com",
    "naukri.com",
    "wellfound.com",
    "angel.co",
    "ycombinator.com",
    "workatastartup.com",
    "google.com",
    "youtube.com",
    "youtu.be",
    "twitter.com",
    "x.com",
    "facebook.com",
    "instagram.com",
    "github.com",
    "medium.com",
    "notion.site",
    "notion.so",
    "eeoc.gov",
    "dol.gov",
    "e-verify.gov",
    "greenhouse.io",
    "lever.co",
    "ashbyhq.com",
    "gem.com",
    "keka.com",
    # Hosted hiring systems and job platforms: never a company's own website.
    "workable.com",
    "recruitee.com",
    "smartrecruiters.com",
    "myworkdayjobs.com",
    "teamtailor.com",
    "personio.de",
    "personio.com",
    "breezy.hr",
    "bamboohr.com",
    "jobvite.com",
    "icims.com",
    "zohorecruit.com",
    "zohorecruit.in",
    "zohorecruit.eu",
    "freshteam.com",
    "applytojob.com",
    "jazzhr.com",
    "pinpointhq.com",
    "homerun.co",
    "join.com",
    "rippling.com",
    "darwinbox.in",
    "oraclecloud.com",
    "turbohire.co",
    "ripplehire.com",
    "lobox.com",
    "opentrain.ai",
    "upwork.com",
    "fiverr.com",
    "crunchbase.com",
    "techcrunch.com",
    "forbes.com",
    "bloomberg.com",
    "wikipedia.org",
    "apple.com",
    "microsoft.com",
    "amazon.com",
    "aws.amazon.com",
    "goo.gl",
    "bit.ly",
    "calendly.com",
    "docs.google.com",
    "forms.gle",
    "typeform.com",
    "hn.algolia.com",
    "news.ycombinator.com",
    "gmail.com",
    "outlook.com",
    "levels.fyi",
    "builtin.com",
    "example.com",
    "w3.org",
    "node.js",
    "next.js",
    "vue.js",
    "react.js",
    "three.js",
    "d3.js",
    "socket.io",
}
TLDS = (
    "com|io|ai|co|in|dev|app|org|net|tech|xyz|so|gg|us|uk|de|fr|eu|me|sh|cloud|health|bio"
    "|finance|money|jobs|work|inc|ventures|studio|systems|tools|security|energy|world|one"
)
DOMAIN = re.compile(rf"\b((?:[a-z0-9-]+\.)+(?:{TLDS}))\b(?![.\w-])", re.I)
TWO_PART = {"co.in", "co.uk", "com.au", "com.br", "co.jp", "com.sg", "org.in", "net.in"}


def registrable(host: str) -> str:
    """`careers.acme.co.in` -> `acme.co.in`; `www.acme.com` -> `acme.com`."""
    parts = host.lower().strip(".").split(".")
    keep = 3 if ".".join(parts[-2:]) in TWO_PART else 2
    return ".".join(parts[-keep:])


def _ignored(domain: str) -> bool:
    d = registrable(domain) if domain else ""
    return not d or d in IGNORED_DOMAINS or domain in IGNORED_DOMAINS


def _plain(s: str) -> str:
    return re.sub(r"[^a-z0-9]", "", s.lower())


def related(lead: Lead, domain: str) -> bool:
    """The website's name and the board's slug or company name look like the same company."""
    label = _plain(registrable(domain).split(".")[0])
    names = [_plain(x) for x in (lead.slug, lead.name or "") if x]
    return bool(label) and any(
        n and (label in n or n in label or (len(n) >= 4 and label[:4] == n[:4])) for n in names
    )


def infer_website(text: str, lead: Lead) -> str | None:
    """The most-mentioned domain in the job posts that matches the company's name."""
    counts = Counter(
        registrable(m.group(1)) for m in DOMAIN.finditer(text) if not _ignored(m.group(1))
    )
    for domain, _n in counts.most_common():
        if related(lead, domain):
            return f"https://{domain}"
    return None


PLACEHOLDER_ID = "pending.invalid"

# ---- website guesses -------------------------------------------------------------------
#
# Many leads come with a board and nothing else. A website guessed from the slug or name is
# accepted only when that website links to this exact board (the same proof `check` asks
# of any website). Name similarity alone is never enough: a board called "slice" once
# turned out to be a US pizza chain, not the Indian fintech.

GUESS_TLDS = ("com", "ai", "io", "co", "in", "co.in", "dev", "app")
MAX_GUESSES = 16
GUESS_PAGES = 3  # homepage, then /careers and /jobs (or the first careers link)
# Endings that boards add to a company name: "lenskartcareers" -> "lenskart".
SLUG_ENDINGS = ("careers", "career", "jobs", "hiring", "hq", "team", "official", "inc")
NAME_NOISE = {
    "inc",
    "llc",
    "ltd",
    "limited",
    "pvt",
    "private",
    "gmbh",
    "bv",
    "corp",
    "corporation",
    "co",
    "the",
    "plc",
    "sa",
    "ag",
}


def guess_domains(lead: Lead, name: str | None = None) -> list[str]:
    """Candidate websites for a lead, most likely first: the slug with every TLD, then the
    company name, the slug without endings like "careers", and spelling variants, each with
    the four commonest TLDs."""
    slug = lead.slug.lower()
    words = [w for w in re.findall(r"[a-z0-9]+", (name or lead.name or "").lower())]
    words = [w for w in words if w not in NAME_NOISE]
    bases: list[str] = [slug]
    if words:
        bases += ["".join(words), "-".join(words)]
    trimmed = re.sub(r"[-_]\d+$", "", slug)  # Workable adds "-1", "-3" to repeated names
    bases.append(trimmed)
    for end in SLUG_ENDINGS:
        if trimmed.endswith(end) and len(trimmed) > len(end) + 2:
            bases.append(trimmed[: -len(end)].rstrip("-_."))
    bases += [slug.replace("-", ""), slug.replace("_", "-"), slug.replace(".", "")]
    ok = [
        b for b in dict.fromkeys(bases) if re.fullmatch(r"[a-z0-9](?:[a-z0-9-]{0,40}[a-z0-9])?", b)
    ]
    out = [f"{ok[0]}.{tld}" for tld in GUESS_TLDS] if ok else []
    for base in ok[1:]:
        out += [f"{base}.{tld}" for tld in GUESS_TLDS[:4]]
    return list(dict.fromkeys(out))[:MAX_GUESSES]


class GuessCache:
    """What each guessed website links to, kept between runs (`data/state/guesses.json.gz`)
    so a site is asked once, not once per lead or per run. Entries expire after 60 days."""

    TTL = timedelta(days=60)

    def __init__(self, path: Path | None, now: datetime):
        self.path, self.now = path, now
        self.sites: dict[str, dict] = {}
        if path and path.exists():
            self.sites = json.loads(gzip.decompress(path.read_bytes()))
        self.asked = 0  # sites actually visited this run
        self._lock = threading.Lock()

    def boards(self, client: PoliteClient, domain: str) -> list[str]:
        hit = self.sites.get(domain)
        if hit and self.now - datetime.fromisoformat(hit["at"]) < self.TTL:
            return hit["boards"]
        self.asked += 1
        found = boards_on_site(client, f"https://{domain}", max_pages=GUESS_PAGES)
        boards = sorted(f"{a}:{s.lower()}" for a, s in found)
        with self._lock:
            self.sites[domain] = {"at": self.now.isoformat(timespec="seconds"), "boards": boards}
        return boards

    def save(self) -> None:
        if not self.path:
            return
        self.path.parent.mkdir(parents=True, exist_ok=True)
        with self._lock:
            fresh = {
                d: v
                for d, v in self.sites.items()
                if self.now - datetime.fromisoformat(v["at"]) < self.TTL
            }
        tmp = self.path.with_suffix(".tmp")
        tmp.write_bytes(gzip.compress(json.dumps(fresh, separators=(",", ":")).encode()))
        tmp.replace(self.path)


def guess_website(
    client: PoliteClient, lead: Lead, ats: str, slug: str, name: str | None, cache: GuessCache
) -> str | None:
    """The first guessed domain whose website links to exactly this board, or None."""
    want = f"{ats}:{slug.lower()}"
    for domain in guess_domains(lead, name):
        if want in cache.boards(client, domain):
            return domain
    return None


def board_name(client: PoliteClient, ats: str, slug: str) -> str | None:
    """The company name the ATS gives for a board, when it is cheap to ask (Greenhouse)."""
    if ats != "greenhouse":
        return None
    try:
        resp = client.get(f"https://boards-api.greenhouse.io/v1/boards/{slug}")
        return (resp.json().get("name") or None) if resp.status == 200 else None
    except Exception:
        return None


@dataclass
class CheckResult:
    lead: Lead
    company: Company | None = None
    jobs: list[Job] = field(default_factory=list)  # what its board showed, when it was added


def check_lead(
    client: PoliteClient,
    lead: Lead,
    now: datetime,
    guesses: GuessCache | None = None,
    vouched: bool = False,
) -> CheckResult:
    """`vouched`: a person says this is the company, so a board its website links is taken
    even when the names differ (Ati Motors hires on "atirobotics")."""
    stamp = now.isoformat(timespec="seconds")
    lead.checked_at, lead.tries, lead.note = stamp, lead.tries + 1, None
    ats, slug, linked = lead.ats, lead.slug, False
    if ats == "site":
        site = lead.website or f"https://{slug}"
        if _ignored(domain_of(site)):
            lead.status, lead.note = "no_board", "a hiring system or platform, not a company site"
            return CheckResult(lead)
        found = careers.find(client, site, SUPPORTED, now, lead.name)
        if not found.ats:
            lead.status, lead.note = "no_board", found.note
            return CheckResult(lead)
        ats, slug, linked = found.ats, found.slug, True
        lead.note = f"board {ats}:{slug}"
    # Eightfold is asked by the company's domain, so its probe needs the real one.
    own = registrable(domain_of(lead.website or slug)) if ats == "eightfold" else PLACEHOLDER_ID
    probe = Company(id=own, name=lead.name or slug, ats=ats, ats_slug=slug)  # type: ignore[arg-type]
    res = FETCHERS[ats](client, probe, now, set())
    if res.status in ("not_found", "blocked"):
        # "blocked" (robots.txt) is not "gone": say so, or a rule we read wrongly looks like
        # hundreds of dead boards (it did for Keka).
        lead.status = "gone" if res.status == "not_found" else "blocked"
        return CheckResult(lead)
    if res.status == "error":
        lead.status, lead.note = "error", res.error
        return CheckResult(lead)
    if res.status == "empty":
        lead.status = "empty"
        return CheckResult(lead)
    if ats in SLOW_ATS and not any(region.open_to_india(j) for j in res.jobs):
        lead.status, lead.note = "no_india", f"{len(res.jobs)} jobs, none open to India"
        return CheckResult(lead)
    if _only_catalog(lead) and not for_graduates(res.jobs, now):
        lead.status, lead.note = "no_fit", f"{len(res.jobs)} jobs, none for our readers"
        return CheckResult(lead)
    if ats == "oracle" and not lead.name and not lead.website:
        lead.status, lead.note = "no_name", "nothing says whose board this is"
        return CheckResult(lead)
    if res.company_name and not lead.name:
        probe.name = res.company_name
    if named_agency(probe):
        lead.status, lead.note = "agency", "its name says so"
        return CheckResult(lead)
    if is_agency([j.full_text or j.description or "" for j in res.jobs]):
        lead.status, lead.note = "agency", "most posts are for its clients"
        return CheckResult(lead)
    text = "\n".join(
        f"{j.title}\n{j.full_text or j.description or ''}\n{j.apply_url}" for j in res.jobs
    ).lower()
    on_own_site = lead.ats != "site" or ats in OWN_PAGE
    theirs = on_own_site or board_is_theirs(lead, slug, text, len(res.jobs))
    if not theirs and not vouched:
        lead.status, lead.note = "no_proof", f"links {ats}:{slug}, which looks like another's"
        return CheckResult(lead)
    website = lead.website or infer_website(text, lead)
    guessed = False
    if not website and guesses is not None:
        name = lead.name or res.company_name or board_name(client, ats, slug)
        domain = guess_website(client, lead, ats, slug, name, guesses)
        if domain:
            website, linked, guessed = f"https://{domain}", True, True
            lead.name = lead.name or name
    if not website:
        return _board_only(client, lead, ats, slug, res, now)
    domain = registrable(domain_of(website))
    if not related(lead, domain) and not linked:
        lead.status, lead.note = "no_proof", f"{domain} does not match the board name"
        return CheckResult(lead)
    if not linked:
        on_site = boards_on_site(client, f"https://{domain}")
        linked = any(a == ats and s.lower() == slug.lower() for a, s in on_site)
    exact = bool(lead.website) and _plain(registrable(domain).split(".")[0]) == _plain(slug)
    if not linked and domain not in text and not exact:
        lead.status, lead.note = "no_proof", f"jobs never mention {domain}"
        return CheckResult(lead)
    lead.status = "added"
    how = "guessed, verified" if guessed else "verified" if linked else "not verified yet"
    lead.note = f"{domain} ({how}, {len(res.jobs)} jobs)"
    company = Company(
        id=domain,
        name=lead.name or res.company_name or _title(slug),
        website=f"https://{domain}",  # type: ignore[arg-type]
        ats=ats,  # type: ignore[arg-type]
        ats_slug=slug,
        ats_linked=linked,
        careers_url=f"https://{slug}" if ats in OWN_PAGE else None,  # type: ignore[arg-type]
        sources=[*lead.sources, "discovered"],
        first_seen_at=now,
    )
    return CheckResult(lead, company, res.jobs)


# What the site is for: software, data and AI, product work, and Founder's Office.
GRADUATE_ROLES = TECH | {"founders_office", "product_manager", "product_analyst", "data_analyst"}
GRADUATE_ROLES |= {"generalist"}
PAST_ENTRY = {"senior", "staff", "director"}


def _only_catalog(lead: Lead) -> bool:
    """No other source names this board, so the stricter test for bulk lists applies."""
    return CATALOG_SOURCE in lead.sources and set(lead.sources) <= {CATALOG_SOURCE, "india:catalog"}


def for_graduates(jobs: list[Job], now: datetime) -> bool:
    """Has it a recent job for India, in one of these roles, that is not a senior one? The
    catalogs list thousands of employers, most of them hospitals, hotels and factories."""
    rules, since = load_rules(), now - INDIA_RECENT
    return any(
        j.level not in PAST_ENTRY
        and (j.posted_at or now) >= since
        and region.open_to_india(j)
        and GRADUATE_ROLES & set(title_keys(j.title, rules))
        for j in jobs
    )


def same_board(jobs: list[Job], others: list[set[str]]) -> bool:
    """These jobs are mostly ones another site of the same Oracle server already lists."""
    ids = {j.id.rsplit(":", 1)[1] for j in jobs}
    return any(seen and 2 * len(ids & seen) >= min(len(ids), len(seen)) for seen in others)


def board_only_id(ats: str, slug: str) -> str:
    """Company id for a board with no known website, e.g. "acme.greenhouse" (not a domain:
    no real top-level domain is named after a hiring system)."""
    return f"{re.sub(r'[^a-z0-9.-]+', '-', slug.lower()).strip('.-')}.{ats}"


def _board_only(
    client: PoliteClient, lead: Lead, ats: str, slug: str, res, now: datetime
) -> CheckResult:
    """A board on a hiring system with no website found for it. It is the company's own
    board, so it is kept, as "not verified yet", but only when it has a job in India (or
    remote and open to India): boards nobody here would see are not worth a request every
    12 hours."""
    india = sum(region.open_to_india(j) for j in res.jobs)
    if not india:
        lead.status = "no_website"
        return CheckResult(lead)
    lead.status = "added"
    lead.note = f"no website (not verified yet, {len(res.jobs)} jobs, {india} for India)"
    company = Company(
        id=board_only_id(ats, slug),
        name=lead.name or res.company_name or board_name(client, ats, slug) or _title(slug),
        ats=ats,  # type: ignore[arg-type]
        ats_slug=slug,
        sources=[*lead.sources, "discovered", "no-website"],
        first_seen_at=now,
    )
    return CheckResult(lead, company, res.jobs)


def board_is_theirs(lead: Lead, slug: str, text: str, jobs: int) -> bool:
    """A website can link someone else's board: a customer's, a partner's, a demo. A board
    found on a website counts when its name is like the company's or the website's, or when
    its posts name the company or its website. `text`: the posts, in lower case."""
    board, label = _plain(slug), _plain(registrable(lead.slug).split(".")[0])
    for name in (label, _plain(lead.name or "")):
        if name and board and (name in board or board in name or name[:4] == board[:4]):
            return True
    if registrable(lead.slug) in text:
        return True
    name = (lead.name or "").lower()
    if len(name) < 4:
        return False
    return len(re.findall(rf"\b{re.escape(name)}\b", text)) >= max(1, jobs / 2)


def _title(slug: str) -> str:
    return " ".join(w.capitalize() for w in re.split(r"[-_.]+", slug) if w)


def _readable_now(lead: Lead) -> bool:
    """Its website uses a hiring system we could not read then ("uses gem:acme") and can now."""
    names = (lead.note or "").removeprefix("uses ") if (lead.note or "")[:5] == "uses " else ""
    return any(x.split(":")[0] in SUPPORTED for x in names.split(", ") if x)


def due(lead: Lead, now: datetime) -> bool:
    if lead.status == "pending":
        return True
    wait = RECHECK.get(lead.status)
    if wait is None or not lead.checked_at:
        return False
    if lead.status == "error" and lead.tries >= MAX_TRIES:
        return False
    return now - datetime.fromisoformat(lead.checked_at) >= wait


INDIA_SOURCES = ("curated", "yc-india", "workable-feed")
INDIA_ATS = ("keka", "kula", "zoho_recruit", "freshteam")  # hiring systems used mostly in India
INDIA_NAME = re.compile(r"india|bharat|\.in$|bengaluru|bangalore|hyderabad|mumbai", re.I)


def _india(lead: Lead) -> bool:
    return (
        lead.ats in INDIA_ATS
        or any(s in INDIA_SOURCES or s.startswith("india:") for s in lead.sources)
        or bool(INDIA_NAME.search(lead.slug))
        or registrable(domain_of(lead.website or "")).endswith(".in")
    )


def _priority(lead: Lead) -> tuple[int, str]:
    """India first (a source that says so, then its hiring systems and names), then leads with
    a known website, then founder posts, then the rest."""
    if any(s in INDIA_SOURCES or s.startswith("india:") for s in lead.sources):
        return (0, lead.key)
    if _india(lead):
        return (1, lead.key)
    hn = any(s.startswith("hn:") for s in lead.sources)
    return (2 if lead.website else 3 if hn else 4, lead.key)


@dataclass
class CheckReport:
    checked: int = 0
    statuses: Counter[str] = field(default_factory=Counter)
    verified: int = 0
    unverified: int = 0
    guessed: int = 0  # verified companies whose website came from a guess
    sites_asked: int = 0  # guessed websites visited this run (the rest came from the cache)
    remaining: int = 0
    tagged: int = 0  # listed companies newly marked as YC companies
    india: list[str] = field(default_factory=list)  # added boards: their recent India jobs
    by_ats: Counter[str] = field(default_factory=Counter)  # companies added, by system
    lists: list[str] = field(default_factory=list)  # plain job lists accepted, for a hand check
    unread: list[str] = field(default_factory=list)  # boards on systems we cannot read
    why_none: Counter[str] = field(default_factory=Counter)  # websites with no board: why
    results: dict[str, Counter[str]] = field(default_factory=dict)  # by system, then result
    examples: dict[str, list[str]] = field(default_factory=dict)  # "keka empty" -> a few slugs


class Throttle:
    """Stop asking a hiring system that keeps answering 429 (Workable does, for minutes at a
    time). Its remaining leads stay as they are for the next run, instead of every worker
    waiting out its cooldown."""

    LIMIT = 3  # this many 429s in a row

    def __init__(self) -> None:
        self._row: Counter[str] = Counter()
        self._lock = threading.Lock()

    def stopped(self, ats: str) -> bool:
        return self._row[ats] >= self.LIMIT

    def saw(self, lead: Lead) -> None:
        with self._lock:
            if self.stopped(lead.ats):
                return
            limited = lead.status == "error" and "HTTP 429" in (lead.note or "")
            self._row[lead.ats] = self._row[lead.ats] + 1 if limited else 0


def _listed_there(
    client: PoliteClient,
    company: Company,
    jobs: list[Job],
    servers: dict[str, list[set[str]]],
    unread: dict[str, list[str]],
) -> bool:
    """Is this Oracle site a second door to jobs we already list? The sites listed before this
    run are read once (one page of ids each) to compare."""
    host = _oracle_host(company.ats_slug or "")
    for slug in unread.pop(host, []):
        ids = oracle.first_ids(client, slug)
        if ids is None:
            return True  # cannot tell now: better one job list too few than two copies of it
        servers.setdefault(host, []).append(ids)
    return same_board(jobs, servers.get(host, []))


SAVE_EVERY = 200


def recent_india(jobs: list[Job], now: datetime) -> int:
    """Jobs the site would show: open to India, and from the last 30 days or with no date."""
    since = now - INDIA_RECENT
    return sum(region.open_to_india(j) and (j.posted_at or now) >= since for j in jobs)


def _review_lines(company: Company, jobs: list[Job]) -> list[str]:
    """What was read from a plain job list, short enough to check by eye in the log."""
    rows = [f"{company.name} | https://{company.ats_slug} | {len(jobs)} jobs"]
    for j in jobs[:5]:
        words = " ".join((j.full_text or j.description or "").split())[:140]
        rows.append(f"    {j.title} | {', '.join(j.locations) or '-'} | {j.apply_url} | {words}")
    return rows


def _say(line: str) -> None:
    print(line, flush=True)  # flush: CI logs should show progress as it happens


def run_check(
    client: PoliteClient,
    leads_path: Path,
    companies_path: Path,
    now: datetime,
    limit: int = 300,
    workers: int = 16,
    save_every: int = SAVE_EVERY,
    progress: Callable[[str], None] | None = _say,
    guesses_path: Path | None = None,
    guess: bool = True,
    only: str | None = None,
    source: str | None = None,
) -> CheckReport:
    """Check up to `limit` due leads. Work is saved every `save_every` checks, so a run
    that is stopped (for example by a CI time limit) keeps what it already checked.
    `guess`: try website guesses for leads with no website (results cached in
    `guesses_path`). `only`: leads of this one system.
    `source`: leads whose source starts with this ("yc")."""
    leads = load_leads(leads_path)
    guesses = GuessCache(guesses_path, now) if guess else None
    companies = load_companies(companies_path)
    have_ids = {c.id for c in companies}
    have_boards = {(c.ats, (c.ats_slug or "").lower()) for c in companies}
    by_board = {(c.ats, (c.ats_slug or "").lower()): c for c in companies}
    # names of companies listed under a website: a board with no website for one of them
    # is that company's, not a new one
    have_names = {
        _plain(c.name) for c in companies if c.id != board_only_id(c.ats, c.ats_slug or "")
    }
    # Job ids already listed from each Oracle server, and the listed sites not read yet
    servers: dict[str, list[set[str]]] = {}
    unread: dict[str, list[str]] = {}
    for c in companies:
        if c.ats == "oracle" and c.ats_slug:
            unread.setdefault(_oracle_host(c.ats_slug), []).append(c.ats_slug)
    tagged = tag_yc(companies, list(leads.values()))
    for lead in leads.values():
        if lead.status == "no_board" and _readable_now(lead):
            lead.status = "pending"
    todo = []
    for lead in sorted(leads.values(), key=_priority):
        if not due(lead, now) or (only and lead.ats != only):
            continue
        if source and not any(s.removeprefix("india:").startswith(source) for s in lead.sources):
            continue
        if (lead.ats, lead.slug.lower()) in have_boards or (
            lead.ats == "site" and lead.slug in have_ids
        ):
            lead.status = "known"
            continue
        todo.append(lead)
    batch, report = todo[:limit], CheckReport(remaining=max(0, len(todo) - limit))
    added: list[Company] = []
    # How many of `added` are already in companies.yaml; -1: known companies changed.
    saved_added = -1 if tagged else 0
    step = max(1, save_every)
    throttle = Throttle()

    def check(lead: Lead) -> CheckResult | None:
        if throttle.stopped(lead.ats):
            return None
        vouched = "curated" in lead.sources  # our own list names the company and its website
        result = check_lead(client, replace(lead), now, guesses, vouched)
        throttle.saw(result.lead)
        return result

    with ThreadPoolExecutor(max_workers=workers) as pool:
        # Results are taken as they finish, so one slow website never holds up the others;
        # every `save_every` finished checks the work so far is saved.
        # Each check works on a copy; the copy replaces the lead only once its result is
        # taken here, so a save never holds a lead marked "added" without its company.
        futures = [pool.submit(check, lead) for lead in batch]
        done = as_completed(futures)
        for start in range(0, len(batch), step):
            chunk = batch[start : start + step]
            for r in (next(done).result() for _ in chunk):
                if r is None:
                    report.statuses["put off (throttled)"] += 1
                    continue
                leads[r.lead.key] = r.lead
                c = r.company
                if c and (
                    c.id in have_ids
                    or (c.ats, (c.ats_slug or "").lower()) in have_boards
                    or (c.ats == "oracle" and _listed_there(client, c, r.jobs, servers, unread))
                    # a board with no website, for a company we already list under its site
                    or (
                        c.id == board_only_id(c.ats, c.ats_slug or "")
                        and _plain(c.name) in have_names
                    )
                ):
                    r.lead.status, r.company = "known", None
                    old = by_board.get((c.ats, (c.ats_slug or "").lower()))
                    tags = _yc_tags(r.lead)
                    if old and tags and _add_tags(old, tags):
                        tagged, saved_added = tagged + 1, -1
                elif c:
                    if c.id != board_only_id(c.ats, c.ats_slug or ""):
                        have_names.add(_plain(c.name))
                    have_ids.add(c.id)
                    if c.ats == "oracle":
                        ids = {j.id.rsplit(":", 1)[1] for j in r.jobs}
                        host = _oracle_host(c.ats_slug or "")
                        servers.setdefault(host, []).append(ids)
                    have_boards.add((c.ats, (c.ats_slug or "").lower()))
                    added.append(c)
                    if c.ats == "careers_list":
                        report.lists += _review_lines(c, r.jobs)
                    report.verified += c.ats_linked
                    report.unverified += not c.ats_linked
                    report.guessed += "guessed" in (r.lead.note or "")
                    report.by_ats[c.ats] += 1
                    report.india.append(f"{c.ats}:{c.ats_slug} {recent_india(r.jobs, now)}")
                report.statuses[r.lead.status] += 1
                if r.lead.status == "no_board" and r.lead.note:
                    uses = r.lead.note.removeprefix("uses ")
                    if uses != r.lead.note:
                        report.unread += uses.split(", ")
                    for why in uses.split(", ") if uses != r.lead.note else [uses]:
                        report.why_none[why.split(":")[0]] += 1
                report.results.setdefault(r.lead.ats, Counter())[r.lead.status] += 1
                seen = report.examples.setdefault(f"{r.lead.ats} {r.lead.status}", [])
                if len(seen) < 5:
                    seen.append(r.lead.slug + (f" ({r.lead.note})" if r.lead.note else ""))
            report.checked += len(chunk)
            saved_added = _save(leads, leads_path, companies, added, companies_path, saved_added)
            if guesses:
                guesses.save()
            if progress:
                counts = ", ".join(f"{k} {v}" for k, v in report.statuses.most_common())
                progress(
                    f"  checked {report.checked}/{len(batch)}, added {len(added)} so far ({counts})"
                )
    _save(leads, leads_path, companies, added, companies_path, saved_added)
    report.tagged = tagged
    if guesses:
        guesses.save()
        report.sites_asked = guesses.asked
    return report


def _save(
    leads: dict[str, Lead],
    leads_path: Path,
    companies: list[Company],
    added: list[Company],
    companies_path: Path,
    saved_added: int,
) -> int:
    """Write companies (only when they changed since the last save) and leads.
    Companies go first: a lead marked "added" must never outlive its missing company."""
    if len(added) != saved_added:
        save_companies(companies + added, companies_path)
    save_leads(leads, leads_path)
    return len(added)
