"""Small text helpers: HTML to plain text, snippets, normalized titles."""

from __future__ import annotations

import html
import re

_BLOCK = re.compile(r"<\s*(br|/p|/div|/li|/h\d|/tr)\b[^>]*>", re.I)
_LI = re.compile(r"<\s*li\b[^>]*>", re.I)
_TAG = re.compile(r"<[^>]+>")
_SPACES = re.compile(r"[ \t\xa0]+")
_BLANKS = re.compile(r"\n\s*\n+")


def html_to_text(value: str | None, escaped: bool = False) -> str:
    """Strip tags and entities. `escaped=True` for HTML that was itself entity-escaped
    (Greenhouse sends `&lt;div&gt;`)."""
    if not value:
        return ""
    if escaped:
        value = html.unescape(value)
    value = _LI.sub("\n- ", _BLOCK.sub("\n", value))
    value = html.unescape(_TAG.sub("", value))
    value = _SPACES.sub(" ", value)
    lines = (line.strip() for line in value.splitlines())
    return _BLANKS.sub("\n\n", "\n".join(lines)).strip()


def snippet(text: str, limit: int = 1000) -> str:
    """Cut text to about `limit` characters on a word boundary."""
    if len(text) <= limit:
        return text
    cut = text[:limit].rsplit(" ", 1)[0]
    return cut.rstrip(" ,.;:-") + " ..."


def norm_title(title: str) -> str:
    """Lowercase, punctuation-free title used for repost and duplicate matching."""
    return " ".join(re.sub(r"[^a-z0-9+#]+", " ", title.lower()).split())
