"""What `python -m pipeline opportunities` writes (data/opportunities.json)."""

from __future__ import annotations

from datetime import datetime
from typing import Literal

from pydantic import BaseModel, Field

Kind = Literal[
    "hackathon",
    "competition",
    "research",
    "paper",
    "fellowship",
    "grant",
    "scholarship",
    "startup",
    "open_source",
    "issue",
    "course",
    "event",
    "talk",
    "earn",  # paid writing, bounties
    "community",
    "program",
    "hiring",  # large fresher drives, from the company's own careers page
]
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
    who: str = ""  # who can enter, as the organiser says. Empty: not stated
    cost: str = ""  # what it costs you. Empty: not stated
    pay: str = ""  # stipend, prize or grant. Empty: not stated
    # Can a 2026 graduate in India enter? None: the source does not say.
    grad_ok: bool | None = None
    india_ok: bool | None = None
    first_seen_at: datetime | None = None
    deadline_text: str = ""  # the official page's own sentence behind the deadline or status
    # Nothing to apply for in time: a course or a bounty board that is there all year.
    always: bool = False
    unconfirmed: str = ""  # why the status could not be confirmed, in plain words
    note: str = ""  # e.g. "dates are approximate, as the site words them"
    source: str = ""  # where the dates came from
    checked_at: datetime | None = None  # when the official page last answered
