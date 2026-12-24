"""The user's writing rules (`profile/writing-rules.md`) and the fact check that every
generated line must pass: no number, skill or tool that the profile does not hold."""

from __future__ import annotations

import re
from dataclasses import dataclass, field
from pathlib import Path

from pipeline.rules import Rules, load_rules

NUMBER = re.compile(r"\d+(?:[.,]\d+)*")
DEFAULT_BANNED = ["passionate", "motivated", "seeking opportunities", "hardworking", "team player"]


@dataclass
class WritingRules:
    no_dashes: bool = True
    banned: list[str] = field(default_factory=lambda: list(DEFAULT_BANNED))

    def apply(self, text: str) -> str:
        """Fix what can be fixed safely: dashes in prose become commas or "to"."""
        if self.no_dashes:
            text = re.sub(r"(?<=\d)\s*[–—]\s*(?=\d)", " to ", text)
            text = re.sub(r"\s*[—–]\s*", ", ", text)
            text = re.sub(r"(?<=\w) -- (?=\w)", ", ", text)  # prose "--", not "2022 -- 2026"
        return text

    def problems(self, text: str) -> list[str]:
        out = []
        if self.no_dashes and re.search(r"[—–]", text):
            out.append("has an em or en dash")
        out += [f'uses "{w}"' for w in self.banned if re.search(rf"\b{re.escape(w)}\b", text, re.I)]
        return out


def load_writing_rules(path: Path | None) -> WritingRules:
    if not path or not path.exists():
        return WritingRules()
    text = path.read_text(encoding="utf-8").lower()
    rules = WritingRules(no_dashes=bool(re.search(r"no em dash|no en dash|no dashes", text)))
    m = re.search(r"never use:?(.+)", text)
    if m:
        rules.banned = [w.strip(" .`'\"") for w in re.split(r",| or ", m.group(1)) if w.strip(" .")]
    return rules


def numbers_in(text: str) -> set[str]:
    return {n.replace(",", "") for n in NUMBER.findall(text)}


def skills_in(text: str, rules: Rules | None = None) -> set[str]:
    rules = rules or load_rules()
    return {k for k, pat in rules.skills.items() if pat.search(text)}


# Words that raise what someone did. They need the same word (or its family) in the source.
CLAIMS = {
    "leading people": r"\b(?:led|leads?|leading|leadership|headed|managed|managing|manager|"
    r"supervised|mentored|head of|president|captain)\b",
    "seniority": r"\b(?:senior|expert|expertise|seasoned|specialist|principal|architect(?:ed)?)\b",
    "years of experience": r"\byears?\b|\bexperienced\b",
    "an award": r"\b(?:award\w*|won|winner|prize|ranked|first place|honou?rs?)\b",
    "a certificate": r"\bcertifi\w+\b",
    "a publication": r"\bpublished\b|\bpatent\w*\b",
    "production use": r"\bproduction\b|\bat scale\b|\bcustomers?\b|\bclients?\b",
}


def claims_in(text: str) -> set[str]:
    return {name for name, pat in CLAIMS.items() if re.search(pat, text, re.I)}


def names_in(text: str) -> set[str]:
    """Capitalised words that do not start a sentence, and words such as "GraphQL"."""
    text = text.replace("**", "")
    found = re.findall(r"(?<=[a-z0-9,;:)] )[A-Z][\w+#-]+|\b[a-z]*[A-Z]+[a-z]+[A-Z]\w*", text)
    return {w.lower() for w in found}


def unsupported(new: str, source: str, rules: Rules | None = None) -> list[str]:
    """The strict check for resume lines: on top of `invented`, no name (tool, company, place)
    and no bigger claim ("led", "award", "production") that the source does not make."""
    known = set(re.findall(r"[\w+#-]+", source.lower()))
    out = invented(new, source, rules)
    out += [f"name {n}" for n in sorted(names_in(new) - known) if n.rstrip("s") not in known]
    return out + [f"claim: {c}" for c in sorted(claims_in(new) - claims_in(source))]


def invented(new: str, source: str, rules: Rules | None = None) -> list[str]:
    """What `new` claims that `source` does not hold: numbers, skills and tools."""
    rules = rules or load_rules()
    out = [f"number {n}" for n in sorted(numbers_in(new) - numbers_in(source))]
    out += [f"skill {s}" for s in sorted(skills_in(new, rules) - skills_in(source, rules))]
    return out
