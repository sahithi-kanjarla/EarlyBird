"""Company discovery: collect job boards worth checking, then check them one batch at a time.

1. `discover` gathers leads (a hiring system + a company slug) from public lists into
   `data/state/leads.json.gz`. Leads are never shown to users.
   - career-ops employer registry (CC BY 4.0, credited in THIRD_PARTY.md)
   - Common Crawl's URL index: board pages seen on the open web
   - Hacker News "Ask HN: Who is hiring?" threads: founders posting their own jobs
2. `check` decides a batch of due leads:
   - fetch the board; gone and empty boards are set aside (empty ones are retried later)
   - find the company's website: from the source, or the domain the job posts name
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
import zlib
from collections import Counter
from collections.abc import Callable
from concurrent.futures import ThreadPoolExecutor
from dataclasses import asdict, dataclass, field
from datetime import datetime, timedelta
from pathlib import Path

from pipeline.companies import SUPPORTED, load_companies, save_companies
from pipeline.fetchers import FETCHERS
from pipeline.http import PoliteClient
from pipeline.links import NOT_SLUGS, boards_in, boards_on_site, domain_of, find_board
from pipeline.models import Company

# ---- leads ------------------------------------------------------------------------


@dataclass
class Lead:
    ats: str  # a supported ATS, or "site" for a company website with no board yet
    slug: str  # board slug, or the website domain for "site" leads
    name: str | None = None
    website: str | None = None
    sources: list[str] = field(default_factory=list)
    found_at: str = ""
    status: str = "pending"  # pending|added|known|gone|empty|no_board|no_website|no_proof|error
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
}
MAX_TRIES = 3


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
        old.name = old.name or lead.name
        if lead.website and not old.website:
            old.website = lead.website
            if old.status in ("no_website", "no_proof"):
                old.status = "pending"
    return added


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


def registry_leads(client: PoliteClient) -> list[Lead]:
    """Boards from the career-ops employer registry (CC BY 4.0). Retired rows skipped."""
    out = []
    for ats in ("greenhouse", "lever", "ashby", "keka"):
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


# ---- source: Common Crawl URL index --------------------------------------------------

CC_INFO = "https://index.commoncrawl.org/collinfo.json"
CC_BASE = "https://data.commoncrawl.org/cc-index/collections/{id}/indexes/"
# SURT key prefixes of board pages, and how to read the slug out of a key.
CC_PREFIXES: list[tuple[str, str, str]] = [
    ("greenhouse", "io,greenhouse,job-boards)/", "path"),
    ("greenhouse", "io,greenhouse,boards)/", "path"),
    ("greenhouse", "io,greenhouse,eu,job-boards)/", "path"),
    ("ashby", "com,ashbyhq,jobs)/", "path"),
    ("keka", "com,keka,", "host"),
]


def _cc_slug(key: str, prefix: str, mode: str) -> str | None:
    rest = key[len(prefix) :]
    if mode == "path":
        slug = re.split(r"[/?#]", rest, maxsplit=1)[0]
    else:  # subdomain: "com,keka,acme)/careers/..."
        host, _, path = rest.partition(")")
        if "," in host or not path.startswith("/careers"):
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


def commoncrawl_leads(client: PoliteClient, collection: str | None = None) -> list[Lead]:
    cc = CommonCrawl(client, collection)
    found: dict[tuple[str, str], None] = {}
    for ats, prefix, mode in CC_PREFIXES:
        for key in cc.keys(prefix):
            slug = _cc_slug(key, prefix, mode)
            if slug:
                found[(ats, slug)] = None
    tag = f"commoncrawl:{cc.collection}"
    return [Lead(ats=a, slug=s, sources=[tag]) for a, s in found]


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
    "keka.com",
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


@dataclass
class CheckResult:
    lead: Lead
    company: Company | None = None


def check_lead(client: PoliteClient, lead: Lead, now: datetime) -> CheckResult:
    stamp = now.isoformat(timespec="seconds")
    lead.checked_at, lead.tries, lead.note = stamp, lead.tries + 1, None
    ats, slug, linked = lead.ats, lead.slug, False
    if ats == "site":
        board = find_board(client, lead.website or f"https://{slug}")
        if not board or board[0] not in SUPPORTED:
            lead.status = "no_board"
            return CheckResult(lead)
        (ats, slug), linked = board, True
        lead.note = f"board {ats}:{slug}"
    probe = Company(id=PLACEHOLDER_ID, name=lead.name or slug, ats=ats, ats_slug=slug)  # type: ignore[arg-type]
    res = FETCHERS[ats](client, probe, now, set())
    if res.status in ("not_found", "blocked"):
        lead.status = "gone"
        return CheckResult(lead)
    if res.status == "error":
        lead.status, lead.note = "error", res.error
        return CheckResult(lead)
    if res.status == "empty":
        lead.status = "empty"
        return CheckResult(lead)
    text = "\n".join(f"{j.title}\n{j.description or ''}\n{j.apply_url}" for j in res.jobs).lower()
    website = lead.website or infer_website(text, lead)
    if not website:
        lead.status = "no_website"
        return CheckResult(lead)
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
    lead.note = f"{domain} ({'verified' if linked else 'not verified yet'}, {len(res.jobs)} jobs)"
    company = Company(
        id=domain,
        name=lead.name or _title(slug),
        website=f"https://{domain}",  # type: ignore[arg-type]
        ats=ats,  # type: ignore[arg-type]
        ats_slug=slug,
        ats_linked=linked,
        sources=[*lead.sources, "discovered"],
        first_seen_at=now,
    )
    return CheckResult(lead, company)


def _title(slug: str) -> str:
    return " ".join(w.capitalize() for w in re.split(r"[-_.]+", slug) if w)


def due(lead: Lead, now: datetime) -> bool:
    if lead.status == "pending":
        return True
    wait = RECHECK.get(lead.status)
    if wait is None or not lead.checked_at:
        return False
    if lead.status == "error" and lead.tries >= MAX_TRIES:
        return False
    return now - datetime.fromisoformat(lead.checked_at) >= wait


def _priority(lead: Lead) -> tuple[int, str]:
    """Leads with a known website first, then founder posts, then the rest."""
    hn = any(s.startswith("hn:") for s in lead.sources)
    return (0 if lead.website else 1 if hn else 2, lead.key)


@dataclass
class CheckReport:
    checked: int = 0
    statuses: Counter[str] = field(default_factory=Counter)
    verified: int = 0
    unverified: int = 0
    remaining: int = 0


SAVE_EVERY = 200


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
) -> CheckReport:
    """Check up to `limit` due leads. Work is saved every `save_every` checks, so a run
    that is stopped (for example by a CI time limit) keeps what it already checked."""
    leads = load_leads(leads_path)
    companies = load_companies(companies_path)
    have_ids = {c.id for c in companies}
    have_boards = {(c.ats, (c.ats_slug or "").lower()) for c in companies}
    todo = []
    for lead in sorted(leads.values(), key=_priority):
        if not due(lead, now):
            continue
        if (lead.ats, lead.slug.lower()) in have_boards or (
            lead.ats == "site" and lead.slug in have_ids
        ):
            lead.status = "known"
            continue
        todo.append(lead)
    batch, report = todo[:limit], CheckReport(remaining=max(0, len(todo) - limit))
    added: list[Company] = []
    saved_added = -1  # how many of `added` are already in companies.yaml
    step = max(1, save_every)
    with ThreadPoolExecutor(max_workers=workers) as pool:
        for start in range(0, len(batch), step):
            chunk = batch[start : start + step]
            for r in pool.map(lambda lead: check_lead(client, lead, now), chunk):
                c = r.company
                if c and (c.id in have_ids or (c.ats, (c.ats_slug or "").lower()) in have_boards):
                    r.lead.status, r.company = "known", None
                elif c:
                    have_ids.add(c.id)
                    have_boards.add((c.ats, (c.ats_slug or "").lower()))
                    added.append(c)
                    report.verified += c.ats_linked
                    report.unverified += not c.ats_linked
                report.statuses[r.lead.status] += 1
            report.checked += len(chunk)
            saved_added = _save(leads, leads_path, companies, added, companies_path, saved_added)
            if progress:
                progress(f"  checked {report.checked}/{len(batch)}, added {len(added)} so far")
    _save(leads, leads_path, companies, added, companies_path, saved_added)
    return report


def _save(
    leads: dict[str, Lead],
    leads_path: Path,
    companies: list[Company],
    added: list[Company],
    companies_path: Path,
    saved_added: int,
) -> int:
    """Write companies (only when new ones arrived since the last save) and leads.
    Companies go first: a lead marked "added" must never outlive its missing company."""
    if added and len(added) != saved_added:
        save_companies(companies + added, companies_path)
    save_leads(leads, leads_path)
    return len(added)
