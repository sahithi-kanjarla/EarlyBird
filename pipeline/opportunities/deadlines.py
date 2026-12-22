"""Reads a deadline off an official program page, daily, for the programs in
data/opportunities.yaml that have `check: page`.

Only a full date with a year, in a sentence that talks about applying or a deadline,
counts. The sentence is kept and shown, so anyone can see where the date came from."""

from __future__ import annotations

import re
from datetime import UTC, datetime

from pipeline.text import html_to_text

MONTHS = {
    m: i + 1
    for i, m in enumerate(
        ("jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec")
    )
}
_M = r"(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\.?"
_ORD = r"(\d{1,2})(?:st|nd|rd|th)?"
MDY = re.compile(rf"\b{_M}\s+{_ORD},?\s+(20\d\d)\b", re.I)
DMY = re.compile(rf"\b{_ORD}\s+(?:of\s+)?{_M},?\s+(20\d\d)\b", re.I)
ISO = re.compile(r"\b(20\d\d)-(\d\d)-(\d\d)\b")
CLOSES = re.compile(
    r"\bdeadline\b|\bapply (?:by|before|until|till)\b|\blast date\b|\bdue (?:by|on|date)\b|"
    r"\bapplications?\b.{0,40}\b(?:clos\w+|due|until|end|open till)\b|"
    r"\bclos(?:e|es|ing) (?:on|date)\b|"
    r"\bregist\w+\b.{0,30}\b(?:clos\w+|until|by|ends?)\b",
    re.I,
)
SHUT = re.compile(
    r"\bapplications? (?:are |is |have |has )?(?:now |currently |been )*closed\b|"
    r"\bnot (?:currently |presently )?accepting applications\b",
    re.I,
)
SKIP_TAGS = re.compile(r"<(script|style|noscript|svg)\b.*?</\1>", re.S | re.I)


def dates_in(text: str) -> list[datetime]:
    """Every full date in the text, in order of appearance."""
    found: list[tuple[int, tuple[int, int, int]]] = []
    for m in MDY.finditer(text):
        found.append((m.start(), (int(m[3]), MONTHS[m[1].lower()], int(m[2]))))
    for m in DMY.finditer(text):
        found.append((m.start(), (int(m[3]), MONTHS[m[2].lower()], int(m[1]))))
    for m in ISO.finditer(text):
        found.append((m.start(), (int(m[1]), int(m[2]), int(m[3]))))
    out = []
    for _at, (y, mo, d) in sorted(found):
        try:
            out.append(datetime(y, mo, d, 23, 59, tzinfo=UTC))
        except ValueError:
            continue
    return out


def read_page(page: str, now: datetime) -> tuple[datetime | None, str, bool]:
    """(next deadline, the sentence it is in, whether the page says applications are closed).
    In "open 1 Dec 2026 to 13 Jan 2027" the last date is the deadline."""
    text = html_to_text(SKIP_TAGS.sub(" ", page))
    lines = [x.strip() for x in re.split(r"\n+|(?<=[.!?])\s+(?=[A-Z])", text) if x.strip()]
    best: tuple[datetime, str] | None = None
    for i, line in enumerate(lines):
        if not CLOSES.search(line) or len(line) > 400:
            continue
        quote = line
        days = dates_in(line)
        if not days and i + 1 < len(lines) and len(lines[i + 1]) < 60:
            days = dates_in(lines[i + 1])  # a "Deadline" heading with the date under it
            quote = f"{line} {lines[i + 1]}"
        if days and days[-1] >= now and (best is None or days[-1] < best[0]):
            best = (days[-1], quote[:240])
    if best:
        return best[0], best[1], False
    return None, "", bool(SHUT.search(text))
