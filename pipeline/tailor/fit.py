"""Exactly one page, and a well used one.

Too long: leave out the least useful line and try again until it fits. Too short: add more of
the user's own material, the most useful first, until the page is full. The page is measured
in the compiled PDF; without a LaTeX engine, by counting printed lines. When the profile runs
out, the page stays short and we say so. Nothing is ever made up to fill it, and fonts,
margins and spacing are never touched."""

from __future__ import annotations

import math
from collections.abc import Callable

from pipeline.rules import Rules, load_rules
from pipeline.tailor.bank import Bank
from pipeline.tailor.jd import skill_pattern
from pipeline.tailor.select import MAX_SKILLS_PER_GROUP, Bullet, Picked, Tailored, pick_entry

FULL = 0.93  # a page this full needs nothing more
ENOUGH = 0.75  # under this, with nothing left to add, we tell the user
MAX_BULLETS = 6
MAX_PROJECTS = 5
# Printed lines at 10pt on A4 with narrow margins (measured with pdflatex, docs/tailoring.md).
LINE = 118
PAGE_LINES = 65

Undo = Callable[[], None]
# (pages, how full the last page is from 0 to 1)
Measure = Callable[[Tailored], tuple[int, float]]


def lines_of(text: str, width: int = LINE) -> int:
    return math.ceil(len(text.replace("**", "")) / width)


def estimate_lines(t: Tailored, educations: int) -> float:
    """Printed lines of the whole page (same count as web/src/lib/onePage.ts)."""
    section = 1.7
    n = 4 + section + lines_of(t.summary)
    n += section + 2 * educations if educations else 0
    if t.skills:
        n += section + sum(lines_of(f"{g}: {', '.join(items)}") for g, items in t.skills)
    for entries, head in ((t.experience, 2), (t.projects, 1)):
        n += section if entries else 0
        for p in entries:
            n += head + 0.5 + sum(lines_of(b.text, LINE - 4) for b in p.bullets)
    if t.achievements:
        n += section + sum(lines_of(a.text, LINE - 4) for a in t.achievements)
    return n


def by_counting(educations: int) -> Measure:
    """The page, estimated: used when no LaTeX engine is installed."""

    def measure(t: Tailored) -> tuple[int, float]:
        n = estimate_lines(t, educations) / PAGE_LINES
        return (1, n) if n <= 1 else (math.ceil(n), n % 1 or 1.0)

    return measure


# ---------- too long ----------


def _drop_bullet(t: Tailored, keep: int) -> bool:
    """The weakest bullet of an entry that has more than `keep`."""
    pool = [(b.score, p, b) for p in t.experience + t.projects if len(p.bullets) > keep
            for b in p.bullets]  # fmt: skip
    if not pool:
        return False
    _score, p, b = min(pool, key=lambda x: x[0])
    p.bullets.remove(b)
    t.cut.append(b.original)
    return True


def _drop_achievement(t: Tailored, keep: int, optional: bool = False) -> bool:
    pool = [b for b in t.achievements if not optional or b.score < 99]
    if not pool or len(t.achievements) <= keep:
        return False
    low = min(b.score for b in pool)
    b = [x for x in pool if x.score == low][-1]
    t.achievements.remove(b)
    t.cut.append(b.original)
    return True


def _drop_project(t: Tailored, keep: int) -> bool:
    if len(t.projects) <= keep:
        return False
    t.cut.append(f"project: {t.projects.pop().entry.title}")
    return True


def _drop_job(t: Tailored, keep: int) -> bool:
    """The least related job; between equals the one lowest in the file, usually the oldest."""
    if len(t.experience) <= keep:
        return False
    low = min(p.score for p in t.experience)
    p = [x for x in t.experience if x.score == low][-1]
    t.experience.remove(p)
    t.cut.append(f"job: {p.entry.role} at {p.entry.org}")
    return True


def cut_weakest(t: Tailored) -> bool:
    """Leave out the least useful line. False when only the bare minimum is left."""
    steps = (
        lambda: _drop_achievement(t, 0, optional=True),
        lambda: _drop_bullet(t, 3),
        lambda: _drop_achievement(t, 4),
        lambda: _drop_bullet(t, 2),
        lambda: _drop_project(t, 2),
        lambda: _drop_job(t, 4),
        lambda: _drop_achievement(t, 1),
        lambda: _drop_job(t, 2),
        lambda: _drop_project(t, 1),
        lambda: _drop_bullet(t, 1),
        lambda: _drop_job(t, 1),
        lambda: _drop_achievement(t, 0),
        lambda: len(t.skills) > 1 and bool(t.skills.pop()),
        lambda: _drop_project(t, 0 if t.experience else 1),
    )
    return any(step() for step in steps)


# ---------- too short ----------


def extras(t: Tailored, bank: Bank, rules: Rules) -> list[Callable[[], Undo]]:
    """Everything true that is not on the page yet, most useful first. Each call adds one
    thing and returns how to take it back. Entries the user marked `when_relevant` that do not
    fit this job stay out."""
    out: list[Callable[[], Undo]] = []

    def add_to(owner: list, thing: object) -> Callable[[], Undo]:
        def add() -> Undo:
            owner.append(thing)
            return lambda: owner.remove(thing)

        return add

    def more_bullets(p: Picked) -> list[tuple[float, Callable[[], Undo]]]:
        have = {b.original for b in p.bullets}
        rest = [b for b in p.spare if b.original not in have][: MAX_BULLETS - len(p.bullets)]
        return [(b.score, add_to(p.bullets, b)) for b in rest]

    shown = [x for p in t.experience + t.projects for x in more_bullets(p)]
    out += [add for _s, add in sorted(shown, key=lambda x: -x[0])]

    taken = {p.entry.id for p in t.projects}
    others = [pick_entry(e, t.jd, rules) for e in bank.projects if e.id not in taken]
    others.sort(key=lambda p: -p.score)
    room = MAX_PROJECTS - len(t.projects)
    related = [p for p in others if p.score > 0][:room]
    out += [add_to(t.projects, p) for p in related]

    here = {b.original for b in t.achievements}
    out += [
        add_to(t.achievements, Bullet(a.text, 0, "achievements"))
        for a in bank.achievements
        if a.text not in here
    ]

    on_page = [s for _g, items in t.skills for s in items]
    for group, names in bank.skills.items():
        left = [n for n in names if not any(skill_pattern(n, rules).search(s) for s in on_page)]
        row = next((items for g, items in t.skills if g == group), None)
        left = left[: MAX_SKILLS_PER_GROUP + 2 - len(row or [])]
        if left:
            out.append(_add_skills(t, group, left))

    jobs = {p.entry.id for p in t.experience}
    out += [
        add_to(t.experience, pick_entry(e, t.jd, rules))
        for e in bank.experience
        if e.id not in jobs and e.include == "auto"
    ]
    unrelated = [p for p in others if p.score <= 0][: room - len(related)]
    out += [add_to(t.projects, p) for p in unrelated]
    return out


def _add_skills(t: Tailored, group: str, names: list[str]) -> Callable[[], Undo]:
    def add() -> Undo:
        before = list(t.skills)
        at = next((i for i, (g, _items) in enumerate(t.skills) if g == group), None)
        if at is None:
            t.skills.append((group, names))
        else:
            t.skills[at] = (group, [*t.skills[at][1], *names])

        def undo() -> None:
            t.skills[:] = before

        return undo

    return add


def fit_page(
    t: Tailored, bank: Bank, measure: Measure, rules: Rules | None = None
) -> tuple[int, float]:
    """Cut or fill `t` in place until it is one full page. Returns (pages, how full)."""
    pages, full = measure(t)
    educations = len(bank.education)
    if pages > 1:
        while pages > 1:
            # Cut about as much as is over before measuring again: compiling takes a second.
            over = (pages - 2 + full) * PAGE_LINES
            goal = estimate_lines(t, educations) - max(1.0, 0.8 * over)
            cut = False
            while estimate_lines(t, educations) > goal and cut_weakest(t):
                cut = True
            if not cut:
                break
            pages, full = measure(t)
        return pages, full

    left = extras(t, bank, rules or load_rules())
    while left and full < FULL:
        # Add what should fit, check it, and take back only what did not.
        start = estimate_lines(t, educations)
        room = (1 - full) * PAGE_LINES
        undo: list[Undo] = []
        while left and estimate_lines(t, educations) - start < room - 1:
            undo.append(left.pop(0)())
        if not undo:
            break
        now, filled = measure(t)
        while now > 1 and undo:
            undo.pop()()
            now, filled = measure(t)
        pages, full = now, filled
    return pages, full
