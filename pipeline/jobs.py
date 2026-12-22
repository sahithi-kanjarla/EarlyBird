"""The jobs run: fetch every board, update history, verify, write `data/jobs.json`."""

from __future__ import annotations

import json
import time
import zlib
from collections import Counter
from concurrent.futures import ThreadPoolExecutor
from dataclasses import dataclass, field
from datetime import datetime, timedelta
from pathlib import Path

from pipeline import state as state_mod
from pipeline.enrich import company_row, job_facts
from pipeline.fetchers import FETCHERS, BoardResult
from pipeline.freshness import age_label, is_fresh, merge_duplicates, shown_time
from pipeline.http import PoliteClient
from pipeline.models import Company, Job
from pipeline.verify import verify

FEED_DAYS = 7  # jobs.json keeps open jobs new within this many days
DEAD_AFTER = 5  # skip boards that failed this many runs in a row
ACTIVE_DAYS = 7  # boards with a new job this recently are checked every run
QUIET_EVERY = timedelta(hours=12)  # other boards are checked this often
DETAIL_SHARDS = 64  # descriptions live in data/details/NN.json, loaded when a job is opened
DETAIL_FIELDS = ("description", "verify_reasons")


@dataclass
class RunReport:
    boards: Counter[str] = field(default_factory=Counter)
    merge: state_mod.MergeReport | None = None
    open_jobs: int = 0
    feed_jobs: int = 0
    fresh_24h: int = 0
    fresh_48h: int = 0
    skipped_dead: int = 0
    skipped_quiet: int = 0
    seconds: float = 0.0
    errors: list[str] = field(default_factory=list)


def fetch_all(
    client: PoliteClient, companies: list[Company], st: state_mod.State, now: datetime, workers: int
) -> list[tuple[Company, BoardResult]]:
    index = state_mod.open_index(st)

    def one(company: Company) -> tuple[Company, BoardResult]:
        key = state_mod.board_key(company.ats, company.ats_slug or "")
        return company, FETCHERS[company.ats](client, company, now, index.get(key, set()))

    with ThreadPoolExecutor(max_workers=workers) as pool:
        return list(pool.map(one, companies))


def due(board: state_mod.BoardState | None, now: datetime) -> bool:
    """Check a board this run? New, failing and recently active boards: always.
    Quiet boards: every QUIET_EVERY (their new jobs still carry the ATS's posted date)."""
    if board is None or board.last_ok_at is None or board.misses:
        return True
    if board.last_new_at and now - board.last_new_at < timedelta(days=ACTIVE_DAYS):
        return True
    return now - board.last_ok_at >= QUIET_EVERY - timedelta(minutes=10)


def feed(st: state_mod.State, companies: dict[str, Company], now: datetime) -> list[Job]:
    """Open jobs new within FEED_DAYS, verified, duplicates merged, newest first."""
    since = now - timedelta(days=FEED_DAYS)
    recent = []
    for job in st.open_jobs():
        when = shown_time(job) or job.first_seen_at
        if job.is_repost or when < since or job.company_id not in companies:
            continue
        recent.append(verify(job, companies[job.company_id]))
    merged = merge_duplicates(recent)
    merged.sort(key=lambda j: shown_time(j) or j.first_seen_at, reverse=True)
    return merged


def shard_of(job_id: str) -> int:
    return zlib.crc32(job_id.encode()) % DETAIL_SHARDS


def write_feed(
    path: Path,
    jobs: list[Job],
    companies: dict[str, Company],
    now: datetime,
    open_roles: dict[str, int] | None = None,
) -> None:
    """Write the list (`jobs.json`, small) and the details (`details/NN.json`).
    Each list entry has `shard`: the details file holding its description, plus the
    skills, domains and years asked that matching needs (pipeline/enrich.py).
    `open_roles`: open jobs per company id across all its boards (default: count `jobs`)."""
    used = {j.company_id for j in jobs}
    rows, shards = [], {}
    for j in jobs:
        row = j.model_dump(mode="json", exclude_none=True)
        detail = {k: row.pop(k) for k in DETAIL_FIELDS if k in row}
        row.update(job_facts(j).as_row())
        row["shard"] = shard_of(j.id)
        shards.setdefault(row["shard"], {})[j.id] = detail
        rows.append(row)
    data = {
        "generated_at": now.isoformat(timespec="seconds"),
        "window_days": FEED_DAYS,
        "count": len(jobs),
        "companies": {
            cid: company_row(
                companies[cid],
                [j for j in jobs if j.company_id == cid],
                (open_roles or Counter(j.company_id for j in jobs)).get(cid, 0),
            )
            for cid in sorted(used)
        },
        "jobs": rows,
    }
    details = path.parent / "details"
    details.mkdir(parents=True, exist_ok=True)
    for n in range(DETAIL_SHARDS):
        _write_json(details / f"{n:02d}.json", shards.get(n, {}))
    _write_json(path, data)


def write_index(path: Path, companies: list[Company]) -> None:
    """`companies_index.json`: every company we check, as [domain, name, ats, slug].
    The web app loads it only to look up a company named in a pasted hiring post."""
    rows = sorted({(c.id, c.name, c.ats, c.ats_slug or "") for c in companies})
    _write_json(path, [list(r) for r in rows])


def _write_json(path: Path, data: object) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    tmp = path.with_suffix(".tmp")
    tmp.write_text(json.dumps(data, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    tmp.replace(path)


def run(
    client: PoliteClient,
    companies: list[Company],
    state_path: Path,
    feed_path: Path,
    now: datetime,
    workers: int = 8,
    include_dead: bool = False,
    check_all: bool = False,
    always: set[str] | None = None,
) -> tuple[RunReport, list[Job]]:
    """`always`: board keys checked every run regardless of schedule (the watchlist)."""
    started = time.monotonic()
    report = RunReport()
    st = state_mod.load(state_path)
    active = []
    for c in companies:
        board = st.boards.get(state_mod.board_key(c.ats, c.ats_slug or ""))
        key = state_mod.board_key(c.ats, c.ats_slug or "")
        if board and board.misses >= DEAD_AFTER and not include_dead:
            report.skipped_dead += 1
        elif check_all or key in (always or set()) or due(board, now):
            active.append(c)
        else:
            report.skipped_quiet += 1
    results = fetch_all(client, active, st, now, workers)
    for _company, res in results:
        report.boards[res.status] += 1
        if res.error:
            report.errors.append(f"{res.ats}:{res.slug} {res.error}")
    report.merge = state_mod.merge(st, results, now)
    by_id = {c.id: c for c in companies}
    jobs = feed(st, by_id, now)
    write_feed(feed_path, jobs, by_id, now, Counter(j.company_id for j in st.open_jobs()))
    write_index(feed_path.parent / "companies_index.json", companies)
    state_mod.save(st, state_path)
    report.open_jobs = len(st.open_jobs())
    report.feed_jobs = len(jobs)
    report.fresh_24h = sum(is_fresh(j, 24, now) for j in jobs)
    report.fresh_48h = sum(is_fresh(j, 48, now) for j in jobs)
    report.seconds = time.monotonic() - started
    return report, jobs


def fresh_lines(jobs: list[Job], companies: dict[str, Company], hours: float, now: datetime):
    """Human-readable lines for `jobs --fresh N`."""
    for j in jobs:
        if not is_fresh(j, hours, now):
            continue
        name = companies[j.company_id].name if j.company_id in companies else j.company_id
        where = ", ".join(j.locations[:2]) + (" +more" if len(j.locations) > 2 else "")
        badge = "verified" if j.verified else "unverified"
        yield (
            f"{age_label(j, now):>9} | {j.title[:60]:60} | {name[:20]:20} | "
            f"{where[:30]:30} | {j.type:10} | {j.remote:7} | {badge}\n"
            f"{'':>9}   {j.apply_url}"
        )
