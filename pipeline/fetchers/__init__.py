"""ATS fetchers. Each exposes `fetch(client, company, now, known_ids) -> BoardResult`."""

from pipeline.fetchers import ashby, greenhouse, jsonld, keka, lever, recruitee, workable
from pipeline.fetchers.base import BoardResult

FETCHERS = {
    "greenhouse": greenhouse.fetch,
    "lever": lever.fetch,
    "ashby": ashby.fetch,
    "keka": keka.fetch,
    "workable": workable.fetch,
    "recruitee": recruitee.fetch,
    "careers_page": jsonld.fetch,  # JSON-LD JobPosting data on the company's own site
}

__all__ = ["FETCHERS", "BoardResult"]
