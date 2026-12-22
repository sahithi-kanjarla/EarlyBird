"""Tech news (PRD Phase 6): 8-10 headlines a day, one line each.

Sources (live-checked 2026-12-22): TechCrunch, Inc42 and YourStory RSS, and the Hacker
News front page (Algolia's free HN API). Items are deduplicated, ranked by freshness and
HN points, and capped per source. One-line summaries come from the LLM when one is set;
otherwise the feed's own first sentence. A summary that adds a number not in the source
text is dropped (no invented facts).
"""

from __future__ import annotations

import hashlib
import json
import re
from dataclasses import dataclass, field
from datetime import UTC, datetime
from pathlib import Path

from pydantic import BaseModel, Field

from pipeline.enrich import domains_in
from pipeline.http import PoliteClient
from pipeline.llm import LLM
from pipeline.startups.rss import parse_feed

FEEDS = {
    "TechCrunch": "https://techcrunch.com/feed/",
    "Inc42": "https://inc42.com/feed/",
    "YourStory": "https://yourstory.com/feed",
}
HN_FRONT = "https://hn.algolia.com/api/v1/search?tags=front_page&hitsPerPage=50"
HN_ITEM = "https://news.ycombinator.com/item?id={id}"
MAX_AGE_HOURS = 36
KEEP = 10
PER_SOURCE = 3


class NewsItem(BaseModel):
    id: str
    title: str
    url: str
    source: str
    published: datetime | None = None
    summary: str = ""
    summary_by: str = ""  # "feed" or "llm"
    points: int | None = None  # Hacker News only
    comments: int | None = None
    discussion: str | None = None  # HN thread
    topics: list[str] = Field(default_factory=list)
    score: float = 0


def item_id(url: str, title: str) -> str:
    return hashlib.sha1((url or title).encode()).hexdigest()[:12]


def first_sentence(text: str, limit: int = 160) -> str:
    text = " ".join(text.split())
    m = re.match(r"(.+?[.!?])(\s|$)", text)
    s = m.group(1) if m else text
    return s if len(s) <= limit else s[: limit - 1].rsplit(" ", 1)[0] + "…"


def from_feed(xml: str, source: str) -> list[NewsItem]:
    out = []
    for i in parse_feed(xml):
        out.append(
            NewsItem(
                id=item_id(i.link, i.title),
                title=i.title,
                url=i.link,
                source=source,
                published=i.published,
                summary=first_sentence(i.summary),
                summary_by="feed" if i.summary else "",
            )
        )
    return out


def from_hn(text: str) -> list[NewsItem]:
    out = []
    for h in json.loads(text).get("hits", []):
        thread = HN_ITEM.format(id=h.get("objectID"))
        url = h.get("url") or thread
        out.append(
            NewsItem(
                id=item_id(url, h.get("title", "")),
                title=h.get("title", ""),
                url=url,
                source="Hacker News",
                published=datetime.fromtimestamp(h.get("created_at_i", 0), tz=UTC),
                points=h.get("points") or 0,
                comments=h.get("num_comments") or 0,
                discussion=thread,
            )
        )
    return out


STOP = set(
    [
        "a",
        "an",
        "the",
        "of",
        "for",
        "to",
        "in",
        "on",
        "at",
        "with",
        "and",
        "or",
        "by",
        "from",
        "is",
        "are",
        "as",
        "its",
        "it",
        "this",
        "that",
        "how",
        "why",
        "what",
    ]
)


def title_words(title: str) -> frozenset[str]:
    """Significant words; numbers normalised ("1,250" -> "1250"), currency words dropped."""
    text = re.sub(r"(?<=\d),(?=\d)", "", title.lower())
    words = re.sub(r"[^a-z0-9 ]+", " ", text).split()
    return frozenset(w for w in words if w not in STOP and w not in {"rs", "inr", "cr", "mn"})


def same_story(a: frozenset[str], b: frozenset[str]) -> bool:
    """Two headlines about one story: most words of the shorter one are in the other."""
    small = min(len(a), len(b))
    return small >= 3 and len(a & b) / small >= 0.6


def rank(items: list[NewsItem], now: datetime, keep: int = KEEP) -> list[NewsItem]:
    """Fresh first, HN points count, duplicates and old items out, at most PER_SOURCE each."""
    candidates = []
    for it in items:
        if not it.title or not it.published:
            continue
        age = (now - it.published).total_seconds() / 3600
        if age > MAX_AGE_HOURS or age < -1:
            continue
        it.topics = domains_in(f"{it.title} {it.summary}")
        points = min(60, (it.points or 0) / 20)
        it.score = round(100 * 0.5 ** (max(age, 0) / 12) + points + 10 * bool(it.topics), 1)
        candidates.append(it)
    candidates.sort(key=lambda it: it.score, reverse=True)
    urls: set[str] = set()
    kept_words: list[frozenset[str]] = []
    fresh = []
    for it in candidates:  # best first, so a duplicate loses to the stronger copy
        words = title_words(it.title)
        if it.url.split("?")[0] in urls or any(same_story(words, w) for w in kept_words):
            continue
        urls.add(it.url.split("?")[0])
        kept_words.append(words)
        fresh.append(it)
    out, per = [], {}
    for it in fresh:
        if per.get(it.source, 0) < PER_SOURCE:
            per[it.source] = per.get(it.source, 0) + 1
            out.append(it)
    return out[:keep]


SYSTEM = (
    "Write a one-line summary (at most 20 words) for each numbered news item, using only "
    "facts in its title and text. No opinions. Answer with a JSON list of "
    '{"i": number, "summary": string}.'
)


def _numbers(text: str) -> set[str]:
    return set(re.findall(r"\d+(?:[.,]\d+)?", text))


def summarize(items: list[NewsItem], llm: LLM | None) -> None:
    """Replace feed summaries with LLM ones when an LLM is set and the answer is safe."""
    if not llm or not llm.enabled or not items:
        return
    user = "\n".join(f"{i}. {it.title} | {it.summary}" for i, it in enumerate(items))
    answer = llm.json(SYSTEM, user)
    for row in answer if isinstance(answer, list) else []:
        if not isinstance(row, dict) or not isinstance(row.get("i"), int):
            continue
        i, text = row["i"], str(row.get("summary") or "").strip()
        if not 0 <= i < len(items) or not text or len(text) > 200:
            continue
        source = f"{items[i].title} {items[i].summary}"
        if _numbers(text) - _numbers(source):
            continue  # a number the source does not have: drop it
        items[i].summary, items[i].summary_by = text, "llm"


@dataclass
class Report:
    fetched: dict[str, int] = field(default_factory=dict)
    problems: list[str] = field(default_factory=list)


def collect(client: PoliteClient) -> tuple[list[NewsItem], Report]:
    report, items = Report(), []
    targets = [(name, url, from_feed) for name, url in FEEDS.items()]
    targets.append(("Hacker News", HN_FRONT, lambda text, _: from_hn(text)))
    for name, url, read in targets:
        try:
            r = client.get(url)
        except Exception as e:  # noqa: BLE001
            report.problems.append(f"{name}: {type(e).__name__}")
            continue
        if r.status != 200:
            report.problems.append(f"{name}: HTTP {r.status}")
            continue
        got = read(r.text, name)
        report.fetched[name] = len(got)
        items += got
    return items, report


def write(path: Path, items: list[NewsItem], report: Report, now: datetime) -> None:
    data = {
        "generated_at": now.isoformat(timespec="seconds"),
        "count": len(items),
        "fetched": report.fetched,
        "problems": report.problems,
        "items": [it.model_dump(mode="json", exclude_none=True) for it in items],
    }
    path.parent.mkdir(parents=True, exist_ok=True)
    tmp = path.with_suffix(".tmp")
    tmp.write_text(json.dumps(data, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    tmp.replace(path)
