"""What we keep about a hiring post: enough for one row and a link, nothing personal."""

from __future__ import annotations

from datetime import datetime
from typing import Literal

from pydantic import BaseModel, Field

Site = Literal["hn", "reddit", "linkedin", "x"]


class RawPost(BaseModel):
    """A post as a source gave it, before we know if it is a hiring post."""

    site: Site
    url: str
    text: str
    title: str = ""
    posted_at: datetime | None = None
    via: str  # "hn", "reddit", "tavily", "exa"


class Post(BaseModel):
    id: str
    site: Site
    via: str
    url: str
    role: str
    more_roles: int = 0  # other roles named in the same post
    company: str | None = None
    place: str | None = None
    remote: bool = False
    remote_open: bool = False  # says worldwide, India or Asia, not just "remote"
    by: Literal["hirer", "shared"] = "hirer"  # by the person hiring, or passed on by others
    level: Literal["fresher", "open", "senior"] = "open"
    keys: list[str] = Field(default_factory=list)  # role keys from data/match_rules.json
    skills: list[str] = Field(default_factory=list)
    posted_at: datetime
    found_at: datetime
