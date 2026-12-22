"""Tech news: what people in tech are talking about, above all AI.

Sources are official feeds and APIs (docs/opportunities-and-news.md has each one and its
robots.txt): AI labs, developer tools, tech press, and Hacker News. Each run:

1. reads every source and keeps the last `KEEP_DAYS` days, adding earlier runs' items;
2. merges stories told by several sources into one, led by the official announcement;
3. sorts each story into a kind (release, ai, dev, tech, india) and scores it, so major AI
   releases come first and Indian funding news stays small;
4. keeps the best `PER_DAY` stories of each day (India time).

Summaries are the publisher's own whole sentences, never cut. With an LLM set, it writes a
plain headline and one or two sentences, and an answer with a number or a name that is not
in the source is thrown away.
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

from pipeline.http import PoliteClient
from pipeline.llm import LLM
from pipeline.startups.rss import parse_feed
from pipeline.text import html_to_text

Group = Literal["lab", "dev", "press", "people", "india", "hn"]
Kind = Literal["release", "ai", "dev", "tech", "india"]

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
PER_DAY = 25
PER_SOURCE_DAY = 6  # no single source fills a day
INDIA_DAY = 3
DESCRIBE = 25  # pages asked for their own description, per run


class NewsItem(BaseModel):
    id: str
    title: str
    url: str
    source: str
    published: datetime | None = None
    summary: str = ""
    summary_by: str = ""  # "feed", "page" or "llm"
    kind: Kind = "tech"
    also: list[dict[str, str]] = Field(default_factory=list)  # other sources of the story
    points: int | None = None  # Hacker News only
    comments: int | None = None
    discussion: str | None = None  # HN thread
    headline: str | None = None  # a plainer headline, from the LLM only
    score: float = 0


def item_id(url: str, title: str) -> str:
    return hashlib.sha1((url or title).encode()).hexdigest()[:12]


# ---------- summaries ----------

SUMMARY_MAX = 300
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
        if len(s) > SUMMARY_MAX + 100:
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
    r"open[- ]sourc|now (?:generally )?available|is here\b|available (?:today|now))",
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
FUNDING = _rx(
    r"\brais(?:es|ed|ing)\b",
    r"\bfunding\b",
    r"\bseries [a-f]\b",
    r"\bseed round\b",
    r"\bipo\b|\bdrhp\b",
    r"\bvaluation\b",
    r"\b(?:fy\d\d|q[1-4])\b.*\b(?:loss|profit|revenue)\b|\b(?:loss|profit|revenue)\b.*\bfy\d\d\b",
    r"\b(?:stock|shares?)\b.*\b(?:falls?|rises?|surge|slump|tank|jump)",
    r"\bacqui(?:re|res|red|sition)\b",
)
# Shopping, reviews and culture pieces the general tech press also runs.
OFF_TOPIC = _rx(
    r"\bdeals?\b.*(?:\$|\boff\b|\bbest\b|\bsale\b)|\bbest\b.*\bdeals?\b|\$\d+ off\b|\bon sale\b",
    r"\bgift (?:guide|ideas)\b|\bgifts? for\b",
    r"\breview:|\breview$|^review\b",
    r"\b(?:movie|trailer|season \d|episode|netflix|disney|hbo|marvel|star wars|box office)\b",
    r"\bhow to watch\b|\bhoroscope\b|\bwordle\b|\bweekly (?:roundup|digest)\b",
    r"\bthis day in\b|\bpodcast\b|& more$|\band more$",
    r"\b(?:supercar|coupe|sedan|race car|styling|test drive)\b",
    r"\bmy (?:new )?favou?rite\b|\baccessor(?:y|ies)\b|\bhands[- ]on\b|\bwe tested\b",
)
# General outlets also cover cars, health, food and politics; keep what is about technology.
TECH = _rx(
    r"\b(?:software|tech|app|apps|platform|fintech|insurtech|healthtech|edtech|saas|cloud|cyber\w*|"
    r"data cent(?:er|re)s?|semiconductors?|chips?|upi|payments?|isro|satellite|robot\w*|drones?|"
    r"internet|broadband|5g|quantum|digital|online|engineers?|browsers?|web|websites?|computers?|"
    r"computing|phones?|laptops?|encrypt\w*|hack\w*|malware|vulnerabilit\w+|privacy|passwords?|"
    r"startups?|coders?|coding|algorithms?|google|apple|microsoft|meta|amazon|aws|intel|amd|arm|"
    r"tsmc|qualcomm|tesla|spacex|samsung|ibm|oracle|netflix|spotify|tiktok|instagram|whatsapp|"
    r"youtube|android|ios|iphone|windows|macos|bing|search engines?)\b"
)
HN_ANY_TOPIC = 300
# Lab blogs mix news with customer stories ("How Brex is testing ...", "Qodo reviews ...").
ANNOUNCES = _rx(
    r"^(?:introducing|announcing|launching|meet)\b",
    r"\b(?:releas(?:e|es|ed|ing)|now available|open[- ]sourc(?:e|ing)|next generation|"
    r"updat(?:e|es|ed|ing))\b",
)
KIND_POINTS = {"release": 70, "ai": 35, "dev": 25, "tech": 15, "india": 0}


def model_key(title: str) -> str:
    """ "Claude Opus 5.6" -> "claude56": one key for every headline about that release."""
    m = MODEL.search(title)
    if not m:
        return ""
    version = re.search(r"\d+(?:\.\d+)*", m["rest"])
    return m["family"].lower().replace("-", "") + version.group(0).replace(".", "")


def kind_of(it: NewsItem) -> Kind:
    group = GROUPS.get(it.source, "press")
    text = f"{it.title} {it.summary}"
    named = model_key(it.title)
    if named and (LAUNCH.search(text) or (group in ("lab", "hn") and len(it.title.split()) <= 6)):
        return "release"
    if group == "lab" and re.match(r"(?:introducing|announcing)\b", it.title, re.I):
        return "release" if MODEL.search(text) else "ai"
    if AI.search(it.title) or (group == "lab" and AI.search(text)):
        return "ai"
    if group == "india":
        return "india"
    if group == "dev" or DEV.search(it.title):
        return "dev"
    return "ai" if group == "lab" else "tech"


def score(it: NewsItem) -> float:
    """How much of tech is talking about it. Age is not scored: each day is its own list."""
    group = GROUPS.get(it.source, "press")
    points = KIND_POINTS[it.kind] + min(45, (it.points or 0) / 15) + 14 * len(it.also)
    if group == "lab" and it.kind != "release":
        points += 25 if ANNOUNCES.search(it.title) else -12
    elif group == "lab":
        points += 12
    if it.kind == "release" and re.search(r"\bhow\b|\bwhy\b|\bwith\b.*\busing\b", it.title, re.I):
        points -= 25  # a story about using the model, not its release
    if FUNDING.search(it.title):
        points -= 20
    return round(points, 1)


# ---------- merging ----------

LEAD_ORDER = {"lab": 0, "dev": 1, "press": 2, "people": 3, "hn": 4, "india": 5}


def plain_url(url: str) -> str:
    return re.sub(r"^https?://(?:www\.)?", "", url.split("?")[0].split("#")[0]).rstrip("/").lower()


TIERS = re.compile(r"\b(?:opus|sonnet|haiku|fable|gemini|gemma|gpt|sora|veo|grok|llama)\b", re.I)


def one_launch(official: NewsItem, press: NewsItem) -> bool:
    """A lab's own release and a story about it that gives no version: "Anthropic releases
    new Sonnet and Opus models"."""
    if official.kind != "release" or GROUPS.get(official.source) != "lab":
        return False
    lab = official.source.split()[0].lower()  # "Google DeepMind", "Google AI" -> google
    named = lab in press.title.lower() and LAUNCH.search(press.title)
    if not named or model_key(press.title) or GROUPS.get(press.source) != "press":
        return False
    ours = {w.lower() for w in TIERS.findall(official.title)}
    theirs = {w.lower() for w in TIERS.findall(press.title)}
    return bool(theirs) and theirs <= ours


def is_same(a: NewsItem, b: NewsItem) -> bool:
    if plain_url(a.url) == plain_url(b.url) and "ycombinator" not in a.url:
        return True
    if not a.published or not b.published:
        return False
    if abs(a.published - b.published) > timedelta(days=2):
        return False
    if same_story(title_words(a.title), title_words(b.title)):
        return True
    if one_launch(a, b) or one_launch(b, a):
        return True
    key = model_key(a.title)
    return bool(key) and key == model_key(b.title) and a.kind == b.kind == "release"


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
    return out


def day_of(it: NewsItem) -> str:
    assert it.published
    return f"{it.published.astimezone(IST):%Y-%m-%d}"


def rank(items: list[NewsItem], now: datetime) -> list[NewsItem]:
    """Newest day first; inside a day the biggest stories first."""
    fresh = []
    for it in items:
        if not it.title or not it.published or not it.url:
            continue
        age = now - it.published
        if age > timedelta(days=KEEP_DAYS) or age < timedelta(hours=-12):
            continue
        it.published = min(it.published, now)
        if OFF_TOPIC.search(it.title):
            continue
        it.kind = kind_of(it)
        # Hacker News decides for itself what is worth talking about.
        off_topic = it.kind in ("india", "tech") and not TECH.search(f"{it.title} {it.summary}")
        if off_topic and (it.points or 0) < HN_ANY_TOPIC:
            continue
        fresh.append(it)
    days: dict[str, list[NewsItem]] = {}
    for it in merge(fresh):
        it.score = score(it)
        days.setdefault(day_of(it), []).append(it)
    out = []
    for day in sorted(days, reverse=True):
        per: Counter[str] = Counter()
        kept = 0
        for it in sorted(days[day], key=lambda i: -i.score):
            group = "india" if GROUPS.get(it.source) == "india" else it.source
            cap = INDIA_DAY if group == "india" else PER_SOURCE_DAY
            if it.source == "Hacker News":
                cap = 10
            if per[group] >= cap or kept >= PER_DAY:
                continue
            per[group] += 1
            kept += 1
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


# ---------- LLM (optional) ----------

SYSTEM = (
    "You write a tech news digest for software engineers, in plain simple English. For each "
    "numbered item write a headline (at most 12 words, no hype) and a summary of one or two "
    "short sentences: what happened and why it matters. Use only facts in the item's title and "
    "text. If the text does not say why it matters, say only what happened. No opinions. "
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
            if headline and len(headline) <= 110 and supported(headline, source):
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
    return [NewsItem(**{k: v for k, v in r.items() if k in NewsItem.model_fields}) for r in rows]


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
