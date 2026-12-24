"""Turn a raw post into a row, or say why it is dropped. Rules only, no AI.

Dropped: job seekers, staffing agencies, posts that ask for money, posts with no date or
no role we cover, and jobs tied to a place outside India (remote ones stay unless they
name another region)."""

from __future__ import annotations

import hashlib
import re
from datetime import UTC, datetime, timedelta
from typing import Literal

from pipeline.company_type import SERVICE_NAME, classify, is_famous
from pipeline.enrich import min_years, skills_in
from pipeline.models import Company
from pipeline.posts.dates import date_in_url
from pipeline.posts.model import Post, RawPost
from pipeline.region import INDIA
from pipeline.rules import load_rules
from pipeline.text import html_to_text

# A monthly "Who is hiring?" thread stays current for its month; other posts go stale fast.
MAX_AGE = {"hn": timedelta(days=31)}
DEFAULT_AGE = timedelta(days=14)


def _rx(*parts: str) -> re.Pattern[str]:
    return re.compile("|".join(parts), re.I)


HIRING = _rx(
    r"\b(?:we(?:'re| are)|i(?:'m| am)|is|are|now|actively|also|still)\s+(?:\w+\s+)?hiring\b",
    r"\bhiring\s*(?:[:!|\]\-–—]|for\b|an?\b|our\b|now\b|alert\b|founding|software|senior|junior|"
    r"full|back|front|ai\b|ml\b|sde|freshers?\b|interns?\b|engineers?|developers?)",
    r"#(?:we(?:are)?)?hiring\b",
    r"\bjoin (?:our|the|my) (?:\w+ )?team\b",
    r"\blooking for (?:an? |our |some |\d+ )?(?:\w+[ -]){0,4}"
    r"(?:engineers?|developers?|interns?|generalists?|scientists?|designers?|managers?|"
    r"associates?|analysts?|writers?|marketers?|recruiters?|executives?|editors?)\b",
    r"\bopen (?:roles?|positions?)\b",
    r"\bwe(?:'re| are) (?:building (?:out )?(?:the|our) team|growing (?:the|our) team)\b",
)
SEEKER = _rx(
    r"#?open\s?to\s?work\b",
    r"\[\s*for\s*hire\s*\]",
    r"\bfor hire\b",
    r"\bhire me\b",
    r"\bseeking (?:a |an |new |my )*(?:\w+ ){0,3}(?:role|job|opportunit|position|internship|work)",
    r"\b(?:i am|i'm|i’m|currently|actively) (?:\w+ )?(?:looking|searching|open) (?:for|to) "
    r"(?:a |an |any |my |new |full[- ]time |remote )*(?:\w+ ){0,3}"
    r"(?:roles?|jobs?|opportunit\w+|positions?|internships?|work)\b",
    r"\b(?:any|is any|if any)(?:one|body|\s?company|\s?startup)?(?: here)? (?:is )?hiring\b",
    r"\bany (?:leads|referrals)\b",
    r"\bneed a referral\b",
    r"\bmy (?:resume|cv|portfolio)\b",
    r"\bi was (?:laid off|let go)\b",
)
AGENCY = _rx(
    r"\bstaffing\b",
    r"\brecruit(?:ment|ing) (?:agency|firm|partner|consultan)",
    r"\bplacement (?:agency|firm|consultan)",
    r"\bour (?:esteemed |reputed |direct |us )?clients?\b.{0,40}\b(?:hiring|looking|seeking)",
    r"\b(?:hiring|role|position|opening|requirement)s? (?:for|with) (?:our|a|one of our) "
    r"(?:\w+ ){0,2}clients?\b",
    r"\bon behalf of (?:our|a) client",
    r"\bc2c\b|\bcorp[- ]to[- ]corp\b|\bw2 only\b|\bbench sales\b|\bthird[- ]party payroll\b",
    r"\bend client\b|\bdirect client\b",
)
MONEY = _rx(
    r"\b(?:registration|training|security|processing) (?:fee|deposit)",
    r"\brefundable deposit\b",
    r"\bearn (?:₹|rs\.?|\$)\s?\d+[\d,]* (?:per|a) (?:day|hour)\b",
)
CLOSED = _rx(
    r"\bno longer accepting\b",
    r"\bapplications? (?:are |is )?(?:now )?closed\b",
    r"\b(?:role|position)s? (?:has been |have been |is |are |now )*(?:filled|closed)\b",
)
UNPAID = _rx(
    r"\bunpaid\b",
    r"\bequity[- ]only\b",
    r"\bvolunteer (?:role|position|basis|opportunit\w+)\b|\b(?:a|as) volunteers?\b",
    r"\bhiring (?:\w+ )?campus ambassadors?\b",
    r"\bno (?:pay|salary|stipend)\b",
    r"\bcommission[- ]only\b",
)

# Who wrote it. Someone hiring speaks for the team ("we're", "my team", "DM me"); someone
# passing a job on names the company from outside or asks for a follow.
FIRST_PERSON = _rx(
    r"\bwe(?:['’]?re| are) (?:\w+ ){0,2}(?:hiring|looking|building|growing|expanding|searching)\b",
    r"\bi(?:['’]?m| am) (?:\w+ ){0,2}(?:hiring|building|looking for (?:an? |my |our |someone))",
    r"\b(?:my|our) (?:\w+ ){0,2}(?:team|startup|company|founders?|co-?founders?)\b",
    r"\b(?:join us|join me|work with me|work with us|come build)\b",
    r"\b(?:dm|message|email|mail|ping|write to|reach out to) (?:me|us)\b|\bmy dms\b",
    r"\bwe (?:just )?(?:raised|need|want)\b",
)
PASSED_ON = _rx(
    r"\bfollow (?:me|us|this page|for)\b|\bfor more (?:such )?(?:jobs?|updates|openings)\b",
    r"\b(?:whats\s?app|telegram) (?:group|channel|community)\b|\bt\.me/|chat\.whatsapp",
    r"\b(?:job|hiring) (?:alert|updates?)\b|\boff[- ]campus\b|\bmass hiring\b",
    r"\bcomment (?:[\"“'‘]?\w+[\"”'’]? )?(?:for|to get|below for) (?:the )?(?:link|referral)",
    r"\b(?:tag|share (?:this )?with) (?:a |your |someone|friends)",
)
_SLUG_FIRST = re.compile(
    r"-(?:we-?a?re-(?:\w+-)?(?:hiring|looking|building|growing)|i-?a?m-(?:\w+-)?(?:hiring|looking)|"
    r"my-team|our-team|join-us|join-our|join-my|dm-me)-"
)


# Posters whose name says they fill jobs for others ("shifa-hr", "symphonihr"), and pages that
# only repost job ads ("jobs-and-careers", "fresheroffcampus").
_AGENT = re.compile(r"hr$|(?:^|-)hr-|recruit|staffing|talent-|hiring|consultan|manpower", re.I)
_AD_PAGE = re.compile(
    r"jobs?(?:-|$)|(?:^|-)jobs|jobs(?:app|alert|update)|careers|internship|off-?campus|"
    r"freshers?|himalayasapp|placement",
    re.I,
)
_AUTHOR = re.compile(r"linkedin\.com/posts/([^/_]+)_", re.I)


def _author(url: str) -> str:
    found = _AUTHOR.search(url)
    return found.group(1) if found else ""


def _agent(url: str) -> bool:
    return bool(_AGENT.search(_author(url)))


def is_ad(url: str, text: str = "") -> bool:
    """A repost of a job ad by a page or person that collects followers, not a hiring post."""
    words = _SLUG.search(url)
    ad_words = (
        re.search(r"job-?(?:updates?|alerts?)|off-?campus", words.group(1)) if words else None
    )
    hirer = words and _SLUG_FIRST.search(f"-{words.group(1).lower()}-")
    by_words = bool(ad_words) and not hirer
    return bool(_AD_PAGE.search(_author(url)) or by_words or PASSED_ON.search(text))


def _own_page(url: str, company: str | None) -> bool:
    """A company's own LinkedIn page posting its own job: "/posts/paypayindia_paypay-..."."""
    page, name = _plain(_author(url)), _plain(company or "")
    return len(name) >= 4 and page.startswith(name)


def author_of(url: str) -> str:
    """Whose LinkedIn post it is, as the address says, or "" (only used to count, never kept)."""
    return _author(url).lower()


def _plain(name: str) -> str:
    return re.sub(r"[^a-z0-9]", "", name.lower())


def posted_by(text: str, company: str | None, url: str) -> Literal["hirer", "shared"]:
    """Written by the person or team hiring, or passed on by someone else. A post at a very
    well-known company counts only when the writer names their own team."""
    if _agent(url) or PASSED_ON.search(text):
        return "shared"
    if _own_page(url, company):
        return "hirer"
    if not FIRST_PERSON.search(text):
        return "shared"
    if company and _famous(company) and not re.search(r"\b(?:my|our) (?:\w+ )?team\b", text, re.I):
        return "shared"
    return "hirer"


def posted_by_link(url: str, company: str | None) -> Literal["hirer", "shared"]:
    """The same from a LinkedIn address alone, which holds the post's first words."""
    m = _SLUG.search(url)
    words = f"-{m.group(1).lower()}-" if m else ""
    first = _SLUG_FIRST.search(words) or _own_page(url, company)
    return "hirer" if first and not _agent(url) and not (company and _famous(company)) else "shared"


REMOTE = _rx(r"\bremote\b", r"\bwork from (?:home|anywhere)\b", r"\bwfh\b")
OFFICE = re.compile(r"\bon-?site\b|\bhybrid\b|\bin[- ](?:person|office)\b", re.I)
NOT_REMOTE = _rx(r"\b(?:no|not|non)[- ]remote\b", r"\bremote\s*[:=]?\s*no\b", r"\bon-?site only\b")
WORLDWIDE = _rx(
    r"\bworld-?wide\b",
    r"\banywhere in the world\b",
    r"\bremote[^|.\n]{0,25}\b(?:global(?:ly)?|anywhere|international|any time ?zone|apac|asia)\b",
    r"\b(?:global(?:ly)?|fully distributed|anywhere)[^|.\n]{0,15}\bremote\b",
)
# Case matters: "US" is a country, "us" is not.
_REGION = (
    r"(?:U\.?S\.?A?\b|United States|North America|Americas|Canada|E\.?U\.?\b|Europe(?:an)?|"
    r"U\.?K\.?\b|EMEA|LATAM|Latin America|Germany|France|Spain|Poland|Australia|Israel|CET|"
    r"[EP]S?T\b|[EPC]T\b|Ireland|Netherlands|Switzerland|Brazil|Mexico|Japan|Singapore|NYC|SF\b)"
)
REGION_ONLY = re.compile(
    rf"(?i:\bremote)[^|.\n]{{0,45}}\b{_REGION}|\b{_REGION}[^|.\n]{{0,20}}(?i:\bremote\b)|"
    rf"\b{_REGION}[- ](?i:only|based|residents?|citizens?)\b|"
    r"(?i:\b(?:must|need to) (?:be |live |reside )+(?:\w+ )?in the )(?:US|U\.S\.|UK|EU)\b|"
    r"(?i:authorized to work in the )(?:US|U\.S\.|United States|UK)"
)
# "Worldwide: US / Canada / Europe": a list of places after the word is the real limit.
WORLD_LIST = re.compile(r"\bworld-?wide\s*:([^|)\n]{4,80})", re.I)
# "GMT-8 to GMT+2": India is at GMT+5:30.
HOURS = re.compile(
    r"\b(?:GMT|UTC)\s*([+-]\s*\d{1,2})(?::\d\d)?\s*(?:to|and|through|-|–)\s*(?:GMT|UTC)?\s*([+-]\s*\d{1,2})",
    re.I,
)


def shuts_out_india(text: str) -> bool:
    """The post gives a list of places or a range of time zones that leaves India out."""
    places = WORLD_LIST.search(text)
    if (
        places
        and FOREIGN.search(places.group(1))
        and not re.search(r"india|asia|apac|anywhere", places.group(1), re.I)
    ):
        return True
    hours = HOURS.search(text)
    if not hours:
        return False
    low, high = sorted(int(h.replace(" ", "")) for h in hours.groups())
    return not low <= 5 <= high  # India is at +5:30, inside a range that ends at +5 or +6


FOREIGN = re.compile(
    rf"\b{_REGION}|\b(?:San Francisco|Bay Area|New York|Seattle|Austin|Boston|London|Berlin|"
    r"Paris|Amsterdam|Toronto|Vancouver|Dublin|Sydney|Melbourne|Dubai|Tel Aviv|Los Angeles|"
    r"Chicago|Denver|Palo Alto|Mountain View|Munich|Zurich|Stockholm|Barcelona|Madrid|Lisbon|"
    r"Tokyo|Jakarta|Manila|Lagos|Nairobi|Pakistan|Lahore|Karachi|Philippines|UAE|Bangladesh)\b|"
    r"\b[A-Z][A-Za-z]+, [A-Z]{2}\b"  # "Austin, TX"
)

# ---------- roles ----------

_MOD = (
    r"founding|senior|sr\.?|junior|jr\.?|lead|staff|principal|associate|software|full[- ]?stack|"
    r"back[- ]?end|front[- ]?end|ai|ml|ai/ml|ml/ai|machine learning|deep learning|llms?|gen[- ]?ai|"
    r"generative ai|agentic|data|product|platform|infra(?:structure)?|devops|cloud|mobile|android|"
    r"ios|flutter|react(?:\.?js)?(?: native)?|next\.?js|node(?:\.?js)?|python|java(?:script)?|"
    r"golang|go|rust|typescript|web|embedded|applied|research|forward[- ]deployed|solutions?|"
    r"security|nlp|computer vision|systems?|distributed systems|robotics|c\+\+|\.net|ruby|rails|"
    r"django|kotlin|swift|site reliability|graduate|trainee|summer|analytics|gen|quant|firmware"
)
_NOUN = (
    r"(?:engineering |development |developer |engineer |science )?interns?(?:hips?)?|"
    r"engineers?|developers?|scientists?|programmers?|architects?|analysts?"
)
ROLE = re.compile(
    rf"(?<![\w/])((?:(?:{_MOD})[\s/&,-]+){{1,5}}(?:{_NOUN}))(?!\w)|"
    r"\b(founder[’']?s?[’']? office(?: (?:intern|associate|analyst))?|chief of staff|"
    r"sde(?:[- ]?(?:1|2|3|i{1,3}))?(?: interns?)?|swe interns?|"
    r"members? of (?:the )?technical staff|"
    r"(?:founding |startup |technical )generalist|associate product manager)\b",
    re.I,
)
# Jobs outside software, as posts name them. The word before may say which kind.
_KIND = (
    r"senior|sr\.?|junior|jr\.?|lead|head of|associate|assistant|founding|product|growth|brand|"
    r"digital|performance|content|social media|marketing|sales|business|inside|enterprise|visual|"
    r"graphic|motion|ui/?ux|ux/?ui|ui|ux|web|customer|client|account|community|talent|people|hr|"
    r"human resources?|finance|financial|accounts?|operations?|ops|strategy|program|project|"
    r"category|supply chain|legal|video|technical|partnerships?|office|executive|key|chief|qa|"
    r"quality|test|automation"
)
OTHER_ROLE = re.compile(
    rf"(?<![\w/])((?:(?:{_KIND})[\s/&,-]+){{1,3}}(?:managers?|associates?|executives?|analysts?|"
    r"interns?(?:hips?)?|designers?|writers?|editors?|strategists?|specialists?|"
    r"coordinators?|marketers?|accountants?|testers?|recruiters?|assistants?|"
    r"representatives?|generalists?|researchers?)|"
    r"(?:graphic |product |ui/ux )?designers?|copywriters?|recruiters?|accountants?|"
    r"video editors?|business development(?: (?:associate|executive|manager|intern))?|"
    r"(?:customer success|founder[’']?s?[’']? associate|sdr|bdr|bde|apm)s?)(?!\w)",
    re.I,
)
SKIP_KEYS: set[str] = set()
SENIOR = _rx(r"\b(?:senior|sr\.?|lead|staff|principal|architect|sde[- ]?(?:3|iii))\b")
FRESHER = _rx(
    r"\bfreshers?\b", r"\bnew[- ]grads?\b", r"\binterns?(?:hips?)?\b", r"\b2026 (?:batch|grad)",
    r"\bbatch (?:of )?2026\b", r"\bentry[- ]level\b", r"\b0\s?[-–]\s?[12]\s?(?:years?|yrs?)",
    r"\bno experience (?:needed|required)\b",
)  # fmt: skip
NEW_GRADS = _rx(r"\bnew[- ]grads?\b|\brecent graduates?\b|\bfreshers?\b")
_CAPITALS = "ai ml sde swe nlp llm ii iii hr ui ux ui/ux ux/ui qa seo sdr bdr bde apm"
_UPPER = {w: w.upper() for w in _CAPITALS.split()}
_CASED = _UPPER | {
    "ai/ml": "AI/ML",
    "ml/ai": "ML/AI",
    "genai": "GenAI",
    "ios": "iOS",
    "devops": "DevOps",
    "fullstack": "Full-stack",
    "typescript": "TypeScript",
    "javascript": "JavaScript",
    "of": "of",
    ".net": ".NET",
}


_URL = re.compile(r"https?://\S+")


def _tidy_role(text: str) -> str:
    text = re.sub(r"\s+", " ", text.replace("’", "'")).strip(" ,/&-")
    text = re.sub(r"(?i)\bsde-?(i{1,3}|\d)\b", r"SDE \1", text)
    text = re.sub(r"(?i)\bsr\b\.?", "Senior", text)
    text = re.sub(r"(?i)\bjr\b\.?", "Junior", text)
    text = re.sub(
        r"(?i)\b(engineer|developer|scientist|programmer|architect|analyst|manager|associate|"
        r"executive|designer|writer|editor|specialist|recruiter|accountant|intern)s\b",
        r"\1",
        text,
    )
    text = re.sub(r"(?i)\binterns?(hips?)?\b", "Intern", text)
    out = [_CASED.get(w.lower(), w if w[:1].isupper() else w.capitalize()) for w in text.split()]
    # An all-capitals post ("SOFTWARE ENGINEER") reads better in title case.
    return " ".join(w.capitalize() if len(w) > 5 and w.isupper() else w for w in out)


def _keys(role: str) -> list[str]:
    """Role keys (data/match_rules.json); an intern title is judged by its field."""
    low = role.lower()
    keys = [r.key for r in load_rules().roles if r.title.search(low)]
    if "product_manager" in keys and re.search(r"\b(?:associate|assistant) manager\b", low):
        keys.remove("product_manager")
    if not keys and re.search(r"\b(?:engineer|developer|programmer|swe)", low):
        keys = ["software"]
    return [k for k in keys if k not in SKIP_KEYS]


def roles_in(text: str) -> list[str]:
    """Roles named in the text, tidied, in order, each once. Software roles need a role key;
    other jobs ("Operations Associate") are shown under their own name when no key fits."""
    found: list[tuple[int, int, str]] = []
    for m in ROLE.finditer(text):
        role = _tidy_role(m.group(1) or m.group(2))
        if _keys(role):
            found.append((*m.span(), role))
    for m in OTHER_ROLE.finditer(text):
        if not any(a < m.end() and m.start() < b for a, b, _ in found):
            found.append((*m.span(), _tidy_role(m.group(1))))
    out: dict[str, str] = {}
    for _a, _b, role in sorted(found):
        out.setdefault(re.sub(r"[^a-z]", "", role.lower()), role)
    return list(out.values())


# ---------- company and place ----------

_NAME = r"([A-Z][\w&.'’-]*(?:\s+[A-Z][\w&.'’-]*){0,3})"
_BEFORE_AT = r"(?i:hiring|build(?:ing)?|join(?: us)?|team|role|engineer|developer|intern)"
COMPANY = [
    re.compile(
        rf"{_NAME}(?:\s+\((?:YC [A-Z]\d\d|[\w.]+)\))?\s+(?:[Ii]s|[Aa]re)\s+(?:\w+\s+)?[Hh]iring"
    ),
    re.compile(rf"{_BEFORE_AT} (?:at|@) {_NAME}"),
    re.compile(rf"\b[Aa]t\s+{_NAME},?\s+(?:we|We)\b"),
    re.compile(rf"(?i:company|organi[sz]ation|startup)\s*(?:name)?\s*[:\-–]\s*{_NAME}"),
    re.compile(rf"\b[Jj]oin\s+{_NAME}"),
]
NOT_NAMES = {
    "we", "i", "our", "the", "my", "this", "hiring", "dm", "apply", "linkedin", "india",
    "remote", "bengaluru", "bangalore", "hyderabad", "pune", "mumbai", "delhi", "us", "ai",
    "who", "now", "startup", "team", "company", "x", "twitter", "reddit", "he", "she", "they",
    "technology", "links", "link", "inc", "clients", "job", "jobs", "freshers", "interns", "role",
    "everyone", "someone", "anyone", "yc", "it", "a", "an", "and", "hey", "please",
}  # fmt: skip


def tidy_company(name: str) -> str | None:
    """ "Hyderabad. RIDDHI" -> "RIDDHI", "Cisco Position" -> "Cisco"; None: not a name."""
    name = re.sub(r"^.*\.\s+|\s+(?:Position|Role|Team|Careers)$", "", name).strip()
    bad = name.lower() in NOT_NAMES or re.search(r"whats\s?app|telegram|channel", name, re.I)
    return None if len(name) < 2 or bad else name


def company_in(text: str) -> str | None:
    for pattern in COMPANY:
        for m in pattern.finditer(text):
            name = m.group(1).strip(" .,'’-")
            words = name.split()
            while words and words[-1].lower() in {
                "is",
                "are",
                "we",
                "as",
                "to",
                "and",
                "in",
                "for",
            }:
                words.pop()
            name = tidy_company(" ".join(words)) or ""
            if len(name) > 1 and name.lower() not in NOT_NAMES and not ROLE.search(name):
                return name[:60]
    return None


_SLUG = re.compile(r"linkedin\.com/posts/[^/_]+_([\w-]+?)-(?:activity|share|ugcpost)-", re.I)


def company_in_link(url: str) -> str | None:
    """LinkedIn puts the post's first words in its address: "citi-is-hiring-...",
    "...-at-quickhyre"."""
    m = _SLUG.search(url)
    if not m:
        return None
    words = m.group(1).lower()
    found = re.match(r"((?:[a-z0-9]+-){0,2}[a-z0-9]+)-is-(?:now-|actively-)?hiring\b", words)
    found = found or re.search(r"-at-([a-z0-9]+)$", words)
    name = found.group(1).replace("-", " ") if found else ""
    bad = set(name.split()) & (NOT_NAMES | {"client", "clients", "friend", "team", "scale"})
    return name.title() if len(name) > 2 and not bad and not ROLE.search(name) else None


def india_place(text: str) -> str | None:
    """ "Bengaluru" or "Hyderabad, Pune" or "India": the places in India a text names."""
    found = list(dict.fromkeys(m.group(0).title() for m in INDIA.finditer(text)))
    cities = [c for c in found if c != "India"]
    cities = list(dict.fromkeys("Bengaluru" if c == "Bangalore" else c for c in cities))
    return ", ".join(cities[:2]) or (found[0] if found else None)


def _famous(name: str) -> bool:
    plain = re.sub(r"[^a-z0-9]", "", name.lower()) or "x"
    return is_famous(Company(id=f"{plain}.invalid", name=name))


def is_service(name: str) -> bool:
    """On the hand-checked list, or named like one ("... IT Solutions", "... Consulting")."""
    if re.search(r"\bit (?:solutions|services)\b", name, re.I):
        return True
    plain = re.sub(r"[^a-z0-9]", "", name.lower()) or "x"
    return classify(Company(id=f"{plain}.invalid", name=name), []).type == "service" or bool(
        SERVICE_NAME.search(name)
    )


# ---------- the whole post ----------


def _hn_header(text: str) -> tuple[str | None, str]:
    """ "Acme (YC S24) | Founding Engineer | Remote (India) | ..." -> (company, header)."""
    head = text.split("\n", 1)[0]
    if "|" not in head and len(re.findall(r"\s[–—-]\s", head)) >= 2:
        head = re.sub(r"\s[–—-]\s", " | ", head)
    if "|" not in head:
        return None, ""
    head = head[:300]  # some posts put everything in one paragraph
    name = re.sub(r"\s*[(\[<].*|\s*https?:.*|\s+-\s.*", "", head.split("|")[0]).strip()
    return (name[:60] or None), head


def fingerprint(company: str | None, role: str, text: str) -> str:
    """The same company and role is the same post, wherever it was shared; with no company
    name, the same opening words are."""
    if company:
        base = re.sub(r"[^a-z0-9]", "", company.lower()) + "|" + re.sub(r"\W", "", role.lower())
    else:
        base = " ".join(re.findall(r"[a-z0-9]+", text.lower())[:25])
    return hashlib.sha1(base.encode()).hexdigest()[:12]


def read(raw: RawPost, now: datetime) -> tuple[Post | None, str]:
    """(post, fingerprint), or (None, why it was dropped)."""
    # Hacker News opens paragraphs with <p> and never closes them.
    text = html_to_text(raw.text.replace("<p>", "\n")) if "<" in raw.text else raw.text.strip()
    thread = raw.via == "hn"
    company, head = _hn_header(text) if thread else (None, "")
    if thread and not head:
        return None, "no company line"
    whole = f"{raw.title}\n{text}".strip()

    posted = date_in_url(raw.url) or raw.posted_at
    if not posted:
        return None, "no date"
    posted = posted.astimezone(UTC)
    if now - posted > MAX_AGE.get(raw.site, DEFAULT_AGE):
        return None, "too old"
    if posted - now > timedelta(hours=2):
        return None, "date in the future"
    if SEEKER.search(whole):
        return None, "job seeker"
    if not thread and not HIRING.search(whole):
        return None, "not a hiring post"
    if AGENCY.search(whole):
        return None, "agency"
    if MONEY.search(whole):
        return None, "asks for money"
    if CLOSED.search(whole):
        return None, "closed"
    if UNPAID.search(whole):
        return None, "unpaid"
    if not thread and is_ad(raw.url, whole):
        return None, "job ad passed on"

    # A thread post names its roles in its first line; the rest often names other people's.
    roles = (roles_in(_URL.sub(" ", head)) if thread else roles_in(raw.title)) or roles_in(
        _URL.sub(" ", whole)
    )
    if not roles:
        return None, "no role we cover"
    open_roles = [r for r in roles if not SENIOR.search(r)]
    if SENIOR.search(roles[0]) and open_roles:
        roles = [*open_roles, *(r for r in roles if r not in open_roles)]

    where = head if thread else whole
    india = india_place(where)
    remote = bool(REMOTE.search(where)) and not NOT_REMOTE.search(where)
    # "Remote (US or India)" is open to India, so India wins over a region limit.
    wide = bool(WORLDWIDE.search(where))
    if not india and (shuts_out_india(where) or (not wide and REGION_ONLY.search(where))):
        return None, "another region only"
    # "London | hybrid, partly remote" and "SF | onsite (remote for the right person)".
    if remote and not wide and OFFICE.search(where) and FOREIGN.search(where):
        remote = False
    if not india and not remote and (thread or FOREIGN.search(where)):
        return None, "outside India"

    years = min_years(whole)
    grads = (
        thread and NEW_GRADS.search(head) and not re.search(r"\bno (?:new|recent)\b", head, re.I)
    )
    if grads:  # "New grads who have shipped AI features + Principal engineers"
        level = "fresher"
    elif not open_roles or (years is not None and years >= 3):
        level = "senior"
    elif FRESHER.search(whole) or years == 0:
        level = "fresher"
    else:
        level = "open"
    company = company or company_in(whole) or company_in_link(raw.url)
    if company and is_service(company):
        return None, "service company"
    # Hacker News keeps the post number after "?"; elsewhere that part is only tracking.
    address = raw.url if raw.site == "hn" else raw.url.split("?")[0]
    post = Post(
        id=hashlib.sha1(address.encode()).hexdigest()[:12],
        site=raw.site,
        via=raw.via,
        url=raw.url,
        role=roles[0],
        more_roles=len(roles) - 1,
        company=company,
        place=india,
        remote=remote,
        remote_open=remote and (wide or bool(india)),
        by="hirer" if raw.site in ("hn", "reddit") else posted_by(whole, company, raw.url),
        level=level,
        keys=sorted({k for r in roles for k in _keys(r)}),
        skills=skills_in(whole)[:8],
        posted_at=posted,
        found_at=now,
    )
    return post, fingerprint(company, roles[0], text)
