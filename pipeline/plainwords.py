"""Plain English for headlines and short descriptions, with no AI.

Only the wording changes: jargon is swapped for everyday words from a short fixed list, and
money is written out ("Rs 25 Cr" -> "₹25 crore"). Nothing is added, so nothing can be made up."""

from __future__ import annotations

import re

from pipeline.startups.extract import AMOUNT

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
        (r"acquire", "buy"),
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
        (r"halts", "stops"),
        (r"shuts shop", "closes down"),
        (r"full-duplex", "two-way live"),
        (r"in talks to", "is discussing plans to"),
        (r"maiden", "first"),
        (r"mints", "creates"),
        (r"year[- ]on[- ]year(?: \(yoy\))?|yoy", "in a year"),
        (r"NCLT(?! \()", "NCLT (India's company court)"),
        (r"(?<!\()GCCs", "global company offices (GCCs)"),
        (r"(?<!\()GCC", "global company office (GCC)"),
    )
]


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
