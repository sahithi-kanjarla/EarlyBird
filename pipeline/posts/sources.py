"""Where hiring posts come from. Each reader returns raw posts; read.py decides.

- Hacker News: the monthly "Who is hiring?" thread and YC job ads, from the free HN search
  API. No key.
- Reddit: new posts in a few hiring subreddits, from the official API (app-only OAuth).
- Tavily and Exa: search APIs that find public LinkedIn and X posts. Our code never asks
  linkedin.com or x.com for anything.
Notes on each API's limits and terms: docs/hiring-posts.md.
"""

from __future__ import annotations

import html
import re
from collections.abc import Callable
from datetime import UTC, datetime, timedelta

import httpx

from pipeline.http import PoliteClient
from pipeline.posts.dates import LINKEDIN_ID, X_ID
from pipeline.posts.model import RawPost
from pipeline.posts.queries import Query

HN_SEARCH = "https://hn.algolia.com/api/v1/search_by_date"
HN_ITEM = "https://hn.algolia.com/api/v1/items/{id}"
HN_LINK = "https://news.ycombinator.com/item?id={id}"
TAVILY = "https://api.tavily.com/search"
EXA = "https://api.exa.ai/search"
REDDIT_TOKEN = "https://www.reddit.com/api/v1/access_token"
REDDIT_API = "https://oauth.reddit.com"
DOMAINS = {"linkedin": ["linkedin.com"], "x": ["x.com", "twitter.com"]}


class SourceError(Exception):
    """A readable reason a source gave nothing. Never holds a key."""


def _check(r: httpx.Response, name: str) -> httpx.Response:
    if r.status_code in (401, 403):
        raise SourceError(f"{name}: key refused (HTTP {r.status_code})")
    if r.status_code in (402, 429, 432, 433):
        raise SourceError(f"{name}: limit reached (HTTP {r.status_code})")
    if r.status_code != 200:
        raise SourceError(f"{name}: HTTP {r.status_code}")
    return r


# ---------- Hacker News ----------


def hn(client: PoliteClient, now: datetime) -> list[RawPost]:
    return hn_thread(client) + hn_jobs(client, now)


def hn_thread(client: PoliteClient) -> list[RawPost]:
    """Top-level comments of the newest "Who is hiring?" thread."""
    params = {"tags": "story,author_whoishiring", "hitsPerPage": "6"}
    hits = client.get(HN_SEARCH, params=params, cache=False).json()["hits"]
    thread = next((h for h in hits if h["title"].startswith("Ask HN: Who is hiring?")), None)
    if not thread:
        raise SourceError("Hacker News: no hiring thread found")
    item = client.get(HN_ITEM.format(id=thread["objectID"]), cache=False).json()
    return [
        RawPost(
            site="hn",
            via="hn",
            url=HN_LINK.format(id=c["id"]),
            text=c["text"],
            posted_at=datetime.fromtimestamp(c["created_at_i"], tz=UTC),
        )
        for c in item.get("children") or []
        if c.get("text")
    ]


def hn_jobs(client: PoliteClient, now: datetime) -> list[RawPost]:
    """Job ads YC startups place on Hacker News ("Acme (YC S24) Is Hiring ...")."""
    since = int((now - timedelta(days=30)).timestamp())
    params = {"tags": "job", "hitsPerPage": "100", "numericFilters": f"created_at_i>{since}"}
    out = []
    for h in client.get(HN_SEARCH, params=params, cache=False).json()["hits"]:
        title = html.unescape(h.get("title") or "")
        name = re.split(r"\s+(?:\(YC|[Ii]s [Hh]iring|–|-)", title)[0]
        out.append(
            RawPost(
                site="hn",
                via="hn",
                url=HN_LINK.format(id=h["objectID"]),
                text=f"{name} | {title}\n{h.get('job_text') or h.get('story_text') or ''}",
                posted_at=datetime.fromtimestamp(h["created_at_i"], tz=UTC),
            )
        )
    return out


# ---------- Reddit ----------


def reddit(http: httpx.Client, key_id: str, secret: str, subreddits: list[str]) -> list[RawPost]:
    """New posts in the hiring subreddits. Read afresh each run and never carried over, so a
    post deleted on Reddit disappears here at the next run."""
    r = http.post(REDDIT_TOKEN, data={"grant_type": "client_credentials"}, auth=(key_id, secret))
    token = _check(r, "Reddit").json().get("access_token")
    if not token:
        raise SourceError("Reddit: no access token in the answer")
    headers = {"Authorization": f"Bearer {token}"}
    out, problems = [], []
    for sub in subreddits:
        r = http.get(f"{REDDIT_API}/r/{sub}/new", params={"limit": 100}, headers=headers)
        if r.status_code in (403, 404):  # private, renamed or banned subreddit
            problems.append(sub)
            continue
        out += reddit_posts(_check(r, "Reddit").json())
    if problems and len(problems) == len(subreddits):
        raise SourceError("Reddit: no subreddit could be read")
    return out


def reddit_posts(data: dict) -> list[RawPost]:
    out = []
    for child in data.get("data", {}).get("children", []):
        d = child.get("data", {})
        if d.get("removed_by_category") or d.get("over_18") or d.get("stickied"):
            continue
        flair = d.get("link_flair_text") or ""
        title = html.unescape(d.get("title", ""))
        out.append(
            RawPost(
                site="reddit",
                via="reddit",
                url="https://www.reddit.com" + d["permalink"],
                title=f"[{flair}] {title}"
                if flair and flair.lower() not in title.lower()
                else title,
                text=html.unescape(d.get("selftext") or ""),
                posted_at=datetime.fromtimestamp(d["created_utc"], tz=UTC),
            )
        )
    return out


# ---------- search APIs ----------


def _site_of(url: str) -> str | None:
    """Only single posts: profiles, company pages, articles and job ads are left out."""
    if "linkedin.com/" in url and LINKEDIN_ID.search(url) and "/jobs/" not in url:
        return "linkedin"
    if X_ID.search(url):
        return "x"
    return None


def _found(rows: list[dict], text_of: Callable[[dict], str], via: str) -> list[RawPost]:
    out = []
    for row in rows:
        url = str(row.get("url") or "")
        site = _site_of(url)
        if site:
            title = str(row.get("title") or "")
            out.append(
                RawPost(site=site, via=via, url=url, title=title, text=text_of(row))  # type: ignore[arg-type]
            )
    return out


def tavily(http: httpx.Client, key: str, q: Query) -> list[RawPost]:
    body = {
        "query": q.text,
        "search_depth": "basic",  # 1 credit; "advanced" costs 2
        "include_domains": DOMAINS[q.site],
        "time_range": "day" if q.days == 1 else "week",
        "max_results": 20,
    }
    r = http.post(TAVILY, json=body, headers={"Authorization": f"Bearer {key}"})
    rows = _check(r, "Tavily").json().get("results") or []
    return _found(rows, lambda x: str(x.get("content") or ""), "tavily")


def exa(http: httpx.Client, key: str, q: Query, now: datetime) -> list[RawPost]:
    body = {
        "query": q.text,
        "numResults": 10,  # more than 10 costs extra
        "includeDomains": DOMAINS[q.site],
        "startPublishedDate": (now - timedelta(days=7)).strftime("%Y-%m-%dT%H:%M:%SZ"),
        "contents": {"text": {"maxCharacters": 1500}},
    }
    r = http.post(EXA, json=body, headers={"Authorization": f"Bearer {key}"})
    rows = _check(r, "Exa").json().get("results") or []
    return _found(rows, lambda x: str(x.get("text") or ""), "exa")
