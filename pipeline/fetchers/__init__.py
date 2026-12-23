"""ATS fetchers. Each exposes `fetch(client, company, now, known_ids) -> BoardResult`."""

from pipeline.fetchers import (
    amazon,
    ashby,
    eightfold,
    freshteam,
    gem,
    greenhouse,
    joblist,
    jsonld,
    keka,
    kula,
    lever,
    oracle,
    phenom,
    recruitee,
    teamtailor,
    workable,
    zoho,
)
from pipeline.fetchers.base import BoardResult

FETCHERS = {
    "amazon": amazon.fetch,  # one company: Amazon's own jobs site
    "eightfold": eightfold.fetch,
    "phenom": phenom.fetch,
    "greenhouse": greenhouse.fetch,
    "lever": lever.fetch,
    "ashby": ashby.fetch,
    "gem": gem.fetch,
    "keka": keka.fetch,
    "kula": kula.fetch,
    "oracle": oracle.fetch,
    "workable": workable.fetch,
    "recruitee": recruitee.fetch,
    "teamtailor": teamtailor.fetch,
    "freshteam": freshteam.fetch,
    "zoho_recruit": zoho.fetch,
    "careers_page": jsonld.fetch,  # JSON-LD JobPosting data on the company's own site
    "careers_list": joblist.fetch,  # the plain list of jobs on the company's own site
}

__all__ = ["FETCHERS", "BoardResult"]
