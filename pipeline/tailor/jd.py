"""Read a job description: the skills it names (as it spells them), what it must have,
and the 4-6 things it cares about most. Rule-based; no LLM needed."""

from __future__ import annotations

import re
from dataclasses import dataclass, field

from pipeline.enrich import min_years
from pipeline.rules import Rules, load_rules

MUST_HEAD = re.compile(
    r"(requirements|qualifications|must[- ]haves?|what you(?:'ll)? (?:need|bring)|you have|"
    r"who you are|what we(?:'re)? looking for|skills)",
    re.I,
)
NICE_HEAD = re.compile(
    r"(nice[- ]to[- ]have|bonus|preferred|good to have|plus\b|extra credit)", re.I
)
OTHER_HEAD = re.compile(r"(benefits|perks|about us|about the company|why join|what we offer)", re.I)


@dataclass
class JD:
    text: str
    title: str = ""
    company: str = ""
    skills: dict[str, float] = field(default_factory=dict)  # canonical name -> weight
    patterns: dict[str, re.Pattern[str]] = field(default_factory=dict)  # name -> its rule
    spelling: dict[str, str] = field(default_factory=dict)  # canonical -> as the JD writes it
    must: list[str] = field(default_factory=list)
    nice: list[str] = field(default_factory=list)
    domains: list[str] = field(default_factory=list)
    years: int | None = None

    def priorities(self, n: int = 6) -> list[str]:
        """The things the JD cares about most, in its own spelling."""
        top = sorted(self.skills, key=lambda k: -self.skills[k])[:n]
        return [self.spelling.get(k, k) for k in top]

    def mentions(self, word: str) -> bool:
        """Loosely: "full stack" is also found as "Full-Stack"."""
        return bool(term_pattern(word).search(f"{self.title}\n{self.text}"))


def skill_pattern(name: str, rules: Rules) -> re.Pattern[str]:
    """The shared rule for a skill, or a plain word match for one the rules don't know."""
    canon = rules.skill_aliases.get(name.lower(), name)
    base = re.sub(r"\s*\(.*?\)", "", canon).strip()  # "LangGraph (beginner)" -> LangGraph
    if canon in rules.skills:
        return rules.skills[canon]
    if base in rules.skills:
        return rules.skills[base]
    return re.compile(rf"(?<![\w]){re.escape(base)}(?![\w])", re.I)


def _sections(text: str) -> tuple[str, str]:
    """(must-have text, nice-to-have text), split by the headings JDs usually use."""
    must, nice, mode = [], [], "body"
    for line in text.splitlines():
        short = len(line.strip()) < 60
        if short and NICE_HEAD.search(line):
            mode = "nice"
        elif short and OTHER_HEAD.search(line):
            mode = "other"
        elif short and MUST_HEAD.search(line):
            mode = "must"
        elif mode == "must":
            must.append(line)
        elif mode == "nice":
            nice.append(line)
    return "\n".join(must), "\n".join(nice)


def term_pattern(term: str) -> re.Pattern[str]:
    """A loose match for a bank term: "multi-agent" also matches "multi agent(s)"."""
    words = [re.escape(w) for w in re.split(r"[\s/-]+", re.sub(r"\s*\(.*?\)", "", term)) if w]
    return re.compile(r"(?<![\w])" + r"[\s/-]?".join(words) + r"s?(?![\w])", re.I)


def read_jd(
    text: str,
    title: str = "",
    company: str = "",
    rules: Rules | None = None,
    extra_terms: list[str] | None = None,
) -> JD:
    """`extra_terms`: words from the user's bank (tech, fits) that the shared skill rules
    don't cover, such as "multi-agent" or "evaluation". They count, with a lower weight."""
    rules = rules or load_rules()
    jd = JD(text=text, title=title, company=company)
    must_text, nice_text = _sections(text)
    head = f"{title}\n{text[:600]}"
    terms = dict(rules.skills)
    for term in extra_terms or []:
        if len(term) > 2 and not any(p.search(term) for p in rules.skills.values()):
            terms.setdefault(term, term_pattern(term))
    for name, pat in terms.items():
        hits = list(pat.finditer(text))
        in_title = bool(pat.search(title))
        if not hits and not in_title:
            continue
        weight = min(len(hits), 4) + 3 * in_title + 1.5 * bool(pat.search(head))
        if name not in rules.skills:
            weight *= 0.5
        if pat.search(must_text):
            weight += 3
            jd.must.append(name)
        elif pat.search(nice_text):
            weight -= 0.5
            jd.nice.append(name)
        jd.skills[name] = weight
        jd.patterns[name] = pat
        surface = (hits[0].group(0) if hits else name).strip()
        jd.spelling[name] = surface if surface != surface.lower() else name
    if not must_text:  # no headed list: treat the most named skills as must-haves
        jd.must = [k for k, w in sorted(jd.skills.items(), key=lambda x: -x[1]) if w >= 3][:6]
    jd.domains = [label for _k, (label, _t, pat) in rules.domains.items() if pat.search(text)]
    jd.years = min_years(text, rules)
    return jd
