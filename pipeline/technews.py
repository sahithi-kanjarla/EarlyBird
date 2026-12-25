"""Tech news a student or new graduate looking for work can use.

Sources are official feeds and APIs (docs/opportunities-and-news.md has each one and its
robots.txt): startup news from India, tech press, AI labs, developer tools and Hacker News.
Each run:

1. reads every source and keeps the last `KEEP_DAYS` days, adding earlier runs' items;
2. keeps only stories of a useful kind: hiring, job cuts, new offices, funding and deals, AI and
   tool launches, and skills. Opinion, gadgets, politics, results and roundups are dropped;
3. merges stories told by several sources into one, led by the official announcement;
4. scores each story and keeps the best `PER_DAY` of each day (India time).

Every story shown has a short description: one or two whole sentences of the publisher's, in
plainer words (pipeline/plainwords.py). A story with none is left out, and so is one whose
headline still does not say who did what (pipeline/headlines.py). `why` is a fixed line for its
kind, or the hiring plan the source itself reports. With an LLM set, it writes the headline
and description, and an answer with a number or a name that is not in the source is thrown away.
"""

from __future__ import annotations

import hashlib
import html
import json
import re
from collections import Counter
from concurrent.futures import ThreadPoolExecutor
from dataclasses import dataclass, field
from datetime import UTC, datetime, timedelta, timezone
from pathlib import Path
from typing import Literal

from pydantic import BaseModel, Field

from pipeline import headlines
from pipeline.http import PoliteClient
from pipeline.llm import LLM
from pipeline.plainwords import plain
from pipeline.startups import extract
from pipeline.startups.rss import parse_feed
from pipeline.text import html_to_text

Group = Literal["lab", "dev", "press", "people", "india", "hn"]
Kind = Literal["hiring", "layoffs", "office", "funding", "launch", "skills"]

FEEDS: dict[str, tuple[Group, str]] = {
    "OpenAI": ("lab", "https://openai.com/news/rss.xml"),
    "Google DeepMind": ("lab", "https://deepmind.google/blog/rss.xml"),
    "Google AI": ("lab", "https://blog.google/technology/ai/rss/"),
    "Hugging Face": ("lab", "https://huggingface.co/blog/feed.xml"),
    "GitHub": ("dev", "https://github.blog/feed/"),
    "TechCrunch": ("press", "https://techcrunch.com/feed/"),
    "The Verge": ("press", "https://www.theverge.com/rss/index.xml"),
    "Ars Technica": ("press", "https://feeds.arstechnica.com/arstechnica/index"),
    "Simon Willison": ("people", "https://simonwillison.net/atom/entries/"),
    "Entrackr": ("india", "https://entrackr.com/rss"),
    "Indian Startup News": ("india", "https://indianstartupnews.com/rss"),
    "Inc42": ("india", "https://inc42.com/feed/"),
    "YourStory": ("india", "https://yourstory.com/feed"),
}
ANTHROPIC = "https://www.anthropic.com/news"  # no feed; the page is open to crawlers
HN_FRONT = "https://hn.algolia.com/api/v1/search?tags=front_page&hitsPerPage=50"
HN_ITEM = "https://news.ycombinator.com/item?id={id}"
GROUPS: dict[str, Group] = {n: g for n, (g, _u) in FEEDS.items()}
GROUPS |= {"Anthropic": "lab", "Hacker News": "hn"}

IST = timezone(timedelta(hours=5, minutes=30))
KEEP_DAYS = 7
PER_DAY = 12  # a day's news in a few minutes
PER_SOURCE_DAY = 4  # no single source fills a day
PER_KIND_DAY = {"funding": 4, "launch": 4, "skills": 2}  # the rest are rare: no limit
DESCRIBE = 25  # pages asked for their own description, per run


class NewsItem(BaseModel):
    id: str
    title: str
    url: str
    source: str
    published: datetime | None = None
    summary: str = ""
    summary_by: str = ""  # "feed", "page" or "llm"
    kind: Kind | None = None
    why: str = ""  # why it matters when looking for a job: a fixed line per kind
    company: str = ""  # who it is about, when the headline makes it clear
    also: list[dict[str, str]] = Field(default_factory=list)  # other sources of the story
    points: int | None = None  # Hacker News only
    comments: int | None = None
    discussion: str | None = None  # HN thread
    headline: str | None = None  # a plainer headline, when it differs from the title
    what: str = ""  # what the company is, in the source's words
    city: str = ""  # where it is based, when the source says
    score: float = 0


def item_id(url: str, title: str) -> str:
    return hashlib.sha1((url or title).encode()).hexdigest()[:12]


# ---------- summaries ----------

SUMMARY_MAX = 220
_JUNK = re.compile(
    r"The post .{0,200}? (?:appeared|first appeared) .*$|(?:Continue reading|Read more|Read the "
    r"full (?:story|article)|Read full article|Comments?)\b[^.]{0,80}$|\[(?:…|\.\.\.|&hellip;)\]",
    re.I | re.S,
)
# A sentence ends with . ! ? (and a closing quote), then a space and a capital, digit or quote.
_SENTENCE = re.compile(r".+?[.!?][\"'”’)]*(?=\s+[\"'“‘(]?[A-Z0-9₹$]|\s*$)", re.S)
_ABBREV = re.compile(
    r"\b(?:Mr|Ms|Mrs|Dr|St|vs|etc|Inc|Ltd|Co|Corp|No|Rs|U\.S|U\.K|e\.g|i\.e|[A-Z])\.$"
)


def sentences(text: str) -> list[str]:
    """Whole sentences only; a cut-off last one is left out."""
    text = " ".join(_JUNK.sub("", text).split())
    text = re.sub(r"(?<=\d)(?=(?:in|from|for|to|and|at)\b)", " ", text)  # "$350,000in a round"
    out: list[str] = []
    for m in _SENTENCE.finditer(text):
        s = m.group(0).strip()
        if out and _ABBREV.search(out[-1]):
            out[-1] += f" {s}"
        else:
            out.append(s)
    return [s for s in out if not s.endswith(("...", "…")) and not _ABBREV.search(s)]


def clean_summary(text: str, title: str = "") -> str:
    """The first one or two whole sentences, up to about `SUMMARY_MAX` characters. Empty when
    there is no usable sentence (a missing summary beats a broken one)."""
    out = ""
    for s in sentences(text):
        if len(s.split()) < 4 or title_words(s) == title_words(title):
            continue  # "By Jane Doe.", or the headline again
        if out and (len(out) + len(s) > SUMMARY_MAX or out.count(" ") > 30):
            break
        if len(s) > SUMMARY_MAX + 60:
            break
        out = f"{out} {s}".strip()
    return out


# ---------- readers ----------


def plain_title(title: str) -> str:
    """Ordinary hyphens and spaces: OpenAI writes "GPT‑6.2" with a special hyphen."""
    return " ".join(re.sub("[\u2010\u2011]", "-", title).split())


_ITEM = re.compile(r"<item\b.*?</item>", re.S)
_FULL_TEXT = re.compile(r"<content:encoded>.*?</content:encoded>", re.S)
# Customer stories and courses in the labs' own feeds, by the feed's category.
_NOT_NEWS = re.compile(
    r"<category>\s*(?:<!\[CDATA\[)?\s*"
    r"(?:Story|Startup|Webinar|AI Adoption|OpenAI Academy|Guides)\s*(?:\]\]>)?\s*</category>"
)


def tidy_feed(xml: str) -> str:
    """Leave out customer stories, and the full article where there is also a short
    description: the description says what happened, an article often opens with a scene."""

    def item(m: re.Match[str]) -> str:
        text = m.group(0)
        if _NOT_NEWS.search(text):
            return ""
        short = re.search(r"<description>(.*?)</description>", text, re.S)
        return _FULL_TEXT.sub("", text) if short and len(short.group(1)) > 60 else text

    return _ITEM.sub(item, xml)


def from_feed(xml: str, source: str) -> list[NewsItem]:
    out = []
    xml = tidy_feed(xml)
    for i in parse_feed(xml):
        summary = clean_summary(i.summary, i.title)
        out.append(
            NewsItem(
                id=item_id(i.link, i.title),
                title=plain_title(i.title),
                url=i.link,
                source=source,
                published=i.published,
                summary=summary,
                summary_by="feed" if summary else "",
            )
        )
    return out


_CARD = re.compile(
    r'href="(?P<url>/[^"]+)"[^>]*>(?:(?!</a>).)*?'
    r'data-component="Headline"[^>]*>(?P<title>.*?)</h[1-6]>(?P<rest>.*)',
    re.S,
)
_BODY = re.compile(r'<p[^>]*data-component="Body"[^>]*>(.*?)</p>', re.S)


def from_anthropic(page: str) -> list[NewsItem]:
    """Cards of anthropic.com/news: a <time>, then a link with a headline and a line of text."""
    out: dict[str, NewsItem] = {}
    for part in re.split(r"<time[^>]*>", page)[1:]:
        day, _, rest = part.partition("</time>")
        try:
            when = datetime.strptime(day.strip(), "%b %d, %Y").replace(hour=17, tzinfo=UTC)
        except ValueError:
            continue
        m = _CARD.search(rest)
        if not m:
            continue
        url = "https://www.anthropic.com" + html.unescape(m["url"])
        body = _BODY.search(m["rest"])
        title = html_to_text(m["title"])
        summary = clean_summary(html_to_text(body.group(1)), title) if body else ""
        out.setdefault(
            url,
            NewsItem(
                id=item_id(url, title),
                title=title,
                url=url,
                source="Anthropic",
                published=when,
                summary=summary,
                summary_by="feed" if summary else "",
            ),
        )
    return list(out.values())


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
        "introducing",
        "announcing",
        "new",
        "now",
        "has",
        "have",
        "will",
        "says",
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


# ---------- what a story is about ----------


def _rx(*parts: str) -> re.Pattern[str]:
    return re.compile("|".join(parts), re.I)


# A model family with a version or tier: "Claude Opus 5.6", "GPT-6", "Gemini 3 Pro", "o5-mini".
_FAMILY = (
    r"claude|gpt|gemini|gemma|llama|mistral|mixtral|magistral|devstral|codestral|grok|deepseek|"
    r"qwen|kimi|glm|phi|sora|veo|imagen|dall-?e|whisper|codex|nova|minimax|olmo|granite|"
    r"nemotron|sarvam|stable diffusion|flux|muse"
)
_TIER = (
    r"(?:opus|sonnet|haiku|fable|pro|flash|ultra|nano|mini|max|large|medium|small|lite|turbo|"
    r"image|video|code|oss|coder|vl|live|titanium)"
)
MODEL = re.compile(
    rf"\b(?P<family>{_FAMILY})(?P<rest>(?:[ -]{_TIER}\b)*"
    rf"[ -]?[a-z]?\d+(?:\.\d+)*(?:[a-z]\b)?(?:[ -]{_TIER}\b)*)",
    re.I,
)
LAUNCH = _rx(
    r"\b(?:introduc|releas|launch|announc|unveil|debut|ship(?:s|ped)\b|roll(?:s|ed|ing)? out|"
    r"open[- ]sourc|\bbrings\b.{0,50}\bto\b|now (?:generally )?available|is here\b|"
    r"available (?:today|now))",
)
AI = _rx(
    r"\bai\b",
    r"\ba\.i\.",
    r"\bllms?\b",
    r"\bagent(?:s|ic)?\b",
    r"machine learning",
    r"\bmodels?\b.*\b(?:open|train|reason|language|frontier)",
    r"\b(?:openai|anthropic|deepmind|hugging ?face|chatgpt|copilot|cursor|perplexity|nvidia|xai|"
    r"mistral|deepseek|midjourney)\b",
    rf"\b(?:{_FAMILY})\b",
    r"\bneural\b|\btransformers?\b|\bprompt(?:s|ing)?\b|\bmcp\b|\brag\b|\btokeni[sz]ers?\b",
)
DEV = _rx(
    r"\b(?:github|gitlab|docker|kubernetes|postgres(?:ql)?|sqlite|rust|python|typescript|"
    r"javascript|golang|java|react|node\.?js|linux|kernel|compiler|database|api|sdk|cli|"
    r"open[- ]source|programming|developers?|git|vs ?code|webassembly|wasm|framework|debug\w*)\b"
)
DEAL = _rx(
    r"\b(?:to )?acquires?\b",
    r"\bacquired\b",
    r"\bacquisition of\b",
    r"^(?:\S+ ){1,4}to buy\b|\bbuys\b",
)
LAYOFFS = _rx(
    r"\blay(?:s|ing)?[- ]?offs?\b|\blaid off\b|\bjob cuts?\b|\bpink slips?\b|\bretrench\w*",
    r"\bcut(?:s|ting)? (?:[\w,.%~]+ ){0,4}"
    r"(?:jobs|staff|roles|employees|workers|workforce|headcount)\b",
)
SHUTDOWN = _rx(
    r"\b(?:halts?|shuts?|suspends?|ends?|winds? (?:up|down)) (?:down )?(?:its )?"
    r"(?:operations|services|business)\b|\bshuts? shop\b",
)
_PLACE_WORK = (
    r"(?:office|campus|hub|gcc|(?:engineering|tech\w*|development|innovation|research|r&d|"
    r"capability|delivery|ai) cent(?:er|re)s?)"
)
OFFICE = _rx(
    rf"\b(?:open(?:s|ed|ing)?|launch(?:es|ed|ing)?|set(?:s|ting)? up|inaugurat\w+|"
    rf"expand(?:s|ed|ing)?|new)\b.{{0,60}}\b{_PLACE_WORK}\b",
)
HIRING = _rx(
    r"\bhir(?:es?|ing|ings)\b|\brecruit(?:s|ing|ment)?\b|\bfreshers?\b|\bplacements?\b",
    r"\binternships?\b|\binterns\b|\bjob (?:market|openings?|offers?|seekers?|postings?)\b",
    r"\b(?:add|create|adds|creates|new|tech|ai|entry[- ]level|thousands of) (?:[\w,]+ ){0,2}jobs\b",
    r"\bentry[- ]level\b|\bcampus (?:hiring|drive)|\bGCCs?\b|\bheadcount\b",
    r"\bsalar(?:y|ies)\b|\btalent (?:war|crunch|gap|pool)\b|\bskills? (?:gap|shortage)\b",
)
# "X hires former Y executive as CFO" is about one senior person.
ONE_PERSON = _rx(
    r"\bhires?\b.{0,60}\b(?:ceo|cfo|cto|coo|cpo|chief|head|president|vp|executives?|boss|veteran|"
    r"former|ex-)\b"
)
RESULTS = _rx(
    r"\bipo\b|\bdrhp\b|\bpre-ipo\b",
    r"\b(?:fy\s?\d\d|q[1-4])\b",
    r"\b(?:stock|shares?)\b.*\b(?:falls?|rises?|surge|slump|tank|jump)",
    r"\b(?:revenue|profit|loss(?:es)?)\b.*\b(?:grows?|rises?|widens?|falls?|jumps?|crosses|narrows?)\b",
)
# Not news to act on: shopping, reviews, culture, opinion, roundups, politics and space.
OFF_TOPIC = _rx(
    r"\bdeals?\b.*(?:\$|\boff\b|\bbest\b|\bsale\b)|\bbest\b.*\bdeals?\b|\$\d+ off\b|\bon sale\b",
    r"^the best\b|\bcompanies wanted me\b",
    r"\bgift (?:guide|ideas)\b|\bgifts? for\b|\breview:|\breview$|^review\b",
    r"\b(?:movie|trailer|season \d|episode|netflix|disney|hbo|marvel|star wars|box office)\b",
    r"\bhow to watch\b|\bhoroscope\b|\bwordle\b|\bpodcast\b|\bthis day in\b",
    r";|& more$|\band more$|\b(?:weekly|monthly|daily) (?:\w+ )?(?:roundup|digest|wrap)\b",
    r"\(yc \w\d\d\) is hiring",  # Y Combinator's job ads on Hacker News
    r"^\d+ (?:founders|startups|indian|most|best|top|things|of (?:our|the))\b|^(?:top|best) \d+\b",
    r"\b(?:supercar|coupe|sedan|race car|test drive|stove|fridge|tv|earbuds|headphones|pendant)\b",
    r"\bmy (?:new )?favou?rite\b|\baccessor(?:y|ies)\b|\bhands[- ]on\b|\bwe tested\b",
    r"\b(?:starship|starlink|rocketry|rocket|nasa|congress\w*|senate|trump|lawsuit|sues|court|judge|"
    r"indictment|election)\b",
)
# A deal between two companies counts only when it is about technology.
TECH = _rx(
    r"\b(?:ai|software|security|networks|tech|app|apps|platform|fintech|insurtech|healthtech|edtech|saas|cloud|cyber\w*|"
    r"data cent(?:er|re)s?|semiconductors?|chips?|upi|payments?|isro|satellite|robot\w*|drones?|"
    r"internet|broadband|5g|quantum|digital|online|engineers?|browsers?|web|websites?|computers?|"
    r"computing|phones?|laptops?|encrypt\w*|hack\w*|malware|vulnerabilit\w+|privacy|passwords?|"
    r"startups?|coders?|coding|algorithms?|google|apple|microsoft|meta|amazon|aws|intel|amd|arm|"
    r"tsmc|qualcomm|tesla|spacex|samsung|ibm|oracle|netflix|spotify|tiktok|instagram|whatsapp|"
    r"youtube|android|ios|iphone|windows|macos|bing|search engines?)\b"
)
# Funding for shops and household brands is left out: the reader wants tech, AI and startups.
CONSUMER = _rx(
    r"\b(?:brands?|d2c|ice cream|hair|skin ?care|beauty|body care|baby|fashion|apparel|jewell?ery|"
    r"dairy|snacks?|beverages?|restaurants?|textile|steel|furniture|footwear|cafe|coffee|tea|"
    r"hygiene|kitchenware|cookware|dessert|consumer products)\b"
)
STUDENT = _rx(r"\bfreshers?\b|\bgraduates?\b|\binterns?(?:hips?)?\b|\bcampus\b|\bentry[- ]level\b")
INDIA = _rx(
    r"\bindia(?:n|'s|’s)?\b|\b(?:bengaluru|bangalore|hyderabad|mumbai|pune|gurugram|gurgaon|delhi|"
    r"noida|chennai|kolkata|ahmedabad|kochi|jaipur)\b"
)
# Something a developer can learn or use now, not a story about developers.
SKILLS = _rx(
    r"\bhighlights from\b|\bwhat(?:'|’)?s new\b|\bhow to\b|\bguide\b|\btutorial\b|\bcheat ?sheet\b",
    r"\bv?\d+\.\d+\b.*\b(?:released?|out|available)\b|\breleas(?:es|ed)\b.*\d+\.\d+",
    r"\bfree (?:course|certificat\w+|training)\b|\blearn (?:how|to)\b|\bskills\b",
)
# Lab blogs mix news with customer stories ("How Brex is testing ...", "Qodo reviews ...").
ANNOUNCES = re.compile(r"^(?:introducing|announcing|launching|meet)\s+", re.I)
KIND_POINTS = {
    "hiring": 60,
    "office": 55,
    "layoffs": 50,
    "launch": 40,
    "funding": 35,
    "skills": 30,
}
WHY = {
    "layoffs": "Job cuts: check that a role there is still open before you apply.",
    "office": "A new office can mean new jobs there.",
    "funding": "New money often goes into hiring. Look for open jobs there.",
}


def model_key(title: str) -> str:
    """ "Claude Opus 5.6" -> "claude56": one key for every headline about that release."""
    m = MODEL.search(title)
    if not m:
        return ""
    version = re.search(r"\d+(?:\.\d+)*", m["rest"])
    return m["family"].lower().replace("-", "") + version.group(0).replace(".", "")


LAB_NAME = {"OpenAI": "OpenAI", "Anthropic": "Anthropic", "GitHub": "GitHub"}
LAB_NAME |= {"Hugging Face": "Hugging Face"}
LAB_NAME |= {"Google DeepMind": "Google", "Google AI": "Google"}


def kind_of(it: NewsItem) -> Kind | None:
    """What a job seeker gets from the story, or None when it is not useful to one."""
    title, group = it.title, GROUPS.get(it.source, "press")
    if OFF_TOPIC.search(title):
        return None
    if LAYOFFS.search(title) or SHUTDOWN.search(title):
        return "layoffs"
    if OFFICE.search(title) and not re.search(r"\bfamily office\b", title, re.I):
        return "office"
    if HIRING.search(title) and not ONE_PERSON.search(title):
        return "hiring"
    if RESULTS.search(title):
        return None
    if extract.from_title(title):
        return None if CONSUMER.search(f"{title} {it.summary}") else "funding"
    if DEAL.search(title) and group in ("press", "india") and TECH.search(title):
        return "funding"
    named = model_key(title)
    if named and (LAUNCH.search(title) or (group in ("lab", "hn") and len(title.split()) <= 6)):
        return "launch"
    if group == "lab" and ANNOUNCES.search(title):
        return "launch"
    told = group in ("press", "india", "dev")
    if told and LAUNCH.search(title) and (AI.search(title) or DEV.search(title)):
        return None if re.search(r"\bfund\b", title, re.I) else "launch"
    if (group == "dev" or DEV.search(title)) and SKILLS.search(title):
        return "skills"
    return None


def why(it: NewsItem) -> str:
    """One line on why it matters, only where the source supports it. Never about the company
    beyond what kind of news it is."""
    if it.kind == "hiring":
        if re.search(
            r"\bto hire\b|\bis hiring\b|\bplans? to (?:hire|add)\b|\bwill hire\b", it.title, re.I
        ):
            return "They say they are hiring. Check their careers page."
        if re.search(r"\bGCCs?\b", it.title):
            return "These offices hire in India. Look at their own careers pages."
        return "It is about how companies hire. Good to know before you apply."
    if it.kind == "layoffs" and not LAYOFFS.search(it.title):
        return "Services have stopped. Be careful before you apply there."
    if it.kind == "launch":
        lab = GROUPS.get(it.source) == "lab"
        if model_key(it.title):
            return "Try it. It gives you something to talk about in interviews."
        return "Good to know if you apply for AI jobs." if AI.search(it.title) or lab else ""
    if it.kind == "funding" and DEAL.search(it.title):
        return ""
    if it.kind == "funding":
        if plan := headlines.hiring_plan(it.title, it.summary):
            return f"It plans to {plan}. Look for open jobs there."
        if it.city:
            return f"Based in {it.city}. New money often goes into hiring, so look for open jobs."
    if it.kind == "skills":
        tool = DEV.search(it.title)
        return f"Useful if {tool[0]} is on your resume." if tool else ""
    return WHY.get(it.kind or "", "")


def describe_company(it: NewsItem) -> None:
    """Fill `company`, `what` and `city` from the story's own title and description."""
    found = extract.from_title(it.title) if it.kind == "funding" else None
    if found:
        it.company = found.name
    elif not it.company:
        it.company = LAB_NAME.get(it.source, "")
        if not it.company and (m := re.match(r"((?:[A-Z][\w.]+ ){1,3}?)(?=[a-z])", it.title)):
            it.company = m[1].strip()
    if it.source not in LAB_NAME and it.company:
        it.what = (
            headlines.what_is(it.company, found.what if found else "", it.summary, it.title)
            or it.what
        )
        it.city = (
            headlines.city_of(it.company, it.summary, found.location if found else "") or it.city
        )


def about(it: NewsItem, common: frozenset[str] = frozenset()) -> str:
    """A headline that says who did what. The story is dropped when it is not `clear`."""
    title, lab = it.title, LAB_NAME.get(it.source, "")
    found = extract.from_title(title) if it.kind == "funding" else None
    if found:
        return headlines.funding(found, it.what, title, it.summary) if it.what else ""
    if it.kind == "launch" and (ANNOUNCES.search(title) or len(title.split()) <= 6):
        thing = ANNOUNCES.sub("", title)
        if not LAUNCH.search(thing):
            thing, _, told = thing.partition(": ")
            what = told or headlines.gloss(thing, it.summary, lab)
            named = ANNOUNCES.search(title) or len(thing.split()) <= 4
            if not what and model_key(thing) and lab and named:
                what = "a new AI model"
            if not what:
                return ""
            if not lab:
                return f"{thing} is out: {what}"
            thing = re.sub(rf"^{lab} (?=[A-Z])", "", thing)
            if re.match(r"(?:an?|its) ", what) and not re.search(r"s$", what.split(" for ")[0]):
                thing = thing.split(" and ")[0]  # the description is of the first of them
            return plain(f"{lab} launches {thing}, {what}")
    if text := headlines.new_version(title):
        return text
    if it.kind == "office" and (text := headlines.first_sentence(it.summary, title)):
        return text
    title = headlines.sentence_case(headlines.PREFIX.sub("", title), common, it.company, it.summary)
    text = headlines.plain_headline(title)
    if it.kind == "funding":
        return headlines.deal(text)
    if it.what and it.company and text.startswith(f"{it.company} "):
        known = GROUPS.get(it.source) != "india"  # a name world news does not explain
        if not known and not it.what.startswith(("a ", "an ", "the ")):
            text = headlines.named(it.company, it.what) + text[len(it.company) :]
    return text


def score(it: NewsItem) -> float:
    """How useful it is to a job seeker. Age is not scored: each day is its own list."""
    text = f"{it.title} {it.summary}"
    points = KIND_POINTS[it.kind] + min(20, (it.points or 0) / 30) + 10 * len(it.also)
    if STUDENT.search(text) and it.kind in ("hiring", "office", "skills"):
        points += 25
    if INDIA.search(text) or GROUPS.get(it.source) == "india":
        points += 12
    if it.kind == "launch" and model_key(it.title) and GROUPS.get(it.source) == "lab":
        points += 25
    if it.kind == "funding":
        points += 8 if AI.search(text) else 0
        points -= 10 if DEAL.search(it.title) else 0
    if it.kind == "launch" and re.search(r"\bhow\b|\bwhy\b|\bwith\b.*\busing\b", it.title, re.I):
        points -= 25  # a story about using it, not its launch
    return round(points, 1)


# ---------- merging ----------

LEAD_ORDER = {"lab": 0, "dev": 1, "press": 2, "people": 3, "hn": 4, "india": 5}


def plain_url(url: str) -> str:
    return re.sub(r"^https?://(?:www\.)?", "", url.split("?")[0].split("#")[0]).rstrip("/").lower()


TIERS = re.compile(r"\b(?:opus|sonnet|haiku|fable|gemini|gemma|gpt|sora|veo|grok|llama)\b", re.I)


def one_launch(official: NewsItem, press: NewsItem) -> bool:
    """A lab's own release and a story about it that gives no version: "Anthropic releases
    new Sonnet and Opus models"."""
    if official.kind != "launch" or GROUPS.get(official.source) != "lab":
        return False
    lab = official.source.split()[0].lower()  # "Google DeepMind", "Google AI" -> google
    named = lab in press.title.lower() and LAUNCH.search(press.title)
    if not named or model_key(press.title) or GROUPS.get(press.source) != "press":
        return False
    ours = {w.lower() for w in TIERS.findall(official.title)}
    theirs = {w.lower() for w in TIERS.findall(press.title)}
    return bool(theirs) and theirs <= ours


def raiser(it: NewsItem) -> str:
    """The company raising money, as the headline names it."""
    found = extract.from_title(it.title) if it.kind == "funding" else None
    return found.name.lower() if found else ""


def is_same(a: NewsItem, b: NewsItem) -> bool:
    if plain_url(a.url) == plain_url(b.url) and "ycombinator" not in a.url:
        return True
    if not a.published or not b.published:
        return False
    if abs(a.published - b.published) > timedelta(days=2):
        return False
    if raiser(a) and raiser(b):  # raises are worded alike, so only the company counts
        return raiser(a) == raiser(b)
    if same_story(title_words(a.title), title_words(b.title)):
        return True
    if one_launch(a, b) or one_launch(b, a):
        return True
    key = model_key(a.title)
    return bool(key) and key == model_key(b.title) and a.kind == b.kind == "launch"


def merge(items: list[NewsItem]) -> list[NewsItem]:
    """One entry per story. The official source leads; the others are linked under it, and
    Hacker News points and discussion are kept."""
    items = sorted(items, key=lambda i: (LEAD_ORDER[GROUPS.get(i.source, "press")], i.published))
    out: list[NewsItem] = []
    for it in items:
        lead = next((o for o in out if is_same(o, it)), None)
        if lead is None:
            out.append(it)
            continue
        if it.id == lead.id:
            continue
        links = {x["url"] for x in lead.also} | {lead.url}
        extra = [{"source": it.source, "url": it.url}, *it.also]
        if it.source == "Hacker News":  # its link is the story itself; we want the thread
            extra = [x for x in it.also if x["source"] != "Hacker News"]
        named = {x["source"] for x in lead.also} | {lead.source}
        for x in extra:
            if x["url"] not in links and x["source"] not in named:
                lead.also.append(x)
        if (it.points or 0) > (lead.points or 0):
            lead.points, lead.comments, lead.discussion = it.points, it.comments, it.discussion
        if not lead.summary and it.summary:
            lead.summary, lead.summary_by = it.summary, it.summary_by
        lead.what = lead.what or it.what
        lead.city = lead.city or it.city
    return out


def day_of(it: NewsItem) -> str:
    assert it.published
    return f"{it.published.astimezone(IST):%Y-%m-%d}"


def tell(items: list[NewsItem], common: frozenset[str]) -> None:
    """The score, headline and "why it matters" of each story."""
    for it in items:
        describe_company(it)
        it.score = score(it)
        it.why = why(it)
        if it.summary_by != "llm" or not it.headline:
            it.headline = about(it, common)


def stories(items: list[NewsItem], now: datetime) -> list[NewsItem]:
    """The useful stories of the last `KEEP_DAYS` days, merged and scored, best first."""
    fresh = []
    for it in items:
        if not it.title or not it.published or not it.url:
            continue
        age = now - it.published
        if age > timedelta(days=KEEP_DAYS) or age < timedelta(hours=-12):
            continue
        it.published = min(it.published, now)
        it.kind = kind_of(it)
        if it.kind:
            describe_company(it)
            fresh.append(it)
    out = merge(fresh)
    tell(out, headlines.common_words([i.summary for i in items]))
    return sorted(out, key=lambda i: -i.score)


def rank(items: list[NewsItem]) -> list[NewsItem]:
    """Newest day first; inside a day the most useful stories first, with a few from each source
    and kind. Stories without a description or a clear headline are left out."""
    days: dict[str, list[NewsItem]] = {}
    for it in sorted(items, key=lambda i: -i.score):
        if it.summary and headlines.clear(it.headline or ""):
            days.setdefault(day_of(it), []).append(it)
    out = []
    for day in sorted(days, reverse=True):
        sources: Counter[str] = Counter()
        kinds: Counter[str] = Counter()
        for it in days[day]:
            full = kinds[it.kind] >= PER_KIND_DAY.get(it.kind, PER_DAY)
            if full or sources[it.source] >= PER_SOURCE_DAY or sum(kinds.values()) >= PER_DAY:
                continue
            sources[it.source] += 1
            kinds[it.kind] += 1
            it.summary = plain(it.summary) if it.summary_by != "llm" else it.summary
            out.append(it)
    return out


# ---------- the publisher's own description ----------

_META = re.compile(r"<meta\s[^>]*>", re.I)
_ATTR = re.compile(r"""([\w:-]+)\s*=\s*("([^"]*)"|'([^']*)')""")


def page_description(page: str, title: str) -> str:
    """The description a page gives of itself (`og:description` or `description`)."""
    found = {}
    for tag in _META.findall(page[:200_000]):
        attrs = {k.lower(): a or b for k, _v, a, b in _ATTR.findall(tag)}
        name = (attrs.get("property") or attrs.get("name") or "").lower()
        if name in ("og:description", "description") and attrs.get("content"):
            found.setdefault(name, html.unescape(attrs["content"]))
    for name in ("og:description", "description"):
        text = clean_summary(found.get(name, ""), title)
        if len(text.split()) >= 8:  # shorter ones are usually the site's motto
            return text
    return ""


def describe(client: PoliteClient, items: list[NewsItem]) -> None:
    """Fill missing summaries from the linked page, best stories first, where robots.txt
    allows it. Hacker News gives only a title."""
    todo = [i for i in items if not i.summary and "ycombinator.com" not in i.url]
    todo = sorted(todo, key=lambda i: (day_of(i), i.score), reverse=True)[:DESCRIBE]

    def one(it: NewsItem) -> None:
        try:
            r = client.get(it.url, quick=True, cache=False)
        except Exception:  # noqa: BLE001 - a blocked or dead page just has no summary
            return
        if r.status == 200 and (text := page_description(r.text, it.title)):
            it.summary, it.summary_by = text, "page"

    with ThreadPoolExecutor(6) as pool:
        list(pool.map(one, todo))
    # What the page says may tell what the company is.
    tell(todo, headlines.common_words([i.summary for i in items]))


# ---------- LLM (optional) ----------

SYSTEM = (
    "You write a news digest for students looking for tech and startup jobs, in very simple "
    "English a 12-year-old can read. For each "
    "numbered item write a headline (at most 14 words, no hype) that says who did what, and what "
    "the company is if the text says so, and a summary of one or two "
    "short sentences on what happened, in your own words. Use only facts in the item's title and "
    "text. No opinions. "
    'Answer with a JSON list of {"i": number, "headline": string, "summary": string}.'
)
BATCH = 12


def _numbers(text: str) -> set[str]:
    return set(re.findall(r"\d+(?:[.,]\d+)?", text))


def _names(text: str) -> set[str]:
    """Capitalised words that do not start a sentence, plus words with inner capitals."""
    inner = re.findall(r"(?<=[a-z0-9,;:] )[A-Z][\w-]+|\b[a-z]*[A-Z]+[a-z]*[A-Z]\w*", text)
    return {w.lower() for w in inner}


def supported(text: str, source: str) -> bool:
    """No number and no name that the source does not have."""
    known = set(re.findall(r"[\w-]+", source.lower()))
    return not (_numbers(text) - _numbers(source)) and not (_names(text) - known)


def summarize(items: list[NewsItem], llm: LLM | None) -> None:
    """Plain headlines and summaries from an LLM when one is set and the answer is safe."""
    if not llm or not llm.enabled:
        return
    todo = [i for i in items if i.summary_by != "llm"]
    for start in range(0, len(todo), BATCH):
        batch = todo[start : start + BATCH]
        user = "\n".join(f"{i}. {it.title} | {it.summary}" for i, it in enumerate(batch))
        answer = llm.json(SYSTEM, user, max_tokens=2500)
        for row in answer if isinstance(answer, list) else []:
            if not isinstance(row, dict) or not isinstance(row.get("i"), int):
                continue
            if not 0 <= row["i"] < len(batch):
                continue
            it = batch[row["i"]]
            source = f"{it.title} {it.summary} {it.source}"
            text = str(row.get("summary") or "").strip()
            headline = str(row.get("headline") or "").strip().rstrip(".")
            if len(headline) <= 110 and headlines.clear(headline) and supported(headline, source):
                it.headline = headline
            if text and len(text) <= 400 and sentences(text) and supported(text, source):
                it.summary, it.summary_by = text, "llm"


@dataclass
class Report:
    fetched: dict[str, int] = field(default_factory=dict)
    problems: list[str] = field(default_factory=list)


def collect(client: PoliteClient) -> tuple[list[NewsItem], Report]:
    report, items = Report(), []
    targets = [(name, url, from_feed) for name, (_g, url) in FEEDS.items()]
    targets.append(("Anthropic", ANTHROPIC, lambda text, _: from_anthropic(text)))
    targets.append(("Hacker News", HN_FRONT, lambda text, _: from_hn(text)))

    def one(target) -> tuple[str, list[NewsItem], str]:
        name, url, read = target
        try:
            r = client.get(url)
            if r.status != 200:
                return name, [], f"{name}: HTTP {r.status}"
            got = read(r.text, name)
        except Exception as e:  # noqa: BLE001 - one bad source never stops the rest
            return name, [], f"{name}: {type(e).__name__}"
        return name, got, "" if got else f"{name}: read but no items found"

    with ThreadPoolExecutor(6) as pool:
        for name, got, problem in pool.map(one, targets):
            if problem:
                report.problems.append(problem)
            else:
                report.fetched[name] = len(got)
            items += got
    return items, report


def load(path: Path) -> list[NewsItem]:
    """Items of the last run, so stories that left their feed stay for `KEEP_DAYS`."""
    if not path.exists():
        return []
    rows = json.loads(path.read_text(encoding="utf-8")).get("items", [])
    known = set(NewsItem.model_fields) - {"kind"}  # worked out again; older files had other kinds
    return [NewsItem(**{k: v for k, v in r.items() if k in known}) for r in rows]


def refresh(items: list[NewsItem], old: list[NewsItem]) -> list[NewsItem]:
    """New readings win, but keep a summary and headline already written, and the top points."""
    before = {i.id: i for i in old}
    for it in items:
        o = before.pop(it.id, None)
        if not o:
            continue
        if o.summary_by == "llm" or (o.summary and not it.summary):
            it.summary, it.summary_by, it.headline = o.summary, o.summary_by, o.headline
        it.also = o.also
        if (o.points or 0) > (it.points or 0):
            it.points, it.comments, it.discussion = o.points, o.comments, o.discussion
    return items + list(before.values())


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
