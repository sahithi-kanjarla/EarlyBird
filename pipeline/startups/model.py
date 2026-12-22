"""What the startups pipeline collects (`Mention`) and writes (`Startup`, data/startups.json)."""

from __future__ import annotations

from datetime import datetime
from typing import Literal

from pydantic import BaseModel, Field

SourceKind = Literal["news", "sec", "portfolio", "producthunt", "discovery"]
Verification = Literal["verified", "likely", "unconfirmed"]


class Source(BaseModel):
    kind: SourceKind
    publisher: str  # "Inc42", "SEC EDGAR", "Y Combinator", "Product Hunt", ...
    url: str
    title: str = ""
    date: datetime | None = None


class Founder(BaseModel):
    """Public name and public profile link only. Never an email."""

    name: str
    url: str | None = None


class Mention(BaseModel):
    """One source saying something about one company."""

    name: str
    domain: str | None = None
    one_liner: str = ""
    location: str = ""
    round: str | None = None  # pre_seed, seed, series_a, ..., or None
    amount_usd: float | None = None
    amount_text: str = ""  # as written: "₹25 Cr", "$3M"
    investors: list[str] = Field(default_factory=list)
    founders: list[Founder] = Field(default_factory=list)
    team_size: int | None = None
    stage: str | None = None  # as the source gives it, e.g. YC's "Early"
    batch: str | None = None  # accelerator batch, e.g. "YC W25"
    tags: list[str] = Field(default_factory=list)
    source: Source


class Round(BaseModel):
    """A funding event (PRD 5 FundingEvent): one round, many sources."""

    id: str  # company:round:YYYY-MM
    round: str
    amount_usd: float | None = None
    amount_text: str = ""
    investors: list[str] = Field(default_factory=list)
    announced_at: datetime | None = None
    sources: list[Source] = Field(default_factory=list)
    verification: Verification = "unconfirmed"


class Startup(BaseModel):
    id: str  # website domain when known, else "name:<slug>"
    name: str
    website: str | None = None
    one_liner: str = ""
    location: str = ""
    region: str = "unknown"  # india / us / europe / other / unknown
    stage: str | None = None
    total_raised_usd: float | None = None
    rounds: list[Round] = Field(default_factory=list)
    team_size: int | None = None
    founders: list[Founder] = Field(default_factory=list)
    batch: str | None = None
    tags: list[str] = Field(default_factory=list)
    sources: list[Source] = Field(default_factory=list)
    verification: Verification = "unconfirmed"
    coverage: int = 0  # distinct news publishers that wrote about it
    famous: bool = False
    company_id: str | None = None  # its id in data/companies.yaml, when we check its jobs
    board: dict | None = None  # {"ats", "slug", "url"} when we know its job board
    open_roles: int | None = None
    job_ids: list[str] = Field(default_factory=list)  # its jobs in data/jobs.json
    first_seen_at: datetime | None = None
    # Came with the first read of a whole list (a portfolio page we just added), so it is
    # new to us but not news: the app does not show it under "New today".
    baseline: bool = False
    last_activity_at: datetime | None = None
    hidden_score: int = 0
    hidden: bool = False
    hidden_reasons: list[str] = Field(default_factory=list)
