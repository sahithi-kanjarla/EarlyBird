"""Read a funding headline: company, round, amount, investors (rules first, LLM second).

The rules cover the usual shapes: "Foo raises $3M seed round led by Bar",
"Exclusive: AI Startup Foo Bags INR 25 Cr In Series A", "[Funding alert] Foo raises
Rs 20 Cr ...". Headlines the rules cannot read go to the LLM in batches, if one is
configured; its answer is kept only when the company name appears in the headline.
"""

from __future__ import annotations

import re
from dataclasses import dataclass, field

from pipeline.llm import LLM

VERBS = (
    r"raises|raised|bags|secures|secured|lands|nets|gets|picks up|closes|snags|receives|"
    r"scores|grabs|collects|mops up|attracts|announces"
)
VERB = re.compile(rf"\s(?:{VERBS})\b", re.I)
AMOUNT = re.compile(
    r"(?P<cur>us\$|\$|usd|₹|rs\.?|inr|€|eur|£|gbp)\s*(?P<num>\d+(?:[.,]\d+)?)\s*"
    r"(?P<unit>mn|million|m|bn|billion|b|cr|crore|crores|lakh|lakhs|k)?\b",
    re.I,
)
ROUND = re.compile(
    r"\b(pre[- ]seed|seed|pre[- ]series[- ][a-e]|series[- ][a-e]|angel|bridge|debt)\b", re.I
)
LED_BY = re.compile(
    # a brand may start in lower case ("upGrad", "a16z"): any word with a capital or digit in it
    r"\b(?i:led by|co-led by|from|backed by)\s+(?P<who>(?:[A-Z]|[a-z]+[A-Z0-9])[^.;:!?]*?)"
    r"(?=\.|;|:| to | for | in | at | as |$)"
)
FUNDING_WORD = re.compile(r"\b(funding|investment|round|capital)\b", re.I)
PREFIX = re.compile(
    r"^\s*[\[{(]?\s*(?:(?:isn )?exclusive|funding alert|breaking|update|scoop)"
    r"\s*[\]})]?\s*[:|-]?\s*",
    re.I,
)
# A VC raising a fund, or a company buying a stake, is not a startup raising money.
NOT_A_RAISE = re.compile(
    # "raises a $50M fund" is; "raises $3M to fund growth" (the verb) is not
    r"(?<!\bto )\b(?:fund|funds)\b"
    r"|\b(?:stake|acquires|acquisition|ipo|for (?:\w+[- ])?stage startups)\b"
    r"|\b(?:ventures|capital|partners|vc)\s+(?:raises|closes|announces)\b",
    re.I,
)
PLACE_POSSESSIVE = re.compile(r"^([A-Z][a-z]+)['’]s\s+(?=\S)")
PLACE_BASED = re.compile(r"\b([A-Z][a-z]+(?:[- ][A-Z][a-z]+)?)-based\b")
DESCRIPTORS = {
    "startup", "startups", "platform", "company", "brand", "maker", "firm", "provider",
    "player", "marketplace", "app", "unicorn", "venture",
    "fintech", "edtech", "healthtech", "agritech", "insurtech", "saas", "spacetech",
    "deeptech", "proptech", "logistics", "d2c", "ai", "robotics", "ev", "gaming",
}  # fmt: skip
NOT_INVESTORS = {
    "others",
    "others invest",
    "other investors",
    "existing investors",
    "angels",
    "angel investors",
}
TO_USD = {"USD": 1.0, "INR": 1 / 88, "EUR": 1.14, "GBP": 1.3}
UNITS = {"mn": 1e6, "million": 1e6, "m": 1e6, "bn": 1e9, "billion": 1e9, "b": 1e9}
UNITS |= {"cr": 1e7, "crore": 1e7, "crores": 1e7, "lakh": 1e5, "lakhs": 1e5, "k": 1e3}
CURRENCY = {"$": "USD", "us$": "USD", "usd": "USD", "₹": "INR", "rs": "INR", "rs.": "INR"}
CURRENCY |= {"inr": "INR", "€": "EUR", "eur": "EUR", "£": "GBP", "gbp": "GBP"}


@dataclass
class Funding:
    name: str
    round: str | None = None
    amount_usd: float | None = None
    amount_text: str = ""
    investors: list[str] = field(default_factory=list)
    location: str = ""
    what: str = ""  # descriptor before the name, e.g. "AI startup"


def looks_like_funding(title: str) -> bool:
    if NOT_A_RAISE.search(title):
        return False
    money = AMOUNT.search(title) or ROUND.search(title) or FUNDING_WORD.search(title)
    return bool(VERB.search(f" {title}")) and bool(money)


def norm_round(text: str | None) -> str | None:
    if not text:
        return None
    return re.sub(r"[- ]+", "_", text.lower())


def amount(text: str) -> tuple[float | None, str]:
    """(USD, as written) for the first amount in the text."""
    m = AMOUNT.search(text)
    if not m:
        return None, ""
    cur = CURRENCY.get(m.group("cur").lower(), "USD")
    num = float(m.group("num").replace(",", ""))
    unit = (m.group("unit") or "").lower()
    value = num * UNITS.get(unit, 1)
    if not unit and value < 1000:
        return None, m.group(0).strip()  # "$5" alone is not a raise
    return round(value * TO_USD[cur]), m.group(0).strip()


BACKED = re.compile(r"(?:^|-)(?:backed|incubated|founded|led|funded|owned)$", re.I)
JOINERS = {"of", "and", "&", "the", "by", "de"}


def _namelike(word: str) -> bool:
    """Has a capital or digit, or is written like a brand: "upGrad", "tech.ai"."""
    return bool(re.search(r"[A-Z0-9]|\w\.\w", word))


def _trailing_name(words: list[str]) -> list[str]:
    """The run of name-like words at the end: "Profitable insurance broker Probus" -> Probus."""
    start = len(words)
    while start and (_namelike(words[start - 1]) or words[start - 1].lower() in JOINERS):
        start -= 1
    while start < len(words) and not _namelike(words[start]):
        start += 1
    return words[start:]


def _name_from_prefix(prefix: str) -> tuple[str, str, str]:
    """(name, descriptor, location) from the words before the verb."""
    location = ""
    place = PLACE_BASED.search(prefix)
    if place:
        location = place.group(1)
        prefix = prefix[: place.start()] + prefix[place.end() :]
    words = prefix.split()
    cut = 0
    for i, w in enumerate(words):
        if re.sub(r"['’]s$", "", w.lower()).strip(",") in DESCRIPTORS:
            cut = i + 1
    rest = words[cut:]
    # "18 months, Dynolt", "Space World Group's Constl", "YC-backed Kara", "Y Combinator
    # backed Kara": the name comes after the last of these.
    base = cut
    for i, w in enumerate(rest[:-1]):
        if w.endswith((",", "'s", "’s")) or BACKED.search(w):
            cut = base + i + 1
    name_words = _trailing_name(words[cut:])[-4:]
    what = " ".join(words[:cut]).strip(" ,")
    return " ".join(name_words).strip(" ,'’"), what, location


def strip_publisher(title: str, publisher: str) -> str:
    """Google News titles end with " - Publisher"."""
    if publisher and title.endswith(f" - {publisher}"):
        return title[: -len(publisher) - 3].strip()
    return title


INVESTS = re.compile(
    r"^(?P<who>.{2,80}?)\s+(?:invests?|leads?|pumps?)\s+(?P<deal>.*?)\s+in(?:to)?\s+(?P<target>.+)$",
    re.I,
)
CLAUSE = re.compile(r",| to | for | at | as | that | which |;| - | – ", re.I)


def _investors(text: str) -> list[str]:
    """Investor names in "A, B and C, the fund of ...": parts that read like names."""
    parts = (" ".join(x.split()) for x in re.split(r",| and | & ", text))
    return [x for x in parts if x and _namelike(x.split()[0]) and x.lower() not in NOT_INVESTORS]


def _from_investor(clean: str) -> Funding | None:
    """ "upGrad invests Rs 38 Cr in AI healthcare startup Lymph Labs": the company comes last."""
    m = INVESTS.match(clean)
    if not m or not AMOUNT.search(m.group("deal")):
        return None
    target = CLAUSE.split(m.group("target"), maxsplit=1)[0]
    name, what, location = _name_from_prefix(target)
    if not name or len(name) > 60:
        return None
    usd, text = amount(m.group("deal"))
    rnd = ROUND.search(m.group("deal"))
    return Funding(
        name=name,
        location=location,
        round=norm_round(rnd.group(1)) if rnd else None,
        amount_usd=usd,
        amount_text=text,
        investors=_investors(m.group("who"))[:6],
        what=what,
    )


def from_title(title: str, summary: str = "") -> Funding | None:
    """Funding facts from a headline (and its summary for investors). None if not a raise."""
    if NOT_A_RAISE.search(title):
        return None
    clean = PREFIX.sub("", PREFIX.sub("", title))  # "[Update] Exclusive: Foo raises ..."
    found = _from_investor(clean)
    if found or not looks_like_funding(title):
        return found
    place = PLACE_POSSESSIVE.match(clean)
    if place:
        clean = clean[place.end() :]
    verb = VERB.search(f" {clean}")
    if not verb:
        return None
    name, what, location = _name_from_prefix(clean[: max(0, verb.start() - 1)])
    if not name or len(name) > 60:
        return None
    usd, text = amount(clean)
    rnd = ROUND.search(clean)
    who = LED_BY.search(clean) or LED_BY.search(summary[:400])
    investors = _investors(re.split(r"\s+to\s+", who.group("who"), flags=re.I)[0]) if who else []
    return Funding(
        name=name,
        location=location or (place.group(1) if place else ""),
        round=norm_round(rnd.group(1)) if rnd else None,
        amount_usd=usd,
        amount_text=text,
        investors=investors[:6],
        what=what,
    )


SYSTEM = (
    "You read startup funding headlines. For each numbered headline return a JSON list of "
    'objects: {"i": number, "company": string or null, "round": string or null, '
    '"amount": string or null, "investors": [strings], "location": string or null}. '
    "Use only words from the headline. If it is not about one company raising money, "
    "set company to null. Answer with JSON only."
)


def with_llm(llm: LLM | None, titles: list[str], batch: int = 20) -> dict[int, Funding]:
    """LLM reading of headlines the rules could not read. Keys are positions in `titles`.
    Answers whose company is not in the headline are dropped (no invented names)."""
    out: dict[int, Funding] = {}
    if not llm or not llm.enabled:
        return out
    for start in range(0, len(titles), batch):
        chunk = titles[start : start + batch]
        user = "\n".join(f"{i}. {t}" for i, t in enumerate(chunk))
        answer = llm.json(SYSTEM, user)
        for row in answer if isinstance(answer, list) else []:
            if not isinstance(row, dict):
                continue
            i, company = row.get("i"), row.get("company")
            if not isinstance(i, int) or not 0 <= i < len(chunk) or not company:
                continue
            if str(company).lower() not in chunk[i].lower():
                continue
            usd, text = amount(str(row.get("amount") or ""))
            out[start + i] = Funding(
                name=str(company),
                round=norm_round(row.get("round")),
                amount_usd=usd,
                amount_text=text,
                investors=[str(x) for x in row.get("investors") or []][:6],
                location=str(row.get("location") or ""),
            )
    return out
