"""Job history across runs (PRD 6.1-6.3).

Every job we have ever seen is kept here with its first_seen_at, last_seen_at and closed_at.
Stored as gzipped JSON in `data/state/jobs_state.json.gz`.
"""

from __future__ import annotations

import gzip
from dataclasses import dataclass, field
from datetime import datetime, timedelta
from pathlib import Path

from pydantic import BaseModel, Field

from pipeline.enrich import read_facts
from pipeline.fetchers.base import INDIA_RECENT, RECENT, BoardResult
from pipeline.freshness import shown_time
from pipeline.models import Company, Job, UtcDatetime
from pipeline.region import open_to_india
from pipeline.text import norm_title

REPOST_WINDOW = timedelta(days=30)
FORGET_CLOSED = timedelta(days=60)  # closed jobs are forgotten after this
FAILING = 5  # a board that failed this many times in a row is asked only every ASK_AGAIN
ASK_AGAIN = timedelta(hours=24)
LOST_AFTER = timedelta(days=3)  # jobs of a board that has failed for this long are closed
SUDDENLY_EMPTY = 5  # a board with this many open jobs must answer "no jobs" twice to be believed
UNSURE = "empty once"  # its status in between


class BoardState(BaseModel):
    first_ok_at: UtcDatetime | None = None
    last_ok_at: UtcDatetime | None = None
    last_status: str = "never"
    misses: int = 0  # consecutive failed fetches (404 counts)
    last_try_at: UtcDatetime | None = None  # last fetch, whatever came of it
    last_new_at: UtcDatetime | None = None  # last time a genuinely new job appeared


class State(BaseModel):
    jobs: dict[str, Job] = Field(default_factory=dict)
    boards: dict[str, BoardState] = Field(default_factory=dict)

    def known_ids(self, board_key: str) -> set[str]:
        return open_index(self).get(board_key, set())

    def open_jobs(self) -> list[Job]:
        return [j for j in self.jobs.values() if j.closed_at is None]


@dataclass
class MergeReport:
    new: list[str] = field(default_factory=list)
    closed: list[str] = field(default_factory=list)
    reopened: list[str] = field(default_factory=list)
    reposts: list[str] = field(default_factory=list)
    seen: int = 0


def board_key(ats: str, slug: str) -> str:
    return f"{ats}:{slug}"


def open_index(state: State) -> dict[str, set[str]]:
    """Open job ids by board key, built in one pass (job id = `board_key:job_id`)."""
    index: dict[str, set[str]] = {}
    for job_id, job in state.jobs.items():
        if job.closed_at is None:
            index.setdefault(job_id.rsplit(":", 1)[0], set()).add(job_id)
    return index


def merge(state: State, results: list[tuple[Company, BoardResult]], now: datetime) -> MergeReport:
    """Fold one run's fetch results into the state."""
    report = MergeReport()
    closed_by_title = _recently_closed(state, now)
    index = open_index(state)
    for _company, res in results:
        key = board_key(res.ats, res.slug)
        board = state.boards.setdefault(key, BoardState())
        was, board.last_status, board.last_try_at = board.last_status, res.status, now
        if not res.fetched:
            if res.error != "HTTP 429":  # "ask later" says nothing about the board
                board.misses += 1
            continue  # unknown current list: do not close anything
        if res.status == "empty" and was != UNSURE and len(index.get(key, ())) >= SUDDENLY_EMPTY:
            board.last_status = UNSURE  # a hiccup or a real change: the next run asks again
            continue
        first_fetch = board.first_ok_at is None
        present = set()
        new_before = len(report.new)
        for job in res.jobs:
            present.add(job.id)
            _merge_job(state, job, first_fetch, closed_by_title, report, now)
        if not first_fetch and len(report.new) > new_before:
            board.last_new_at = now
        # A board that posted a job two days ago is active even if we met it yesterday, with
        # all its jobs at once: without this it was asked every 12 hours, not every run.
        posted = max((j.posted_at for j in res.jobs if j.posted_at), default=None)
        if posted and posted <= now and (not board.last_new_at or posted > board.last_new_at):
            board.last_new_at = posted
        for job_id in index.get(key, set()) - present:
            posted = state.jobs[job_id].posted_at
            if res.read_back_to and (not posted or posted <= res.read_back_to):
                continue
            state.jobs[job_id].closed_at = now
            report.closed.append(job_id)
        board.first_ok_at = board.first_ok_at or now
        board.last_ok_at = now
        board.misses = 0
    _close_lost(state, index, report, now)
    _prune(state, now)
    return report


def _close_lost(state: State, index: dict, report: MergeReport, now: datetime) -> None:
    """Close the jobs of boards that have failed for days: nobody can tell if they are open.
    If the board comes back, its jobs open again with their old dates."""
    for key, board in state.boards.items():
        lost = board.last_ok_at is None or now - board.last_ok_at >= LOST_AFTER
        if board.misses >= FAILING and lost:
            for job_id in index.get(key, ()):
                if state.jobs[job_id].closed_at is None:
                    state.jobs[job_id].closed_at = now
                    report.closed.append(job_id)


def _merge_job(state, job, first_fetch, closed_by_title, report, now) -> None:
    old = state.jobs.get(job.id)
    if old:
        report.seen += 1
        job.first_seen_at = old.first_seen_at
        job.is_repost = old.is_repost
        job.baseline = old.baseline
        job.description = job.description or old.description
        if not job.locations and old.locations:  # read once from the job's own page
            job.locations, job.remote, job.remote_scope = (
                old.locations,
                old.remote,
                old.remote_scope,
            )
        if old.skills is not None and old.title == job.title:  # already read
            job.skills, job.domains, job.exp_min = old.skills, old.domains, old.exp_min
            job.full_text = None
        if old.closed_at:
            report.reopened.append(job.id)
    else:
        report.new.append(job.id)
        job.baseline = first_fetch
        earlier = closed_by_title.get((job.company_id, norm_title(job.title)))
        if earlier and not first_fetch:
            job.is_repost = True
            job.first_seen_at = earlier.first_seen_at
            report.reposts.append(job.id)
    read_facts(job)
    job.last_seen_at = now
    job.closed_at = None
    state.jobs[job.id] = job


def _recently_closed(state: State, now: datetime) -> dict[tuple[str, str], Job]:
    """Jobs closed in the last 30 days, by (company, normalized title): repost candidates.
    Not those of a board that is failing: they were closed because nobody could look, so a job
    of the same name when it comes back is no repost."""
    failing = {key for key, b in state.boards.items() if b.misses >= FAILING}
    found: dict[tuple[str, str], Job] = {}
    for job in state.jobs.values():
        lost = job.id.rsplit(":", 1)[0] in failing
        if job.closed_at and not lost and now - job.closed_at <= REPOST_WINDOW:
            key = (job.company_id, norm_title(job.title))
            if key not in found or job.first_seen_at < found[key].first_seen_at:
                found[key] = job
    return found


def _prune(state: State, now: datetime) -> None:
    for job_id in list(state.jobs):
        job = state.jobs[job_id]
        if job.closed_at and now - job.closed_at > FORGET_CLOSED:
            del state.jobs[job_id]
            continue
        # Its real age, as the feed counts it: a job from months ago that we first saw
        # yesterday is not shown, so its text is not kept either.
        age = now - (shown_time(job) or job.first_seen_at)
        keep = INDIA_RECENT if open_to_india(job) else RECENT
        if job.description and age > keep:
            job.description = job.skills = job.domains = job.exp_min = None


def load(path: Path) -> State:
    if not path.exists():
        return State()
    with gzip.open(path, "rt", encoding="utf-8") as fh:
        return State.model_validate_json(fh.read())


def save(state: State, path: Path) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    tmp = path.with_suffix(".tmp")
    with gzip.open(tmp, "wt", encoding="utf-8") as fh:
        fh.write(state.model_dump_json())
    tmp.replace(path)
