"""Hidden startup score (PRD 6.7), following the owner's rules by default:

raised under about $5M in total (or no announced round), a team under about 15, little
press, not a well-known YC company with many open roles, recent activity, and some sign
it is real and hiring (a reported round, a filing, a job board, open roles). Famous or
hyped names are pushed down, and names in the profile's `skip_as_hidden` are never
shown as hidden. Thresholds live in `HiddenRules`.
"""

from __future__ import annotations

import re
from dataclasses import dataclass, field
from datetime import datetime, timedelta

from pipeline.startups.merge import name_key
from pipeline.startups.model import Startup

PORTFOLIO = "Investor portfolio"  # tag set by sources/vc_lists.py


@dataclass(frozen=True)
class HiddenRules:
    small_raise_usd: float = 5e6
    big_raise_usd: float = 20e6
    huge_raise_usd: float = 50e6
    small_team: int = 15
    mid_team: int = 25
    big_team: int = 50
    quiet_coverage: int = 1  # at most this many news publishers
    loud_coverage: int = 4
    busy_yc_roles: int = 20
    yc_new_years: int = 0  # YC batches at most this many years old count as new
    recent_days: int = 60
    threshold: int = 65
    skip: frozenset[str] = field(default_factory=frozenset)  # name keys never hidden


def _money(usd: float) -> str:
    return f"${usd / 1e6:.1f}M" if usd >= 1e6 else f"${usd / 1e3:.0f}K"


def score(s: Startup, now: datetime, r: HiddenRules) -> tuple[int, list[str]]:
    points, why = 40, []
    points += _money_part(s, r, why)
    points += _team_part(s, r, why)
    if s.coverage <= r.quiet_coverage:
        points += 10
        why.append("little press coverage")
    elif s.coverage >= r.loud_coverage:
        points -= 15
        why.append(f"covered by {s.coverage} news sites")
    if s.batch and (s.open_roles or 0) >= r.busy_yc_roles:
        points -= 20
        why.append(f"{s.open_roles} open roles: widely seen")
    if _old_yc(s, now, r):
        points -= 25
        why.append(f"{s.batch}: YC's list has shown it for a while")
    if s.famous:
        points -= 40
        why.append("famous name")
    if s.last_activity_at and now - s.last_activity_at <= timedelta(days=r.recent_days):
        points += 10
        why.append("in the news or newly hiring in the last two months")
    points += _hiring_part(s, why)
    return max(0, min(100, points)), why


def _old_yc(s: Startup, now: datetime, r: HiddenRules) -> bool:
    """A YC company outside India from an older batch: thousands of applicants browse YC's
    hiring list, so being small does not make it a hidden find."""
    m = re.fullmatch(r"YC \w(\d\d)", s.batch or "")
    return bool(m) and s.region != "india" and now.year - (2000 + int(m[1])) > r.yc_new_years


def _money_part(s: Startup, r: HiddenRules, why: list[str]) -> int:
    raised = s.total_raised_usd
    if raised is None:
        if s.stage in (None, "pre_seed", "seed", "angel"):
            why.append("no big round announced")
            return 5
        return 0
    if raised < r.small_raise_usd:
        why.append(f"raised {_money(raised)} in total")
        return 20
    if raised >= r.huge_raise_usd:
        why.append(f"raised {_money(raised)}: well funded and well known")
        return -40
    if raised >= r.big_raise_usd:
        why.append(f"raised {_money(raised)}")
        return -20
    return 0


def _team_part(s: Startup, r: HiddenRules, why: list[str]) -> int:
    if s.team_size is None:
        return 0
    if s.team_size <= r.small_team:
        why.append(f"team of {s.team_size}")
        return 15
    if s.team_size <= r.mid_team:
        return 5
    if s.team_size > r.big_team:
        why.append(f"team of {s.team_size}")
        return -10
    return 0


def _hiring_part(s: Startup, why: list[str]) -> int:
    if s.open_roles:
        why.append(f"{s.open_roles} open roles on its own careers page")
        return 15
    if s.board:
        return 5
    if "Hiring" in s.tags:
        why.append("hiring, says its accelerator profile")
        return 10
    return 0


def is_real(s: Startup) -> bool:
    """Some sign the company exists and does something: a reported round, a filing, or
    hiring. A bare name on a list is not enough to call it a hidden find."""
    return bool(s.rounds or s.board or s.open_roles or "Hiring" in s.tags)


def size_unknown(s: Startup) -> bool:
    """Only an investor's portfolio list speaks for it (companies of any age: Darwinbox is
    on one), and nothing says it is small."""
    return PORTFOLIO in s.tags and not s.rounds and not s.team_size


def apply(startups: list[Startup], now: datetime, rules: HiddenRules) -> None:
    for s in startups:
        s.hidden_score, s.hidden_reasons = score(s, now, rules)
        skipped = name_key(s.name) in rules.skip or s.id in rules.skip
        s.hidden = s.hidden_score >= rules.threshold and is_real(s) and not s.famous
        s.hidden = s.hidden and not skipped and not size_unknown(s)
        if skipped:
            s.hidden_reasons.append("on your never-hidden list")
