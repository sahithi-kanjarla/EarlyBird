"""A polite HTTP client shared by every fetcher.

- One honest User-Agent (`JobScoop/<version>`).
- robots.txt is checked once per host and respected.
- At most one request per `min_interval` seconds per host (Lever asks for 1 s).
- Retries on timeouts, 429 and 5xx, with exponential backoff and `Retry-After`.
- ETag cache on disk: unchanged responses come back as 304 and are served from cache.
"""

from __future__ import annotations

import hashlib
import json
import threading
import time
from collections import Counter
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any
from urllib.parse import urlparse

import httpx

from pipeline.robots import Rules

DEFAULT_INTERVAL = 0.25
HOST_INTERVALS = {
    "api.lever.co": 1.0,
    "api.eu.lever.co": 1.0,
    "keka.com": 0.5,
    "recruitee.com": 0.5,
    "teamtailor.com": 0.5,
    "freshteam.com": 0.5,  # one request per job page
    "careers.kula.ai": 1.0,  # one page of about 0.5 MB per company
    # Zoho Recruit careers pages are about 1.7 MB each
    "zohorecruit.com": 1.0,
    "zohorecruit.in": 1.0,
    "zohorecruit.eu": 1.0,
    # Workable throttles hard (429 for minutes) when a client asks too fast, above all for
    # slugs that do not exist, so it gets the slowest pace.
    "apply.workable.com": 2.0,
}
# After a 429, every request to these hosts waits this long (seconds), not just the one
# that got it: Workable keeps throttling for minutes when asked again too soon.
HOST_COOLDOWN = {"apply.workable.com": 60.0}
# When this many requests in a row to such a host end in 429 after all their retries, stop
# asking it: the rest of the run gets a 429 at once. One refused request takes minutes, so
# hundreds of them would hold up every other board and annoy the host.
GIVE_UP_AFTER = 3
# Hosts that are one service behind many subdomains share one pacing slot.
SHARED_HOSTS = (
    ".keka.com",
    ".recruitee.com",
    ".teamtailor.com",
    ".freshteam.com",
    ".zohorecruit.com",
    ".zohorecruit.in",
    ".zohorecruit.eu",
)
# Data hosts whose robots.txt says "Disallow: /" for crawlers but, in its own comments,
# invites downloads and API use: "of course you are welcome to download our data via
# https" (data.commoncrawl.org) and "doesn't mean that you should not talk to the CDX
# API" (index.commoncrawl.org). We only read their published index files.
ROBOTS_DATA_HOSTS = {"data.commoncrawl.org", "index.commoncrawl.org"}
RETRY_STATUS = {429, 500, 502, 503, 504}
QUICK_TIMEOUT = 10.0


def _hopeless(exc: Exception) -> bool:
    """Connection errors not worth retrying: unknown host names and refused connections."""
    text = str(exc).lower()
    return isinstance(exc, httpx.ConnectError) and any(
        s in text
        for s in (
            "name or service not known",
            "nodename nor servname",
            "getaddrinfo",
            "name resolution",
            "no address",
            "refused",
        )
    )


@dataclass
class Fetched:
    """A response, possibly served from the ETag cache."""

    url: str
    status: int
    text: str
    from_cache: bool = False
    content: bytes = b""  # raw body (for binary data such as gzip blocks)
    headers: dict[str, str] = field(default_factory=dict)

    def json(self) -> Any:
        return json.loads(self.text)


class RobotsBlocked(Exception):
    pass


class PoliteClient:
    def __init__(
        self,
        user_agent: str,
        cache_dir: Path | None = None,
        transport: httpx.BaseTransport | None = None,
        retries: int = 3,
        backoff: float = 1.0,
        timeout: float = 60.0,
        sleep=time.sleep,
    ):
        self.user_agent = user_agent
        self.cache_dir = cache_dir
        self.retries = retries
        self.backoff = backoff
        self.sleep = sleep
        self._http = httpx.Client(
            headers={"User-Agent": user_agent},
            timeout=timeout,
            follow_redirects=True,
            transport=transport,
        )
        self._host_locks: dict[str, threading.Lock] = {}
        self._last_call: dict[str, float] = {}
        self._cooldown: dict[str, float] = {}  # host -> monotonic time it may be asked again
        self._refused: Counter[str] = Counter()  # host -> requests in a row that ended in 429
        self._robots: dict[str, Rules | None] = {}
        self._lock = threading.Lock()

    def close(self) -> None:
        self._http.close()

    def __enter__(self) -> PoliteClient:
        return self

    def __exit__(self, *_: object) -> None:
        self.close()

    # ---- public -------------------------------------------------------------

    def get(
        self,
        url: str,
        params: dict[str, str] | None = None,
        cache: bool = True,
        headers: dict[str, str] | None = None,
        quick: bool = False,
    ) -> Fetched:
        """GET with robots check, per-host pacing, retries and (optionally) ETag caching.
        Extra `headers` (e.g. Range) turn the cache off. `quick`: for company websites
        (often slow, dead or guessed): a short timeout and no retries."""
        # httpx.URL(url, params=None) drops a query already in `url`, so merge instead.
        full = str(httpx.URL(url).copy_merge_params(params)) if params else url
        if not self.allowed(full):
            raise RobotsBlocked(full)
        cache = cache and not headers
        cached = self._cache_read(full) if cache else None
        sent = dict(headers or {})
        if cached and cached.get("etag"):
            sent["If-None-Match"] = cached["etag"]
        resp = self._request(full, sent, *((0, QUICK_TIMEOUT) if quick else ()))
        if resp.status_code == 304 and cached:
            return Fetched(full, 200, cached["text"], from_cache=True)
        if cache and resp.status_code == 200 and resp.headers.get("etag"):
            self._cache_write(full, resp.headers["etag"], resp.text)
        return Fetched(
            full, resp.status_code, resp.text, content=resp.content, headers=dict(resp.headers)
        )

    def download(self, url: str, path: Path) -> None:
        """Stream one big file to disk (unpacked), with the same robots check and pacing."""
        if not self.allowed(url):
            raise RobotsBlocked(url)
        self._pace(urlparse(url).netloc)
        with self._http.stream("GET", url) as resp, path.open("wb") as out:
            resp.raise_for_status()
            for chunk in resp.iter_bytes():
                out.write(chunk)

    def post_json(self, url: str, body: dict[str, Any]) -> Fetched:
        """POST a JSON question to a public read-only search (Phenom careers sites), with the
        same robots check, pacing and retries as `get`. Never cached."""
        if not self.allowed(url):
            raise RobotsBlocked(url)
        resp = self._request(url, {}, body=body)
        return Fetched(url, resp.status_code, resp.text, headers=dict(resp.headers))

    def allowed(self, url: str) -> bool:
        """True if robots.txt for the URL's host lets our User-Agent fetch it."""
        parts = urlparse(url)
        if parts.netloc in ROBOTS_DATA_HOSTS:
            return True
        origin = f"{parts.scheme}://{parts.netloc}"
        with self._lock:
            known = origin in self._robots
        if not known:
            parser = self._load_robots(origin)
            with self._lock:
                self._robots[origin] = parser
        parser = self._robots[origin]
        return parser is None or parser.can_fetch(self.user_agent, url)

    # ---- internals ----------------------------------------------------------

    def _load_robots(self, origin: str) -> Rules | None:
        """Fetch and parse robots.txt (RFC 9309 rules, pipeline/robots.py). Missing or
        unreadable robots.txt means allowed (the common crawler convention)."""
        try:
            resp = self._request(f"{origin}/robots.txt", {}, 1, QUICK_TIMEOUT)
        except httpx.HTTPError:
            return None
        if resp.status_code != 200 or "html" in resp.headers.get("content-type", ""):
            return None
        return Rules.parse(resp.text)

    def _pace(self, host: str) -> None:
        host = next((s[1:] for s in SHARED_HOSTS if host.endswith(s)), host)
        with self._lock:
            lock = self._host_locks.setdefault(host, threading.Lock())
        interval = HOST_INTERVALS.get(host, DEFAULT_INTERVAL)
        with lock:
            start = max(self._last_call.get(host, 0.0) + interval, self._cooldown.get(host, 0.0))
            wait = start - time.monotonic()
            if wait > 0:
                self.sleep(wait)
            self._last_call[host] = time.monotonic()

    def _request(
        self,
        url: str,
        headers: dict[str, str],
        retries: int | None = None,
        timeout: float | None = None,
        body: dict[str, Any] | None = None,
    ) -> httpx.Response:
        host = urlparse(url).netloc
        attempts = (self.retries if retries is None else retries) + 1
        for attempt in range(attempts):
            if self._refused[host] >= GIVE_UP_AFTER:
                return httpx.Response(429, request=httpx.Request("GET", url))
            self._pace(host)
            try:
                if body is not None:
                    resp = self._http.post(url, headers=headers, json=body)
                elif timeout is None:
                    resp = self._http.get(url, headers=headers)
                else:
                    resp = self._http.get(url, headers=headers, timeout=timeout)
            except (httpx.TimeoutException, httpx.TransportError) as exc:
                # A name that does not resolve or a refused connection will not change in a
                # few seconds: give up at once (most guessed websites end here).
                if attempt == attempts - 1 or _hopeless(exc):
                    raise
                self.sleep(self.backoff * 2**attempt)
                continue
            if resp.status_code == 429 and host in HOST_COOLDOWN:
                pause = HOST_COOLDOWN[host] * (attempt + 1)
                with self._lock:
                    self._cooldown[host] = time.monotonic() + pause
                if attempt < attempts - 1:
                    continue  # the next _pace waits out the cooldown
                self._refused[host] += 1
                return resp
            self._refused[host] = 0
            if resp.status_code in RETRY_STATUS and attempt < attempts - 1:
                self.sleep(self._retry_delay(resp, attempt))
                continue
            return resp
        raise AssertionError("unreachable")

    def _retry_delay(self, resp: httpx.Response, attempt: int) -> float:
        """Retry-After when given (capped at 60 s), never less than our own backoff: some
        servers send `Retry-After: 0` with a 429."""
        own = self.backoff * 2**attempt
        after = resp.headers.get("retry-after", "")
        if after.isdigit():
            return max(min(float(after), 60.0), own)
        return own

    def _cache_path(self, url: str) -> Path | None:
        if not self.cache_dir:
            return None
        return self.cache_dir / (hashlib.sha256(url.encode()).hexdigest()[:32] + ".json")

    def _cache_read(self, url: str) -> dict | None:
        path = self._cache_path(url)
        if not path or not path.exists():
            return None
        try:
            return json.loads(path.read_text(encoding="utf-8"))
        except (OSError, ValueError):
            return None

    def _cache_write(self, url: str, etag: str, text: str) -> None:
        path = self._cache_path(url)
        if not path:
            return
        path.parent.mkdir(parents=True, exist_ok=True)
        data = {"url": url, "etag": etag, "text": text}
        path.write_text(json.dumps(data), encoding="utf-8")
