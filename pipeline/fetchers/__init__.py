"""ATS fetchers. Each exposes `fetch(client, company, now, known_ids) -> BoardResult`."""

from pipeline.fetchers import ashby, greenhouse, lever
from pipeline.fetchers.base import BoardResult

FETCHERS = {"greenhouse": greenhouse.fetch, "lever": lever.fetch, "ashby": ashby.fetch}

__all__ = ["FETCHERS", "BoardResult"]
