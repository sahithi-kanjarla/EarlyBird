"""Pick and order what goes on the resume for one job (section 8 of the PRD).

Every line comes from the bank unchanged; this module only chooses and orders. An LLM
may later reword the chosen bullets (see write.py), under a fact check."""

from __future__ import annotations

import re
from dataclasses import dataclass, field

from pipeline.rules import Rules, load_rules
from pipeline.tailor.bank import Achievement, Bank, Entry
from pipeline.tailor.jd import JD, skill_pattern

STOP = {  # fmt: skip
    "about",
    "above",
    "after",
    "also",
    "and",
    "are",
    "build",
    "built",
    "team",
    "work",
    "with",
    "from",
    "that",
    "this",
    "will",
    "your",
    "you",
    "our",
    "for",
    "the",
    "have",
    "has",
    "into",
    "using",
    "use",
    "used",
    "able",
    "more",
    "than",
    "across",
    "their",
    "they",
    "them",
    "what",
    "when",
    "where",
    "which",
    "while",
    "who",
    "why",
    "role",
    "join",
}
MAX_BULLETS = 4
MAX_SKILLS_PER_GROUP = 8


@dataclass
class Bullet:
    text: str
    score: float
    entry: str  # entry id, or "achievements"
    original: str = ""  # the bank's text, kept when an LLM rewords it

    def __post_init__(self) -> None:
        self.original = self.original or self.text


@dataclass
class Picked:
    entry: Entry
    score: float
    matched: list[str]  # JD skills this entry shows
    bullets: list[Bullet]


@dataclass
class Tailored:
    jd: JD
    summary: str
    skills: list[tuple[str, list[str]]]
    experience: list[Picked]
    projects: list[Picked]
    achievements: list[Bullet]
    gaps: list[str] = field(default_factory=list)
    cut: list[str] = field(default_factory=list)  # bullets removed to fit one page


def jd_words(jd: JD) -> set[str]:
    words = re.findall(r"[a-z][a-z+#.]{3,}", jd.text.lower())
    return {w for w in words if w not in STOP}


def _skill_hits(text: str, jd: JD, rules: Rules) -> list[str]:
    return [k for k in jd.skills if jd.patterns[k].search(text)]


def bullet_score(text: str, jd: JD, words: set[str], rules: Rules) -> float:
    hits = _skill_hits(text, jd, rules)
    overlap = len({w for w in re.findall(r"[a-z][a-z+#.]{3,}", text.lower())} & words)
    return round(
        sum(jd.skills[k] for k in hits)
        + 0.3 * min(overlap, 8)
        + 0.5 * bool(re.search(r"\d", text)),
        2,
    )


def entry_score(e: Entry, jd: JD, rules: Rules) -> tuple[float, list[str]]:
    text = " ".join([e.title, e.tagline, e.role, *e.bullets])
    matched = [
        k
        for k in jd.skills
        if any(jd.patterns[k].search(t) for t in e.tech) or jd.patterns[k].search(text)
    ]
    score = sum(jd.skills[k] for k in matched)
    for fit in e.fits:
        if jd.mentions(fit):
            score += 4 if re.search(re.escape(fit), jd.title, re.I) else 2
    return round(score, 2), matched


def _pick_entry(e: Entry, jd: JD, words: set[str], rules: Rules) -> Picked:
    score, matched = entry_score(e, jd, rules)
    bullets = [Bullet(b, bullet_score(b, jd, words, rules), e.id) for b in e.bullets]
    bullets = sorted(bullets, key=lambda b: -b.score)[:MAX_BULLETS]
    return Picked(e, score, matched, bullets)


def pick_projects(picked: list[Picked]) -> list[Picked]:
    """2-3 best, a 4th only when it is nearly as strong as the best."""
    ranked = sorted(picked, key=lambda p: -p.score)
    if not ranked or ranked[0].score <= 0:
        return ranked[:2]
    top = ranked[0].score
    out = ranked[:2]
    if len(ranked) > 2 and ranked[2].score >= 0.5 * top:
        out.append(ranked[2])
        if len(ranked) > 3 and ranked[3].score >= 0.8 * top:
            out.append(ranked[3])
    return out


def pick_skills(
    bank: Bank, jd: JD, chosen: list[Picked], rules: Rules
) -> list[tuple[str, list[str]]]:
    """JD-named skills first, spelled as the JD spells them; then skills the chosen
    entries actually use. Skills the JD doesn't name and nothing chosen uses are left out."""
    used = " ".join(t for p in chosen for t in p.entry.tech)
    lines = []
    for group, names in bank.skills.items():
        named, shown = [], []
        for name in names:
            pat = skill_pattern(name, rules)
            hit = next((k for k in jd.skills if jd.patterns[k].pattern == pat.pattern), None)
            if hit or pat.search(jd.text):
                weight = jd.skills.get(hit, 1) if hit else 1
                named.append((weight, jd.spelling.get(hit, name) if hit else name))
            elif pat.search(used):
                shown.append(name)
        items = [n for _w, n in sorted(named, key=lambda x: -x[0])] + shown
        if items:
            lines.append((group, items[:MAX_SKILLS_PER_GROUP]))
    return lines


def pick_summary(bank: Bank, jd: JD) -> str:
    def fit(p) -> float:
        return sum(
            2 if re.search(re.escape(f), jd.title, re.I) else 1 for f in p.fits if jd.mentions(f)
        )

    best = max(bank.summaries, key=fit, default=None)
    return (
        best.text
        if best
        else f"[summary: one or two lines on why you fit {jd.title or 'this role'}]"
    )


def _achievement_hits(a: Achievement, jd: JD) -> int:
    return sum(1 for t in a.tags if jd.mentions(t) or t in jd.domains)


def gaps_of(bank: Bank, jd: JD, rules: Rules) -> list[str]:
    fits = [f for e in bank.projects + bank.experience for f in e.fits]
    have = "\n".join([bank.fact_text(), *fits])
    gaps = [jd.spelling.get(k, k) for k in jd.must if not jd.patterns[k].search(have)]
    if jd.years:
        gaps.append(f"{jd.years}+ years of experience")
    return gaps


def tailor_content(bank: Bank, jd: JD, rules: Rules | None = None) -> Tailored:
    rules = rules or load_rules()
    words = jd_words(jd)
    experience = []
    for e in bank.experience:
        relevant = e.include == "always" or any(jd.mentions(w) for w in e.when)
        if e.include == "auto":
            relevant = entry_score(e, jd, rules)[0] > 0
        if relevant:
            experience.append(_pick_entry(e, jd, words, rules))
    projects = pick_projects([_pick_entry(e, jd, words, rules) for e in bank.projects])
    always = [a for a in bank.achievements if a.include == "always"]
    extra = sorted(
        (a for a in bank.achievements if a.include != "always" and _achievement_hits(a, jd)),
        key=lambda a: -_achievement_hits(a, jd),
    )
    achievements = [Bullet(a.text, 99, "achievements") for a in always]
    achievements += [Bullet(a.text, _achievement_hits(a, jd), "achievements") for a in extra[:3]]
    return Tailored(
        jd=jd,
        summary=pick_summary(bank, jd),
        skills=pick_skills(bank, jd, experience + projects, rules),
        experience=experience,
        projects=projects,
        achievements=achievements,
        gaps=gaps_of(bank, jd, rules),
    )


def cut_weakest(t: Tailored) -> bool:
    """Remove the least useful line to save space. False when nothing sensible is left."""
    optional = [b for b in t.achievements if b.score < 99]
    pool: list[tuple[float, list[Bullet], Bullet]] = [
        (b.score - 1, t.achievements, b) for b in optional
    ]
    for p in t.experience + t.projects:
        if len(p.bullets) > 2:
            pool += [(b.score, p.bullets, b) for b in p.bullets]
    if pool:
        _s, owner, b = min(pool, key=lambda x: x[0])
        owner.remove(b)
        t.cut.append(b.original)
        return True
    if len(t.projects) > 2:
        t.cut.append(f"project: {t.projects.pop().entry.title}")
        return True
    for p in t.projects + t.experience:
        if len(p.bullets) > 1:
            t.cut.append(p.bullets.pop().original)
            return True
    return False
