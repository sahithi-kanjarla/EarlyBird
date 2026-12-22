"""The user's `profile/profile.yaml` (PRD section 9): load, check and normalize.

The same shape is read by the web app's Profile page (web/src/lib/profile.ts).
Values are forgiving: a list can be written as one string, pay can be `700000`,
`"7 LPA"`, `"INR 7 LPA"`, `"$90k"` or `{amount: 700000, currency: INR}`.
Unknown top-level keys are kept out and reported, never fatal.
"""

from __future__ import annotations

import re
from pathlib import Path
from typing import Any

import yaml
from pydantic import BaseModel, ConfigDict, Field, field_validator

from pipeline.rules import load_rules

LIST_FIELDS_HELP = "a list (or one string)"


def as_list(value: Any) -> list[str]:
    """None -> [], "x" -> ["x"], [{name: x}] -> ["x"]. Blank items are dropped."""
    if value is None or value is False:
        return []
    if isinstance(value, str | int | float):
        value = [value]
    if isinstance(value, dict):
        value = list(value.values())
    out = []
    for item in value:
        if isinstance(item, dict):
            item = item.get("name") or item.get("title") or ""
        text = str(item).strip()
        if text:
            out.append(text)
    return out


class Pay(BaseModel):
    """Yearly pay in INR (converted with the rough rates in match_rules.json)."""

    inr_year: float
    text: str


_PAY = re.compile(
    r"(?P<cur>inr|rs\.?|₹|usd|\$|eur|€|gbp|£)?\s*(?P<num>\d+(?:[.,]\d+)*)\s*"
    r"(?P<unit>lpa|lakhs?|l|k|cr|crores?|m)?\s*(?P<cur2>inr|usd|eur|gbp)?",
    re.I,
)
_SYMBOL = {"₹": "INR", "rs": "INR", "rs.": "INR", "$": "USD", "€": "EUR", "£": "GBP"}
_UNIT = {"lpa": 1e5, "lakh": 1e5, "lakhs": 1e5, "l": 1e5, "k": 1e3, "cr": 1e7, "crore": 1e7}
_UNIT |= {"crores": 1e7, "m": 1e6}


def parse_pay(value: Any) -> Pay | None:
    """Read a pay amount. A bare number under 1000 is taken as lakhs (7 -> 7 LPA)."""
    if value in (None, "", 0):
        return None
    if isinstance(value, dict):
        amount = value.get("amount") or value.get("min")
        if amount is None:
            return None
        currency = str(value.get("currency") or "INR").upper()
        per_month = str(value.get("interval", "")).lower().startswith("month")
        inr = float(amount) * _rate(currency) * (12 if per_month else 1)
        return Pay(inr_year=inr, text=f"{currency} {amount}")
    text = str(value).strip()
    m = _PAY.search(text.replace(",", ""))
    if not m:
        return None
    num = float(m.group("num"))
    cur = (m.group("cur") or m.group("cur2") or "INR").lower()
    currency = _SYMBOL.get(cur, cur.upper())
    unit = (m.group("unit") or "").lower()
    mult = _UNIT.get(unit, 1)
    if not unit and currency == "INR" and num < 1000:
        mult = 1e5  # "7" means 7 lakh
    return Pay(inr_year=num * mult * _rate(currency), text=text)


def _rate(currency: str) -> float:
    return load_rules().fx_to_inr.get(currency.upper(), 1.0)


class Loose(BaseModel):
    model_config = ConfigDict(extra="ignore")


def _lists(*names: str):
    return field_validator(*names, mode="before")(lambda v: as_list(v))


class Locations(Loose):
    preferred: list[str] = Field(default_factory=list)
    open_to_relocate: list[str] | bool = False  # True, or where to ("India")
    relocate_if_pay_at_least: Any = None

    @field_validator("open_to_relocate", mode="before")
    @classmethod
    def _relocate(cls, v: Any) -> list[str] | bool:
        return v if isinstance(v, bool) else as_list(v)

    _p = _lists("preferred")


class RemoteRules(Loose):
    prefer: list[str] = Field(default_factory=list)
    accept: list[str] = Field(default_factory=list)
    reject: list[str] = Field(default_factory=list)
    _l = _lists("prefer", "accept", "reject")


class Roles(Loose):
    primary: list[str] = Field(default_factory=list)
    also_fine: list[str] = Field(default_factory=list)
    only_if_fresher_friendly: list[str] = Field(default_factory=list)
    _l = _lists("primary", "also_fine", "only_if_fresher_friendly")


class Dealbreakers(Loose):
    company_type: list[str] = Field(default_factory=list)
    role_keywords: list[str] = Field(default_factory=list)
    experience_required_for: list[str] = Field(default_factory=list)
    _l = _lists("company_type", "role_keywords", "experience_required_for")


class CompanyPreferences(Loose):
    product_only: bool = False
    stage_preference: list[str] = Field(default_factory=list)
    funding_signal: list[str] = Field(default_factory=list)
    push_down: list[str] = Field(default_factory=list)
    best_fit_domains: list[str] = Field(default_factory=list)
    skip_as_hidden: list[str] = Field(default_factory=list)
    _l = _lists(
        "stage_preference", "funding_signal", "push_down", "best_fit_domains", "skip_as_hidden"
    )


class Profile(Loose):
    name: str = ""
    grad_year: int | None = None
    degree: str = ""
    cgpa: float | str | None = None
    home_city: str = ""
    locations: Locations = Field(default_factory=Locations)
    remote: RemoteRules = Field(default_factory=RemoteRules)
    roles: Roles = Field(default_factory=Roles)
    types_wanted: list[str] = Field(default_factory=list)
    dealbreakers: Dealbreakers = Field(default_factory=Dealbreakers)
    company_preferences: CompanyPreferences = Field(default_factory=CompanyPreferences)
    pay_floor: Any = None
    pay_great: Any = None
    skills: list[str] = Field(default_factory=list)
    experience: Any = None
    links: Any = None
    incubators_to_track: list[str] = Field(default_factory=list)
    watchlist: list[dict[str, Any]] = Field(default_factory=list)

    _l = _lists("types_wanted", "skills", "incubators_to_track")

    @field_validator("skills", mode="before")
    @classmethod
    def _skill_names(cls, v: Any) -> list[str]:
        """Skills are plain names; `{name, level}` items from older files keep the name."""
        return as_list(v)

    @field_validator("locations", "remote", "roles", "dealbreakers", mode="before")
    @classmethod
    def _none_to_empty(cls, v: Any) -> Any:
        return v or {}

    @field_validator("company_preferences", mode="before")
    @classmethod
    def _prefs(cls, v: Any) -> Any:
        return v or {}

    @property
    def floor(self) -> Pay | None:
        return parse_pay(self.pay_floor)

    @property
    def great(self) -> Pay | None:
        return parse_pay(self.pay_great)

    @property
    def relocate_pay(self) -> Pay | None:
        return parse_pay(self.locations.relocate_if_pay_at_least)

    @property
    def is_fresher(self) -> bool:
        """No work experience listed (internships aside)."""
        exp = self.experience
        if not exp:
            return True
        items = exp if isinstance(exp, list) else [exp]
        return all("intern" in str(item).lower() for item in items)


KNOWN_KEYS = set(Profile.model_fields)


def load_profile(path: Path) -> tuple[Profile | None, list[str]]:
    """Returns (profile, notes). Missing file -> (None, [])."""
    if not path.exists():
        return None, []
    data = yaml.safe_load(path.read_text(encoding="utf-8")) or {}
    if not isinstance(data, dict):
        return None, [f"{path.name}: expected a mapping of fields at the top level"]
    notes = [f"ignored unknown field `{k}`" for k in data if k not in KNOWN_KEYS]
    notes = [n for n in notes if "writing_rules_file" not in n]
    return Profile.model_validate(data), notes
