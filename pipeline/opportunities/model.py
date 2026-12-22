"""What `python -m pipeline opportunities` writes (data/opportunities.json)."""

from __future__ import annotations

from datetime import datetime
from typing import Literal

from pydantic import BaseModel, Field

Kind = Literal["open_source", "fellowship", "hackathon", "issue", "program"]
Status = Literal["open", "upcoming", "closed", "unknown"]


class Milestone(BaseModel):
    label: str
    at: datetime | None = None  # exact, from the official site
    text: str = ""  # as the site words it when it gives no exact date ("early February")


class Opportunity(BaseModel):
    id: str
    name: str
    org: str = ""
    url: str
    kind: Kind
    what: str = ""
    tags: list[str] = Field(default_factory=list)
    status: Status = "unknown"
    opens_at: datetime | None = None
    deadline: datetime | None = None
    deadline_label: str = ""  # what the deadline is for ("Proposal deadline")
    starts_at: datetime | None = None
    ends_at: datetime | None = None
    location: str = ""
    milestones: list[Milestone] = Field(default_factory=list)
    note: str = ""  # e.g. "dates are approximate, as the site words them"
    source: str = ""  # where the dates came from
    checked_at: datetime | None = None
