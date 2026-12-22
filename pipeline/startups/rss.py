"""A small RSS 2.0 / Atom reader (stdlib XML; feeds are trusted to be plain XML)."""

from __future__ import annotations

import re
from dataclasses import dataclass
from datetime import UTC, datetime
from email.utils import parsedate_to_datetime
from xml.etree import ElementTree as ET

from pipeline.text import html_to_text

ATOM = "{http://www.w3.org/2005/Atom}"
CONTENT = "{http://purl.org/rss/1.0/modules/content/}encoded"
DC_CREATOR = "{http://purl.org/dc/elements/1.1/}creator"


@dataclass
class Item:
    title: str
    link: str
    published: datetime | None
    summary: str  # plain text
    html: str  # the raw summary/content, for links inside it
    source: str = ""  # <source> name (Google News puts the publisher there)


def parse_date(text: str | None) -> datetime | None:
    if not text:
        return None
    text = text.strip()
    try:
        d = parsedate_to_datetime(text)
    except (TypeError, ValueError):
        try:
            d = datetime.fromisoformat(text.replace("Z", "+00:00"))
        except ValueError:
            return None
    return d if d.tzinfo else d.replace(tzinfo=UTC)


def _text(el: ET.Element | None) -> str:
    return (el.text or "").strip() if el is not None else ""


def parse_feed(xml: str) -> list[Item]:
    """Items of an RSS or Atom feed, in feed order. Bad XML gives []."""
    xml = re.sub(r"^\s*<\?xml[^>]*\?>", "", xml.lstrip("\ufeff"))
    try:
        root = ET.fromstring(xml)
    except ET.ParseError:
        return []
    items = []
    for it in root.iter("item"):
        raw = _text(it.find(CONTENT)) or _text(it.find("description"))
        items.append(
            Item(
                title=html_to_text(_text(it.find("title"))),
                link=_text(it.find("link")),
                published=parse_date(_text(it.find("pubDate"))),
                summary=html_to_text(raw)[:2000],
                html=raw,
                source=_text(it.find("source")),
            )
        )
    for it in root.iter(f"{ATOM}entry"):
        link = it.find(f"{ATOM}link[@rel='alternate']")
        link = link if link is not None else it.find(f"{ATOM}link")
        raw = _text(it.find(f"{ATOM}content")) or _text(it.find(f"{ATOM}summary"))
        items.append(
            Item(
                title=html_to_text(_text(it.find(f"{ATOM}title"))),
                link=link.get("href", "") if link is not None else "",
                published=parse_date(
                    _text(it.find(f"{ATOM}published")) or _text(it.find(f"{ATOM}updated"))
                ),
                summary=html_to_text(raw)[:2000],
                html=raw,
            )
        )
    return items
