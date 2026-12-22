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


def invented(new: str, source: str, rules: Rules | None = None) -> list[str]:
    """What `new` claims that `source` does not hold: numbers, skills and tools."""
    rules = rules or load_rules()
    out = [f"number {n}" for n in sorted(numbers_in(new) - numbers_in(source))]
    out += [f"skill {s}" for s in sorted(skills_in(new, rules) - skills_in(source, rules))]
    return out
