"""Plain English for headlines and short descriptions, with no AI.

Only the wording changes: jargon is swapped for everyday words from a short fixed list, and
money is written out ("Rs 25 Cr" -> "₹25 crore"). Nothing is added, so nothing can be made up."""

from __future__ import annotations

import re

from pipeline.startups.extract import AMOUNT, PREFIX, Funding

UNITS = {
    **dict.fromkeys(("cr", "crore", "crores"), "crore"),
    **dict.fromkeys(("lakh", "lakhs"), "lakh"),
    **dict.fromkeys(("mn", "million", "m"), "million"),
    **dict.fromkeys(("bn", "billion", "b"), "billion"),
    "k": "thousand",
}
SYMBOLS = {"rs": "₹", "rs.": "₹", "inr": "₹", "₹": "₹", "$": "$", "us$": "$", "usd": "$"}
SYMBOLS |= {"€": "€", "eur": "€", "£": "£", "gbp": "£"}

# (pattern, plain words). A capital first letter is kept.
WORDS: list[tuple[re.Pattern[str], str]] = [
    (re.compile(rf"\b{old}\b", re.I), new)
    for old, new in (
        (r"to acquire", "to buy"),
        (r"acquires", "buys"),
        (r"has acquired", "has bought"),
        (r"unveils|debuts|rolls out", "launches"),
        (r"unveiled|debuted|rolled out", "launched"),
        (r"headcount|workforce", "staff"),
        (r"amid", "during"),
        (r"mulls", "is thinking about"),
        (r"leverages", "uses"),
        (r"leveraging|utili[sz]ing", "using"),
        (r"leverage|utili[sz]e", "use"),
        (r"utili[sz]es", "uses"),
        (r"in order to", "to"),
        (r"prior to", "before"),
        (r"approximately", "about"),
        (r"facilitates", "helps with"),
        (r"commences", "starts"),
        (r"year[- ]on[- ]year(?: \(yoy\))?|yoy", "in a year"),
        (r"(?<!\()GCCs", "global company offices (GCCs)"),
        (r"(?<!\()GCC", "global company office (GCC)"),
    )
]
RAISES = re.compile(r"\b(?:bags|nets|secures|snags|lands|mops up|picks up|scoops up|grabs)\b", re.I)
TAG = re.compile(r"^\s*(?:\[[^\]]{2,30}\]|ISN Exclusive|Exclusive|Breaking|Scoop|Update)\s*:?\s*")


def money(text: str) -> str:
    """ "Rs 25 Cr" -> "₹25 crore", "$3M" -> "$3 million"."""

    def one(m: re.Match[str]) -> str:
        unit = UNITS.get((m["unit"] or "").lower(), "")
        return f"{SYMBOLS[m['cur'].lower()]}{m['num']}{f' {unit}' if unit else ''}"

    return AMOUNT.sub(one, text)


def plain(text: str) -> str:
    """The same sentence in simpler words. Quoted speech is left exactly as it was said."""
    parts = re.split(r"([\"“][^\"”]*[\"”])", text)
    for i in range(0, len(parts), 2):
        for pattern, new in WORDS:
            parts[i] = pattern.sub(
                lambda m, new=new: new[0].upper() + new[1:] if m[0][0].isupper() and m.start() == 0
                else new,
                parts[i],
            )  # fmt: skip
        parts[i] = money(parts[i])
    return "".join(parts)


ROUNDS = {"pre_seed": "pre-seed", "seed": "seed", "angel": "angel", "bridge": "bridge"}


def round_words(text: str | None) -> str:
    """ "series_a" -> "Series A round", "seed" -> "seed round"."""
    if not text:
        return ""
    if text in ROUNDS:
        return f"{ROUNDS[text]} round"
    if text == "debt":
        return "loans"
    return f"{text.replace('_', ' ').title().replace('Pre Series', 'Pre-Series')} round"


def headline(title: str, funding: Funding | None = None) -> str:
    """A short plain headline. Funding news is rebuilt from the facts in its own headline."""
    if funding and funding.amount_text and funding.amount_usd:
        how = round_words(funding.round)
        how = " in loans" if how == "loans" else f" ({how})" if how else ""
        return f"{funding.name} raises {money(funding.amount_text)}{how}"
    text = PREFIX.sub("", TAG.sub("", title)) if TAG.match(title) else title
    if AMOUNT.search(text) and not re.search(r"\b(?:stake|deal|contract|order)\b", text, re.I):
        text = RAISES.sub("raises", text)
    return plain(text)
