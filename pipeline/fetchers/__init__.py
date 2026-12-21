"""ATS fetchers. Each exposes `fetch(client, company, now, known_ids) -> BoardResult`."""

from pipeline.fetchers import ashby, greenhouse, keka, lever
from pipeline.fetchers.base import BoardResult

FETCHERS = {
    "greenhouse": greenhouse.fetch,
    "lever": lever.fetch,
    "ashby": ashby.fetch,
    "keka": keka.fetch,
}

__all__ = ["FETCHERS", "BoardResult"]
