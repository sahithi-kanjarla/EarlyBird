"""Company logos: each company's own site icon, small, in `data/logos.json`.

The hiring systems' public job data has no logo, so the icon comes from the company's
website: the home page's `apple-touch-icon` or `icon` links, then the two usual file
names. robots.txt is respected on the site and on whatever host serves the icon. No logo
service is used, here or in the browser.

Icons become 96 px WebP (about 1-3 KB). A company is asked again after `REFRESH`, and one
without a usable icon after `RETRY`. The web build turns the file into one small image per
company plus an index (web/vite.config.ts), so a page loads only the logos it shows.
"""

from __future__ import annotations

import base64
import hashlib
import io
import json
import re
from collections import Counter
from concurrent.futures import ThreadPoolExecutor
from dataclasses import dataclass, field
from datetime import datetime, timedelta
from pathlib import Path
from urllib.parse import urljoin, urlparse

from PIL import Image, UnidentifiedImageError
from pydantic import BaseModel, Field

from pipeline.http import PoliteClient

SIZE = 96  # shown at up to 48 px, so sharp on phone screens
MIN_SIZE = 32  # smaller icons look blurred
MAX_BYTES = 400_000
SVG_MAX = 8_000
REFRESH = timedelta(days=60)
RETRY = timedelta(days=14)
SHARED = 3  # the same picture on this many sites is a website builder's default icon
HOSTED = re.compile(
    r"(?:keka\.com|recruitee\.com|freshteam\.com|zohorecruit\.(?:com|in|eu)|workable\.com|"
    r"greenhouse\.io|lever\.co|ashbyhq\.com|notion\.site|github\.io|"
    # Ids like "acme.greenhouse": a job board whose company website is not known.
    r"\.(?:greenhouse|lever|ashby|keka|workable|recruitee|freshteam|zoho_recruit|zoho|"
    r"kula|oracle|teamtailor))$"
)


class Logo(BaseModel):
    name: str
    type: str  # "webp" or "svg"
    data: str  # base64
    at: datetime


class LogoFile(BaseModel):
    generated_at: datetime
    logos: dict[str, Logo] = Field(default_factory=dict)
    missing: dict[str, datetime] = Field(default_factory=dict)  # domain -> last tried


@dataclass
class Target:
    domain: str
    name: str
    website: str


@dataclass
class Report:
    asked: int = 0
    found: int = 0
    left: int = 0
    why: Counter[str] = field(default_factory=Counter)


# ---------- finding the icon ----------

_LINK = re.compile(r"<link\s[^>]*>", re.I)
_ATTR = re.compile(r"""([\w-]+)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))""")


def icon_links(page: str, base: str) -> list[str]:
    """Icon addresses in a page, best first: touch icons (big, square), then large ones."""
    found: list[tuple[int, str]] = []
    for tag in _LINK.findall(page[:500_000]):
        attrs = {k.lower(): a or b or c for k, a, b, c in _ATTR.findall(tag)}
        rel, href = attrs.get("rel", "").lower(), attrs.get("href", "")
        if "icon" not in rel or "mask" in rel or not href or href.startswith("data:"):
            continue
        m = re.search(r"(\d+)x\d+", attrs.get("sizes", ""))
        size = int(m.group(1)) if m else 0
        svg = "svg" in attrs.get("type", "") or href.split("?")[0].endswith(".svg")
        if "apple-touch" in rel:
            points = 1000 + min(size, 512)
        elif svg:
            points = 900
        else:
            points = min(size, 512)
        found.append((points, urljoin(base, href.replace("&amp;", "&"))))
    found.sort(key=lambda x: -x[0])
    return list(dict.fromkeys(u for _p, u in found))


# ---------- making it small ----------


def _visible(img: Image.Image) -> tuple[float, float]:
    """(share of the picture that is not transparent, average brightness of that part)."""
    raw = img.resize((24, 24)).tobytes()
    pixels = [p for i in range(0, len(raw), 4) if (p := raw[i : i + 4])[3] > 40]
    if not pixels:
        return 0.0, 0.0
    light = sum(0.299 * r + 0.587 * g + 0.114 * b for r, g, b, _a in pixels) / len(pixels)
    return len(pixels) / (24 * 24), light


def shrink(raw: bytes) -> bytes | None:
    """A 96 px square WebP, or None when the picture is unreadable, tiny or empty."""
    try:
        img = Image.open(io.BytesIO(raw))
        if img.width * img.height > 16_000_000:
            return None
        if img.format == "ICO":
            img.size = max(img.info.get("sizes", {img.size}))  # the largest one inside
        img = img.convert("RGBA")
    except (UnidentifiedImageError, OSError, ValueError, SyntaxError, Image.DecompressionBombError):
        return None
    if min(img.size) < MIN_SIZE or max(img.size) > 3 * min(img.size):
        return None
    share, light = _visible(img)
    if share < 0.03:
        return None
    side = max(img.size)
    # A white mark on a clear background would vanish on our white page: put it on black.
    back = (24, 24, 27, 255) if share < 0.9 and light > 225 else (255, 255, 255, 0)
    square = Image.new("RGBA", (side, side), back)
    square.alpha_composite(img, ((side - img.width) // 2, (side - img.height) // 2))
    if side > SIZE:
        square = square.resize((SIZE, SIZE), Image.Resampling.LANCZOS)
    out = io.BytesIO()
    square.save(out, "WEBP", quality=82, method=6)
    return out.getvalue()


def small_svg(raw: bytes) -> bytes | None:
    """A small, self-contained SVG as it is (the page shows it as an <img>, where scripts
    and outside files never load). One that changes with dark mode could turn white on our
    white page, so it is left out."""
    text = raw.decode("utf-8", "ignore")
    bad = re.search(r"prefers-color-scheme|<script|<foreignObject|<text\b", text, re.I)
    if len(raw) > SVG_MAX or "<svg" not in text or bad:
        return None
    return raw if re.search(r"\sviewBox=", text) else None


def fetch_logo(client: PoliteClient, t: Target) -> tuple[tuple[str, bytes] | None, str]:
    """((type, bytes), "") or (None, why not)."""
    try:
        page = client.get(t.website, quick=True, cache=False)
    except Exception as e:  # noqa: BLE001 - blocked by robots.txt, dead or too slow
        return None, type(e).__name__
    if page.status != 200:
        return None, f"site answered HTTP {page.status}"
    root = f"{urlparse(page.url).scheme}://{urlparse(page.url).netloc}"
    links = icon_links(page.text, page.url)
    for url in [*links[:3], f"{root}/apple-touch-icon.png", f"{root}/favicon.ico"]:
        try:
            r = client.get(url, quick=True, cache=False)
        except Exception:  # noqa: BLE001
            continue
        if r.status != 200 or not r.content or len(r.content) > MAX_BYTES:
            continue
        if "svg" in r.headers.get("content-type", "") or url.split("?")[0].endswith(".svg"):
            if svg := small_svg(r.content):
                return ("svg", svg), ""
        elif img := shrink(r.content):
            return ("webp", img), ""
    return None, "no usable icon"


# ---------- the run ----------


def load(path: Path, now: datetime) -> LogoFile:
    if not path.exists():
        return LogoFile(generated_at=now)
    return LogoFile.model_validate_json(path.read_text(encoding="utf-8"))


def due(targets: list[Target], have: LogoFile, now: datetime) -> list[Target]:
    """Companies to ask now, those without any logo first, in the order given."""
    new, old = [], []
    for t in {t.domain: t for t in reversed(targets)}.values():
        if HOSTED.search(t.domain):
            continue
        logo, tried = have.logos.get(t.domain), have.missing.get(t.domain)
        if logo:
            if now - logo.at > REFRESH:
                old.append(t)
        elif not tried or now - tried > RETRY:
            new.append(t)
    return new[::-1] + old


def drop_default_icons(have: LogoFile, now: datetime) -> int:
    """A picture shared by several companies is a site builder's icon, not a logo."""
    prints = {d: hashlib.sha1(x.data.encode()).hexdigest() for d, x in have.logos.items()}
    # One group's own sites (acme.com, acme.in) may share a logo: count different names.
    names: dict[str, set[str]] = {}
    for d, p in prints.items():
        names.setdefault(p, set()).add(d.split(".")[0])
    shared = [d for d, p in prints.items() if len(names[p]) >= SHARED]
    for d in shared:
        del have.logos[d]
        have.missing[d] = now
    return len(shared)


def run(
    client: PoliteClient,
    targets: list[Target],
    have: LogoFile,
    now: datetime,
    limit: int = 300,
    workers: int = 8,
) -> Report:
    report = Report()
    todo = due(targets, have, now)
    report.left = max(0, len(todo) - limit)
    todo = todo[:limit]
    with ThreadPoolExecutor(workers) as pool:
        for t, (got, why) in zip(
            todo, pool.map(lambda t: fetch_logo(client, t), todo), strict=True
        ):
            report.asked += 1
            if got:
                data = base64.b64encode(got[1]).decode()
                have.logos[t.domain] = Logo(name=t.name, type=got[0], data=data, at=now)
                have.missing.pop(t.domain, None)
                report.found += 1
            else:
                report.why[why] += 1
                if t.domain in have.logos:  # keep the old one, ask again later
                    have.logos[t.domain].at = now
                else:
                    have.missing[t.domain] = now
    if n := drop_default_icons(have, now):
        report.why["a site builder's default icon"] += n
        report.found -= n
    have.generated_at = now
    return report


def save(path: Path, have: LogoFile) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    tmp = path.with_suffix(".tmp")
    tmp.write_text(have.model_dump_json(), encoding="utf-8")
    tmp.replace(path)


def targets_from(
    feed: dict, startups: list[dict], posts: list[dict], companies: list
) -> list[Target]:
    """Who needs a logo: companies in the jobs feed, then hiring posts, then startups."""
    out = [
        Target(cid, c["name"], c.get("website") or f"https://{cid}")
        for cid, c in feed.get("companies", {}).items()
    ]
    plain = lambda s: re.sub(r"[^a-z0-9]", "", s.lower())  # noqa: E731
    by_name = {plain(c.name): c for c in companies}
    for p in posts:
        c = by_name.get(plain(p.get("company") or ""))
        if c:
            out.append(Target(c.id, c.name, str(c.website or f"https://{c.id}")))
    out += [
        Target(s["id"], s["name"], s["website"])
        for s in startups
        if s.get("website") and "." in s["id"]
    ]
    return out


def read_json(path: Path, key: str) -> list[dict]:
    return json.loads(path.read_text(encoding="utf-8")).get(key, []) if path.exists() else []
