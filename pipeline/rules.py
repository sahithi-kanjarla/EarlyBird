"""Matching rules shared with the web app (`data/match_rules.json`), compiled once."""

from __future__ import annotations

import json
import re
from dataclasses import dataclass
from functools import lru_cache
from pathlib import Path

from pipeline.config import DATA_DIR

RULES_FILE = DATA_DIR / "match_rules.json"


@dataclass(frozen=True)
class Role:
    key: str
    label: str
    triggers: tuple[str, ...]
    title: re.Pattern[str]
    exclusive: bool = False  # a title that is this role first is only this role
    also: tuple[str, ...] = ()  # roles someone asking for this one also means: HR, recruiting
    team: bool = False  # after the role it only names a team: "Data Engineer, Marketing"


@dataclass(frozen=True)
class Rules:
    skills: dict[str, re.Pattern[str]]
    skill_aliases: dict[str, str]
    same_skill: list[frozenset[str]]  # names that mean exactly the same skill
    domains: dict[str, tuple[str, tuple[str, ...], re.Pattern[str]]]  # key -> (label, triggers, re)
    roles: list[Role]
    dealbreakers: list[tuple[tuple[str, ...], re.Pattern[str]]]
    service_types: frozenset[str]
    experience: list[re.Pattern[str]]
    fresher: re.Pattern[str]
    experience_label: re.Pattern[str]  # "Experience: 3-6 years" on a line of its own
    freshers_ok: re.Pattern[str]
    seasoned: re.Pattern[str]  # "seeking an experienced developer", with no number of years
    mba: re.Pattern[str]
    broad_skills: frozenset[str]
    fx_to_inr: dict[str, float]
    remote_regions: re.Pattern[str]


def _re(pattern: str) -> re.Pattern[str]:
    return re.compile(pattern, re.I)


@lru_cache(maxsize=4)
def load_rules(path: Path = RULES_FILE) -> Rules:
    raw = json.loads(path.read_text(encoding="utf-8"))
    return Rules(
        skills={name: _re(p) for name, p in raw["skills"].items()},
        same_skill=[frozenset(names) for names in raw["same_skill"]],
        skill_aliases={k.lower(): v for k, v in raw["skill_aliases"].items()},
        domains={
            k: (d["label"], tuple(d["triggers"]), _re(d["pattern"]))
            for k, d in raw["domains"].items()
        },
        roles=[
            Role(
                r["key"],
                r["label"],
                tuple(r["triggers"]),
                _re(r["title"]),
                r.get("exclusive", False),
                tuple(r.get("also", ())),
                r.get("team", False),
            )
            for r in raw["roles"]
        ],
        dealbreakers=[
            (tuple(d["triggers"]), _re(d["title"])) for d in raw["dealbreaker_expansions"]
        ],
        service_types=frozenset(raw["service_types"]),
        experience=[_re(p) for p in raw["experience_patterns"]],
        fresher=_re(raw["fresher_pattern"]),
        experience_label=re.compile(raw["experience_label"], re.I | re.M),
        freshers_ok=_re(raw["freshers_ok"]),
        seasoned=_re(raw["seasoned_pattern"]),
        mba=_re(raw["mba_pattern"]),
        broad_skills=frozenset(raw["broad_skills"]),
        fx_to_inr={k: float(v) for k, v in raw["fx_to_inr"].items() if not k.startswith("_")},
        remote_regions=_re(raw["remote_regions"]),
    )


def norm(text: str) -> str:
    """Lowercase, with dashes, slashes and repeated spaces made single spaces.
    Keeps `+`, `#`, `.` and `'` so "c++", "c#", "node.js" and "founder's" survive."""
    text = text.lower().replace("’", "'")
    text = re.sub(r"[-_/|,()\[\]:;!?]+", " ", text)
    return " ".join(text.split())


def has_phrase(text: str, phrase: str) -> bool:
    """`phrase` appears in `text` as whole words (both normalized)."""
    return re.search(rf"(?<![a-z0-9]){re.escape(norm(phrase))}(?![a-z0-9])", norm(text)) is not None
