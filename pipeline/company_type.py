"""Product vs service company (PRD 6.5), plus the "famous" flag.

Order: the hand-checked lists in `data/company_signals.yaml`, then what the company calls
itself in its own posts ("Acme is a global consulting firm"), then keyword signals in its
name and posts. Weak or mixed signals stay "unknown". The reason is always kept.
"""

from __future__ import annotations

import re
from dataclasses import dataclass
from functools import lru_cache
from pathlib import Path

import yaml

from pipeline.config import DATA_DIR
from pipeline.models import Company, CompanyType
from pipeline.text import plain_letters

SIGNALS_FILE = DATA_DIR / "company_signals.yaml"

SERVICE_NAME = re.compile(
    r"\b(consult(ing|ancy|ants)|outsourc\w*|staffing|infotech|infosystems|it services|"
    r"technologies pvt|softech|digital agency|recruit(ment|ing))\b",
    re.I,
)


def _rx(*parts: str) -> re.Pattern[str]:
    return re.compile("|".join(parts), re.I)


SERVICE_TEXT = {
    "works for clients": _rx(
        r"\bour (global |enterprise |fortune 500 )?clients\b",
        r"\bclient (site|projects?|engagements?)\b",
    ),
    "mentions offshore delivery": _rx(
        r"\boffshore\b", r"\bonsite[- ]offshore\b", r"delivery cent(er|re)"
    ),
    "staff augmentation": _rx(
        r"staff augmentation",
        r"\bcontract[- ]to[- ]hire\b",
        r"\bon behalf of (our|a) client",
        r"for one of (our|the|\w+['’]s|the \w+['’]s) clients",
    ),
    "calls itself a services firm": _rx(
        r"\b(it|software|technology|digital) (services|consulting|consultancy) "
        r"(company|firm|provider)",
        r"\bservice[- ]based\b",
        r"\bour (consulting )?firm\b",
        r"\b(full[- ]service|marketing|creative|design|digital|advertising) agency\b",
    ),
}
PRODUCT_TEXT = {
    "talks about its own product": _rx(r"\bour (own )?(product|platform|app|software)\b"),
    "SaaS": _rx(r"\bsaas\b"),
    "venture backed": _rx(
        r"\bbacked by\b",
        r"\bseries [a-e]\b",
        r"\bseed (round|funding|stage)\b",
        r"\braised \$",
        r"\by combinator\b",
        r"\bventure[- ]backed\b",
    ),
    "has users or customers of its own": _rx(
        r"\b(millions? of|\d+[km+]* )(users|customers|businesses)\b"
    ),
}


# What a company calls itself, right after "Acme is a ...". Service words are looked for
# first: "an AI-native consulting firm" is a consulting firm.
SELF_SERVICE = re.compile(
    r"\bconsultancy\b|\bagency\b"
    r"|\b(consulting|advisory)\b[^.]{0,60}\b(firm|company|partner|organi[sz]ation)\b"
    r"|\b(staffing|recruit(ing|ment)|outsourcing|professional services|talent solutions)"
    r" (firm|company|agency|partner|provider|services)\b"
    r"|\b(it|technology|digital|engineering|managed|business process|design|cloud)"
    r" (services|solutions) (firm|company|provider|partner|organi[sz]ation)\b"
    r"|\bsystems? integrator\b"
    r"|\b(software|product|app|web) development (company|firm|partner)\b"
    r"|\b(product|software|digital|technology)( and product)?"
    r" (engineering|services) (company|firm)\b",
    re.I,
)
SELF_PRODUCT = re.compile(
    r"\b(platform|saas|software[- ]as[- ]a[- ]service|marketplace|operating system|fintech|"
    r"app|database|neobank|edtech|healthtech|insurtech|semiconductor|robotics|"
    r"(software|product|data|security|cybersecurity|ai|infrastructure|technology|tech|"
    r"payments|gaming|biotech|medical device|hardware|chip|space|drone)[- ]?(first )?"
    r"(company|startup|start-up|leader|provider)|research lab|ai lab|"
    r"(data|context|infrastructure|identity|payments|trust|security) layer|infrastructure for|"
    r"suite of (products|tools)|ai (agents|models|workforce))\b",
    re.I,
)
# The sentence is about a team, a role or an ambition, not the company.
NOT_A_KIND = re.compile(r"^(an? |the )?(\S+ ){0,3}(team|group|role|place|community|member)\b", re.I)
LEGAL_ENDING = re.compile(r"[\s,]+(inc|ltd|limited|pvt|private|llc|gmbh|corp)\b\.?", re.I)
MIN_SHARE = 0.2  # a service keyword counts when this share of the posts has it


@dataclass(frozen=True)
class TypeResult:
    type: CompanyType
    reason: str


@lru_cache(maxsize=2)
def _lists(path: Path = SIGNALS_FILE) -> tuple[frozenset[str], frozenset[str], frozenset[str]]:
    data = yaml.safe_load(path.read_text(encoding="utf-8")) or {}
    low = lambda names: frozenset(n.lower() for n in names or [])  # noqa: E731
    return low(data.get("service")), low(data.get("famous")), low(data.get("product"))


@lru_cache(maxsize=2)
def _agencies(path: Path = SIGNALS_FILE) -> frozenset[str]:
    data = yaml.safe_load(path.read_text(encoding="utf-8")) or {}
    return frozenset(n.lower() for n in data.get("agency") or [])


def _listed(company: Company, names: frozenset[str]) -> bool:
    name = company.name.lower().strip()
    if name in names:
        return True
    first = company.id.split(".")[0]
    if first in {n.replace(" ", "") for n in names}:
        return True
    # "Infosys Limited", "Accenture India": the listed name plus a suffix.
    return any(name.startswith(n + " ") for n in names if len(n) > 3)


# "Our client is a deep-tech startup ...", "This role is for one of our clients": the post is
# for another company. Not "on behalf of our clients", which describes many products.
FOR_A_CLIENT = re.compile(
    r"\b(this|the) (role|position|job|opening) is (for|with) (one of )?(our|[\w.&]+['’]s) "
    r"(\w+ ){0,2}clients?\b"
    r"|\bfor one of our (\w+ ){0,2}clients\b"
    r"|\bour client( is\b|, an? )"
    r"|\babout (the |our )?client\b"
    r"|\bon behalf of (our|a) client\b",
    re.I,
)
AGENCY_SHARE = 0.4  # of a company's posts
AGENCY_POSTS = 3  # at least this many such posts: one odd post proves nothing


def is_agency(texts: list[str]) -> bool:
    """A staffing or recruiting agency, judged by its posts: many are for its clients. Those
    are not jobs at the company, so the site does not show them (CLAUDE.md: a company's own
    jobs only)."""
    hits = sum(bool(FOR_A_CLIENT.search(plain_letters(t))) for t in texts)
    return hits >= AGENCY_POSTS and hits >= AGENCY_SHARE * len(texts)


# "RM Staffing B.V.", "Kendrick Recruitment": the name says it, whatever the posts say.
AGENCY_NAME = re.compile(
    r"\b(staffing|recruit(ment|ers|ing)|manpower|head\s?hunt(ers?|ing)|talent solutions)\b"
    r"|\bexecutive search\b"
    r"|\bstaff$",
    re.I,
)


def named_agency(company: Company) -> bool:
    """A staffing agency by its name, or by our own short list (`agency:` in the signals file)."""
    return bool(AGENCY_NAME.search(company.name)) or _listed(company, _agencies())


def is_famous(company: Company) -> bool:
    return _listed(company, _lists()[1])


def self_description(name: str, texts: list[str]) -> tuple[CompanyType, str] | None:
    """How the company's own posts finish "<name> is a ...", when that says which kind it
    is: (type, the words). The most repeated description wins."""
    base = LEGAL_ENDING.sub("", name).strip(" ,.")
    if len(base) < 2:
        return None
    says = re.compile(
        rf"(?<![\w]){re.escape(base)}\b[^.\n]{{0,40}}?\bis\s+((?:an?|the|building|india)\b[^.\n]{{5,160}})"
    )
    votes: dict[tuple[CompanyType, str], int] = {}
    for text in texts:
        for m in list(says.finditer(text))[:2]:
            words = " ".join(m.group(1).split())
            if NOT_A_KIND.match(words):
                continue
            # Only the start names the kind; later words describe customers and products.
            head = words[:90]
            kind: CompanyType = "unknown"
            if SELF_SERVICE.search(head) and not head.startswith("building "):
                kind = "service"
            elif SELF_PRODUCT.search(words):
                kind = "product"
            if kind != "unknown":
                key = (kind, head.rsplit(" ", 1)[0] if len(words) > 90 else head)
                votes[key] = votes.get(key, 0) + 1
    if not votes:
        return None
    totals = {k: sum(n for (t, _), n in votes.items() if t == k) for k in ("service", "product")}
    if totals["service"] == totals["product"]:
        return None
    winner: CompanyType = "service" if totals["service"] > totals["product"] else "product"
    return max((k for k in votes if k[0] == winner), key=lambda k: votes[k])


def classify(company: Company, texts: list[str]) -> TypeResult:
    """`texts`: the company's job post snippets (any number, may be empty)."""
    service_names, _famous, product_names = _lists()
    if _listed(company, service_names):
        return TypeResult("service", "on the hand-checked list of service firms")
    texts = [plain_letters(t) for t in texts]
    if _listed(company, product_names):
        return TypeResult("product", "on the hand-checked list of product companies")
    said = self_description(company.name, texts)
    if said:
        return TypeResult(said[0], f'calls itself "{said[1]}"')
    joined = "\n".join(texts)
    need = max(1, MIN_SHARE * len(texts))
    service = [
        why for why, pat in SERVICE_TEXT.items() if sum(bool(pat.search(t)) for t in texts) >= need
    ]
    product = [why for why, pat in PRODUCT_TEXT.items() if pat.search(joined)]
    if SERVICE_NAME.search(company.name):
        service.insert(0, "name sounds like a services firm")
    if any(s.startswith("yc") for s in company.sources):
        product.insert(0, "Y Combinator company")
    if SERVICE_NAME.search(company.name) and not product:
        return TypeResult("service", service[0])
    if len(service) >= 2 and len(service) > len(product):
        return TypeResult("service", ", ".join(service[:2]))
    if product and (len(product) >= 2 or product[0] == "Y Combinator company") and not service:
        return TypeResult("product", ", ".join(product[:2]))
    if len(product) >= 3 and len(product) > len(service):
        return TypeResult("product", ", ".join(product[:2]))
    return TypeResult("unknown", "not enough signals")
