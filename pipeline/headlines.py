"""Headlines a job seeker understands on their own, with no AI.

Publishers write for readers who know the company: "Bounce raises $27 Mn led by Sofina". Here the
missing part, what the company is, is taken word for word from the story's own title or
description: "Electric two-wheeler maker Bounce raises $27 million". Nothing else is added. A
headline that still does not say who did what is not `clear`, and the story is left out.
"""

from __future__ import annotations

import re

from pipeline.plainwords import money, plain
from pipeline.startups.extract import PREFIX, Funding, amount

# ---------- what a company is ----------

_NOUN = (
    r"start-?ups?|platforms?|company|firm|maker|manufacturer|brand|provider|marketplace|app|lender|"
    r"broker|lab|network|unicorn|developer|operator|chain|business|service|studio|venture|bank"
)
_CITY = r"(?P<city>[A-Z][a-z]+(?:[- ][A-Z][a-z]+)?)-(?:based|headquartered)"
_DESC = rf"(?P<desc>(?:[\w&/.'’+-]+ ){{0,6}}?(?:{_NOUN}))"
_LEAD = re.compile(
    r"^(?:the|a|an|its|this|former|our|new|indian|homegrown|exclusive:?|update:?|profitable|"
    r"bootstrapped|fast-growing|leading|\S+-(?:based|headquartered|backed|led|featured))\s+",
    re.I,
)
_VAGUE = {"startup", "company", "firm", "platform", "business", "brand", "service", "venture"}
_CUT = re.compile(
    r"\s+(?:which|who|where|based|owned|founded|co-founded|backed|led|run by|headed|with an?|"
    r"designed|aimed|as well as|and (?:runs?|offers?|also|helps?))\b.*$|\s*[(;:].*$",
    re.I | re.S,
)


# "IIT Delhi-incubated" says who is behind a company, not what it is.
_BACKED = re.compile(r"[- ](?:backed|founded|incubated|led|owned|funded)$", re.I)
_NOT_DESC = re.compile(
    r"\b(?:raise[sd]?|in|from|by|has|have|is|was|strategy|former|head|that|which)\b|['’]s\b"
)


def _tidy(desc: str) -> str:
    desc = " ".join(desc.split()).strip(" ,.")
    while (short := _LEAD.sub("", desc)) != desc:
        desc = short
    words = desc.split()
    # Not a description: a person's title, a verb, or just "startup".
    if not words or desc.lower() in _VAGUE or len(words) > 8:
        return ""
    if _NOT_DESC.search(desc) or _BACKED.search(desc):
        return ""
    return desc


def _name_rx(name: str) -> str:
    # "Five Lasercut" is "Five Lasercut Metal Technology" in the text.
    return rf"{re.escape(name)}(?:\s+[A-Z][\w.]*){{0,3}}"


def what_is(name: str, title_words: str, summary: str, title: str = "") -> str:
    """What the company is, in the source's own words: "electric two-wheeler maker". Or "a startup
    that builds AI software", which goes after the name. Empty when the source does not say."""
    if desc := _tidy(title_words):
        return desc
    if not name:
        return ""
    who = _name_rx(name)
    summary = f"{summary} | {title}"
    # "Bengaluru-based specialty chemicals startup Atomgrid has ..."
    m = re.search(rf"(?:{_CITY} )?(?:^|(?<=[ ,]))(?-i:{_DESC}) {who}\b", summary)
    if m and (desc := _tidy(m["desc"])):
        return desc
    # "Five Lasercut, a precision engineering and manufacturing company, has ..."
    m = re.search(rf"\b{who},? (?:is |, )?(?P<art>an?|the) (?P<desc>[^,.;]{{4,140}})", summary)
    if m:
        text = " ".join(_CUT.sub("", m["desc"]).split())
        if re.search(rf"\b(?:{_NOUN})$", text) and (desc := _tidy(text)):
            return desc
        if re.search(rf"\b(?:{_NOUN}) (?:that|building|which)\b|^\w+ (?:that)\b", text):
            words = text.split()
            return f"{m['art']} {text}" if 3 < len(words) <= 12 else ""
    # "The electric two-wheeler maker, which ... " talks about the company in the headline.
    m = re.match(rf"The {_DESC}\b(?=[, ])", summary)
    return _tidy(m["desc"]) if m else ""


def city_of(name: str, summary: str, place: str = "") -> str:
    """The company's own city: "Jaipur-based healthcare startup Zoomedo". A city said of anyone
    else in the text, such as the investor, does not count."""
    if place or not name:
        return place
    near = rf"{_CITY}(?: [\w&/.'’+-]+){{0,7}}? {_name_rx(name)}\b"
    after = rf"\b{_name_rx(name)}, (?:an?|the) {_CITY}"
    m = re.search(near, summary) or re.search(after, summary)
    return m["city"] if m else ""


def named(name: str, what: str) -> str:
    """ "AI recruiting startup Kello", or "Savitar, a startup that builds AI software,"."""
    if not what:
        return name
    if re.match(r"(?:an?|the) ", what):
        return f"{name}, {what},"
    return f"{what[0].upper()}{what[1:]} {name}"


def funding(found: Funding, what: str, title: str, summary: str) -> str:
    text = found.amount_text if found.amount_usd else ""
    if not text:
        # The amount is often only in the description; it must be told as the raise.
        m = re.search(r"\b(?:rais|secur|invest|receiv|bagg|clos)\w*\b(.{0,60})", summary)
        usd, seen = amount(m.group(1)) if m else (None, "")
        text = seen if usd else ""
    got = f"raises {money(text)}" if text else "raises money from investors"
    return f"{named(found.name, what)} {got}"


# ---------- launches ----------

_GLOSS = re.compile(r"^(?:which|an?|the|its|(?:\w+[’']s)) ")


def _short(text: str, most: int = 16) -> str:
    """Cut at a natural stop, never in the middle of a phrase."""
    text = re.split(r"[.;:(]| with (?:early|reasoning|a \d)| to solve | so (?:that|you) ", text)[0]
    text = text.strip(" ,")
    head = text.split(" for ")[0]
    if len(text.split()) > 9 and len(head.split()) >= 4:
        return head.rstrip(" ,")
    if len(text.split()) <= most:
        return text
    for stop in (r",? (?:while|that|which|where)\b", r" (?:giving|for|with|and|to)\b", r","):
        cuts = [m.start() for m in re.finditer(stop, text)]
        good = [c for c in cuts if 4 <= len(text[:c].split()) <= most]
        if good:
            return text[: good[-1]].rstrip(" ,")
    return ""


def gloss(thing: str, summary: str, lab: str = "") -> str:
    """What was launched, in the source's words: "a fast, cost-efficient model for everyday
    work". Empty when the description does not say it plainly."""
    first = re.split(r"\s+(?:and|with|for|in)\s+|,", thing)[0].strip()
    core = re.escape(first)
    rest = r"(?: (?:API|models?|app))?"
    for pattern in (
        rf"{core}{rest} (?:is|are) (?P<g>(?:an?|the|our|its) .+)",
        rf"(?:Meet|Introducing|We[’']re launching) {core}{rest}[,:] (?P<g>.+)",
        rf"{core}{rest}: (?P<g>an? .+)",
        rf"{core}{rest}, (?P<g>an? .+?)(?:,|\.)",
        rf"(?P<n>{core}) (?P<g>lets? .+)",
        r"\bAPI: (?P<g>an? .+)",
    ):
        m = re.search(pattern, summary, re.I)
        if not m:
            continue
        text = _short(m["g"])
        if text and "n" in m.groupdict():
            text = f"which {text}"
        text = re.sub(r"^our ", "its ", text, flags=re.I)
        if lab:
            text = re.sub(rf"^{re.escape(lab)}[’']s ", "its ", text)
        if _GLOSS.match(text) and len(text.split()) >= 3:
            return text
    # "More intelligent models for coding, analysis, and visual work."
    m = re.match(r"(?P<g>(?:[\w-]+ ){0,4}(?:models?|tools?|apps?) (?:for|that) [^.]+)\.", summary)
    if m and (text := _short(m["g"], 12)):
        return text[0].lower() + text[1:]
    return ""


# ---------- wording ----------

_LOWER_OK = re.compile(r"^[A-Z][a-z]+(?:-[A-Z]?[a-z]+)*$")
_MARK = re.compile(r"[“”\"‘’',.:;!?()]")


def sentence_case(title: str, common: frozenset[str], keep: str = "", summary: str = "") -> str:
    """ "Ride Hailing Startup Shoffr Halts Services" -> "Ride hailing startup Shoffr halts
    services". `common` holds words other stories write in lower case; a word this story writes
    with a capital in the middle of a sentence is a name and stays."""
    words = title.split()
    plainish = [w for w in words if _MARK.sub("", w)[:1].isalpha()]
    if len(plainish) < 4 or sum(w[:1].isupper() for w in plainish) < 0.8 * len(plainish):
        return title
    names = set(keep.split()) | set(re.findall(r"(?<=[a-z,;] )[A-Z][\w-]+", summary))
    first = words[0]
    if "-" in first and _LOWER_OK.match(first):  # "Ride-Hailing"
        first = first.capitalize()
    out = [first]
    for w in words[1:]:
        bare = _MARK.sub("", w)
        lower = _LOWER_OK.match(bare) and bare not in names and bare.lower() in common
        out.append(w.lower() if lower else w)
    return " ".join(out)


def common_words(texts: list[str]) -> frozenset[str]:
    """Words these texts write in lower case."""
    return frozenset(w for t in texts for w in re.findall(r"\b[a-z][a-z-]+\b", t))


_TAIL = re.compile(r"\s+(?:amid|led by|as part of|in partnership with)\s.*$", re.I)
_LIST_FIRST = re.compile(r"^[^:]*,[^:]*:\s+(?=\S+ \S+ \S+ \S+)")
_WILL = re.compile(
    r"^((?:[A-Z][\w.&-]*\s+){1,4})to\s+(?=(?:acquire|buy|hire|open|launch|cut|lay|set|create|"
    r"add|recruit|shut|invest)\b)"
)


def plain_headline(title: str) -> str:
    """The publisher's headline without tags, lists before a colon and "amid ..." endings."""
    text = PREFIX.sub("", title)
    text = _LIST_FIRST.sub("", text)
    if len((short := _TAIL.sub("", text)).split()) >= 4:
        text = short
    text = _WILL.sub(r"\1will ", text)
    text = plain(re.sub(r"\bhalts (?:its )?(?:services|operations)\b", "stops its services",
                        text, flags=re.I))  # fmt: skip
    return text[0].upper() + text[1:] if text else text


# What a tool is, for readers new to it. General knowledge, checked by hand; not news.
TOOLS = {
    "Git": "the tool developers use to track code changes",
    "Docker": "the tool for packaging and running apps",
    "Kubernetes": "the system for running many app containers",
    "PostgreSQL": "a popular free database",
    "SQLite": "a small database built into many apps",
}
_NEW_IN = re.compile(
    r"^(?:highlights from|what(?:'|’)?s new in)\s+(?P<tool>\w+)\s+(?P<v>[\d.]+)$", re.I
)


def deal(text: str) -> str:
    """A purchase, when the headline tells what was bought or what for; else empty."""
    text = re.sub(rf", (?:an?|the) (?:{_NOUN}|creator|maker)\b.*$", "", text)
    bought = re.search(r"\bbuys?\b(.*)$", text)
    ok = bought and re.search(rf"\b(?:{_NOUN})\b| to \w+", bought[1], re.I)
    return text if ok else ""


def new_version(title: str) -> str:
    """ "Highlights from Git 2.98" -> "Git 2.98 is out: what is new in the tool ..."."""
    m = _NEW_IN.match(title.strip())
    if not m:
        return ""
    known = {k.lower(): v for k, v in TOOLS.items()}.get(m["tool"].lower())
    tail = f": what is new in {known}" if known else ", with new features"
    return f"{m['tool']} {m['v']} is out{tail}"


# ---------- is it clear? ----------

_VERB = re.compile(
    r"\b(?:raises?|gets?|launch(?:es)?|opens?|opening|buys?|hires?|hiring|cuts?|lays? off|stops?|"
    r"shuts?|closes?|adds?|plans?|will|is|are|has|have|brings?|lets?|makes?|releases?|starts?|"
    r"shares?|gives?|creates?|expands?|joins?|moves?|sets? up|offers?|tests?|builds?|ships?|"
    r"changing|driving|use|uses|need|needs|want|wants|pays?|says?|shows?|finds?|introduces?|"
    r"files?|invests?|recruits?|trains?|teach(?:es)?|learn|ends?|freezes?|slows?|grows?|falls?|rises?)\b",
    re.I,
)
_JARGON = re.compile(
    r"\b(?:NCLT|DRHP|EBITDA|ARR|GMV|NCDs?|QIP|OFS|CCPS|ESOPs?|parametric|equity cheque|"
    r"cyber-critical|full-duplex|multimodal|SOTA|agentic|inference|quantiz\w+)\b",
    re.I,
)


def clear(text: str) -> bool:
    """Someone who knows none of the names can tell who did what."""
    words = text.split()
    return 4 <= len(words) <= 24 and bool(_VERB.search(text)) and not _JARGON.search(text)


_WHO_DID = re.compile(r"[A-Z][\w.-]+(?: [A-Z][\w.-]+){0,3} (?:is|has|will|plans|launched|opened)\b")


def first_sentence(summary: str, title: str) -> str:
    """The description's first sentence, when it is short and says who did what better than the
    title: "OpenAI is opening an office in Toronto and hiring locally"."""
    text = re.split(r"(?<=[a-z0-9)])\.(?:\s|$)", summary)[0].strip()
    ok = re.match(
        r"[A-Z][\w.-]+(?: [A-Z][\w.-]+){0,3} (?:is|has|will|plans|launched|opened)\b", text
    )
    who = text.split()[0] if text else ""
    return plain(text) if ok and who in title and len(text.split()) <= 14 else ""


# ---------- why it matters ----------

_PLAN = re.compile(
    r"\b(?:plans?|planning|aims?|wants?|will)(?: to)? "
    r"(?P<do>(?:grow|expand|hire|add|double|triple|recruit|strengthen|increase|build)\b[^.,;]{0,70}?"
    r"\b(?:team|staff|people|employees|engineers|hiring|headcount|workforce|jobs|freshers)\b"
    r"(?: (?:to|by|from|in|across) [\w, ]*?\d[\d,]*)?)",
    re.I,
)
_MONEY_FOR = re.compile(
    r"\b(?:funds?|funding|capital|proceeds|money|investment)\b[^.]{0,60}\bto "
    r"(?P<do>(?:hire|expand|grow|strengthen)\b[^.,;]{0,50}\b(?:team|hiring|staff|workforce)\b)",
    re.I,
)


def hiring_plan(title: str, summary: str) -> str:
    """ "grow India team to 1,000": what the source says the company plans for its team."""
    for text in (title, summary):
        for rx in (_PLAN, _MONEY_FOR):
            if m := rx.search(text):
                verb, _, rest = plain(" ".join(m["do"].split())).partition(" ")
                own = re.match(r"(?:its|the|their|an?|more|new|up|about|\d)\b", rest)
                return f"{verb} {rest}" if own else f"{verb} its {rest}"
    return ""
