"""Product vs service company (PRD 6.5), plus the "famous" flag.

Order: the hand-checked list in `data/company_signals.yaml`, then keyword signals in
the company's name and job posts. Weak or mixed signals stay "unknown".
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
        r"\bconsulting firm\b",
        r"\bagency\b",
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


@dataclass(frozen=True)
class TypeResult:
    type: CompanyType
    reason: str


@lru_cache(maxsize=2)
def _lists(path: Path = SIGNALS_FILE) -> tuple[frozenset[str], frozenset[str]]:
    data = yaml.safe_load(path.read_text(encoding="utf-8")) or {}
    low = lambda names: frozenset(n.lower() for n in names or [])  # noqa: E731
    return low(data.get("service")), low(data.get("famous"))


def _listed(company: Company, names: frozenset[str]) -> bool:
    name = company.name.lower().strip()
    if name in names:
        return True
    first = company.id.split(".")[0]
    if first in {n.replace(" ", "") for n in names}:
        return True
    # "Infosys Limited", "Accenture India": the listed name plus a suffix.
    return any(name.startswith(n + " ") for n in names if len(n) > 3)


def is_famous(company: Company) -> bool:
    return _listed(company, _lists()[1])


def classify(company: Company, texts: list[str]) -> TypeResult:
    """`texts`: the company's job post snippets (any number, may be empty)."""
    service_names, _famous = _lists()
    if _listed(company, service_names):
        return TypeResult("service", "on the hand-checked list of service firms")
    joined = plain_letters("\n".join(texts))
    service = [why for why, pat in SERVICE_TEXT.items() if pat.search(joined)]
    product = [why for why, pat in PRODUCT_TEXT.items() if pat.search(joined)]
    if SERVICE_NAME.search(company.name):
        service.insert(0, "name sounds like a services firm")
    if any(s.startswith("yc") for s in company.sources):
        product.insert(0, "Y Combinator company")
    if len(service) >= 2 and len(service) > len(product):
        return TypeResult("service", ", ".join(service[:2]))
    if product and (len(product) >= 2 or product[0] == "Y Combinator company") and not service:
        return TypeResult("product", ", ".join(product[:2]))
    if len(product) >= 3 and len(product) > len(service):
        return TypeResult("product", ", ".join(product[:2]))
    return TypeResult("unknown", "not enough signals")
