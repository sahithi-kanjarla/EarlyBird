"""Hidden startup score (PRD 6.7), following the owner's rules by default:

raised under about $5M in total (or no announced round), a team under about 15, little
press, not a well-known YC company with many open roles, recent activity. Famous or
hyped names are pushed down, and names in the profile's `skip_as_hidden` are never
shown as hidden. Thresholds live in `HiddenRules`.
"""

from __future__ import annotations

from dataclasses import dataclass, field
from datetime import datetime, timedelta

from pipeline.startups.merge import name_key
from pipeline.startups.model import Startup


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
    recent_days: int = 60
    threshold: int = 60
    skip: frozenset[str] = field(default_factory=frozenset)  # name keys never hidden


def _money(usd: float) -> str:
    return f"${usd / 1e6:.1f}M" if usd >= 1e6 else f"${usd / 1e3:.0f}K"


def score(s: Startup, now: datetime, r: HiddenRules) -> tuple[int, list[str]]:
    points, why = 50, []
    raised = s.total_raised_usd
    if raised is None:
        if s.stage in (None, "pre_seed", "seed", "angel"):
            points += 10
            why.append("no big round announced")
    elif raised < r.small_raise_usd:
        points += 20
        why.append(f"raised {_money(raised)} in total")
    elif raised >= r.huge_raise_usd:
        points -= 40
        why.append(f"raised {_money(raised)}: well funded and well known")
    elif raised >= r.big_raise_usd:
        points -= 20
        why.append(f"raised {_money(raised)}")
    if s.team_size is not None:
        if s.team_size <= r.small_team:
            points += 15
            why.append(f"team of {s.team_size}")
        elif s.team_size <= r.mid_team:
            points += 5
        elif s.team_size > r.big_team:
            points -= 10
            why.append(f"team of {s.team_size}")
    if s.coverage <= r.quiet_coverage:
        points += 10
        why.append("little press coverage")
    elif s.coverage >= r.loud_coverage:
        points -= 15
        why.append(f"covered by {s.coverage} news sites")
    if s.batch and (s.open_roles or 0) >= r.busy_yc_roles:
        points -= 20
        why.append(f"{s.open_roles} open roles: widely seen")
    if s.famous:
        points -= 40
        why.append("famous name")
    if s.last_activity_at and now - s.last_activity_at <= timedelta(days=r.recent_days):
        points += 10
        why.append("active in the last two months")
    return max(0, min(100, points)), why


def apply(startups: list[Startup], now: datetime, rules: HiddenRules) -> None:
    for s in startups:
        s.hidden_score, s.hidden_reasons = score(s, now, rules)
        skipped = name_key(s.name) in rules.skip or s.id in rules.skip
        s.hidden = s.hidden_score >= rules.threshold and not s.famous and not skipped
        if skipped:
            s.hidden_reasons.append("on your never-hidden list")
