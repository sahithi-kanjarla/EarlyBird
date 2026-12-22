"""The project bank (`profile/projects.yaml`): the only source of facts for tailoring."""

from __future__ import annotations

from pathlib import Path
from typing import Literal

import yaml
from pydantic import BaseModel, Field


class Pitch(BaseModel):
    fits: list[str] = Field(default_factory=list)
    text: str


class Education(BaseModel):
    degree: str
    school: str = ""
    dates: str = ""
    detail: str = ""


class Entry(BaseModel):
    """One job or project, with its raw bullets."""

    id: str
    title: str = ""  # projects
    tagline: str = ""
    note: str = ""  # "group project", "in progress": always shown
    org: str = ""  # experience
    role: str = ""
    dates: str = ""
    location: str = ""
    include: Literal["always", "when_relevant", "auto"] = "auto"
    when: list[str] = Field(default_factory=list)  # words in the JD that make it relevant
    links: dict[str, str] = Field(default_factory=dict)
    tech: list[str] = Field(default_factory=list)
    fits: list[str] = Field(default_factory=list)
    bullets: list[str] = Field(default_factory=list)


class Achievement(BaseModel):
    text: str
    include: Literal["always", "when_relevant"] = "when_relevant"
    tags: list[str] = Field(default_factory=list)


class Person(BaseModel):
    name: str = ""
    headline: str = ""


class Bank(BaseModel):
    person: Person = Field(default_factory=Person)
    education: list[Education] = Field(default_factory=list)
    skills: dict[str, list[str]] = Field(default_factory=dict)
    summaries: list[Pitch] = Field(default_factory=list)
    experience: list[Entry] = Field(default_factory=list)
    projects: list[Entry] = Field(default_factory=list)
    achievements: list[Achievement] = Field(default_factory=list)

    def all_skills(self) -> list[str]:
        """Every skill or tool named anywhere in the bank (what the user may claim)."""
        seen: dict[str, None] = {}
        for group in self.skills.values():
            seen.update(dict.fromkeys(group))
        for e in [*self.experience, *self.projects]:
            seen.update(dict.fromkeys(e.tech))
        return list(seen)

    def fact_text(self) -> str:
        """All the words the bank holds, for checking generated text against."""
        parts = [self.person.headline, *self.all_skills()]
        parts += [p.text for p in self.summaries]
        parts += [f"{e.degree} {e.school} {e.dates} {e.detail}" for e in self.education]
        for e in [*self.experience, *self.projects]:
            parts += [e.title, e.tagline, e.org, e.role, e.dates, e.note, *e.bullets]
        parts += [a.text for a in self.achievements]
        return "\n".join(parts)


def load_bank(path: Path) -> Bank:
    return Bank.model_validate(yaml.safe_load(path.read_text(encoding="utf-8")) or {})
