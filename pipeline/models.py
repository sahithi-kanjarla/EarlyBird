"""Data model for everything JobScoop stores (PRD section 5).

Every source is normalized into these classes before it is written to `data/*.json`.
Datetimes are timezone-aware UTC.
"""

from __future__ import annotations

from datetime import UTC
from typing import Annotated, Literal

from pydantic import (
    AfterValidator,
    AwareDatetime,
    BaseModel,
    ConfigDict,
    Field,
    HttpUrl,
    field_validator,
)

Ats = Literal[
    "amazon",
    "eightfold",
    "phenom",
    "greenhouse",
    "lever",
    "ashby",
    "gem",
    "smartrecruiters",
    "workable",
    "recruitee",
    "teamtailor",
    "freshteam",
    "workday",
    "keka",
    "kula",
    "oracle",
    "darwinbox",
    "zoho_recruit",
    "teamtailor",
    "personio",
    "careers_page",
    "careers_list",
    "unknown",
]
CompanyType = Literal["product", "service", "unknown"]
JobType = Literal["full_time", "internship", "new_grad", "contract", "unknown"]
Remote = Literal["remote", "hybrid", "onsite", "unknown"]
RemoteScope = Literal["global", "india", "us_only", "unknown"]
FundingVerification = Literal["verified", "likely", "unconfirmed"]
OpportunityKind = Literal["program", "fellowship", "open_source", "hackathon"]


class Model(BaseModel):
    """Base for all records: reject unknown fields so typos fail loudly."""

    model_config = ConfigDict(extra="forbid")


UtcDatetime = Annotated[AwareDatetime, AfterValidator(lambda v: v.astimezone(UTC))]
"""A timezone-aware datetime, stored as UTC. Naive datetimes are rejected."""


def make_job_id(ats: str, slug: str, job_id: str | int) -> str:
    """Build the stable job id `ats:slug:job_id` (PRD 6.3)."""
    return f"{ats}:{slug}:{job_id}"


class Salary(Model):
    min: float | None = None
    max: float | None = None
    currency: str | None = None
    interval: str | None = None  # as the source states it, e.g. "1 YEAR"
    text: str | None = None  # original human summary, e.g. "$207K - $285K"


class Company(Model):
    id: str  # website domain, e.g. "stripe.com"
    name: str
    aliases: list[str] = Field(default_factory=list)
    website: HttpUrl | None = None
    careers_url: HttpUrl | None = None
    ats: Ats = "unknown"
    ats_slug: str | None = None
    ats_linked: bool = False  # the company's own website links to this ATS board
    type: CompanyType = "unknown"
    stage: str | None = None
    team_size: int | None = None
    location: str | None = None
    sources: list[str] = Field(default_factory=list)
    first_seen_at: UtcDatetime | None = None

    @field_validator("id")
    @classmethod
    def _domain_id(cls, v: str) -> str:
        v = v.strip().lower()
        if not v or "/" in v or " " in v or "." not in v:
            raise ValueError(f"company id must be a bare domain, got {v!r}")
        return v.removeprefix("www.")


class Job(Model):
    id: str  # "ats:slug:job_id"
    company_id: str
    title: str
    type: JobType = "unknown"
    level: str | None = None
    locations: list[str] = Field(default_factory=list)
    remote: Remote = "unknown"
    remote_scope: RemoteScope = "unknown"
    department: str | None = None
    description: str | None = None
    apply_url: HttpUrl
    posted_at: UtcDatetime | None = None  # from the ATS, if it gives one
    first_seen_at: UtcDatetime
    last_seen_at: UtcDatetime
    closed_at: UtcDatetime | None = None
    is_repost: bool = False
    baseline: bool = False  # seen in the first fetch of its board: only the ATS date counts
    verified: bool = False
    verify_reasons: list[str] = Field(default_factory=list)
    salary: Salary | None = None
    source: str  # where it came from, e.g. "greenhouse"
    # Read once from the full posting (pipeline/enrich.py); None: not read yet.
    skills: list[str] | None = None
    domains: list[str] | None = None
    exp_min: int | None = None  # years asked; 0 = freshers welcome; None = not stated
    # The whole posting, only between fetching a recent job and reading its facts. Never saved.
    full_text: str | None = Field(default=None, exclude=True, repr=False)

    @field_validator("id")
    @classmethod
    def _job_id_shape(cls, v: str) -> str:
        if v.count(":") < 2 or any(not part for part in v.split(":", 2)):
            raise ValueError(f"job id must look like 'ats:slug:job_id', got {v!r}")
        return v


class FundingEvent(Model):
    id: str  # "company_id:round:YYYY-MM"
    company_id: str
    round: str
    amount: float | None = None
    currency: str | None = None
    investors: list[str] = Field(default_factory=list)
    announced_at: UtcDatetime | None = None
    sources: list[HttpUrl] = Field(default_factory=list)
    verification: FundingVerification = "unconfirmed"


class Opportunity(Model):
    id: str
    name: str
    org: str
    kind: OpportunityKind
    paid: bool | None = None
    stipend: str | None = None
    eligibility: str | None = None
    opens_at: UtcDatetime | None = None
    deadline: UtcDatetime | None = None
    url: HttpUrl
    tags: list[str] = Field(default_factory=list)


class NewsItem(Model):
    id: str
    title: str
    source: str
    url: HttpUrl
    published_at: UtcDatetime | None = None
    summary: str | None = None  # one line
    tags: list[str] = Field(default_factory=list)


ALL_MODELS: dict[str, type[Model]] = {
    "Company": Company,
    "Job": Job,
    "FundingEvent": FundingEvent,
    "Opportunity": Opportunity,
    "NewsItem": NewsItem,
}
