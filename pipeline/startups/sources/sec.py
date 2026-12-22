"""SEC EDGAR Form D filings: official notices that a US company sold securities.

Live-checked 2026-12-22. The full-text search (efts.sec.gov) lists recent Form D
filings; each filing's primary_doc.xml (www.sec.gov) has the amount sold, the year of
incorporation and the executive officers. SEC's fair-access policy asks automated
clients to declare a contact in the User-Agent, so this source runs only when
JOBSCOOP_CONTACT is set. Pooled funds, SPVs and real-estate vehicles are skipped.
"""

from __future__ import annotations

import re
from datetime import UTC, datetime, timedelta
from xml.etree import ElementTree as ET

from pipeline.http import PoliteClient
from pipeline.startups.model import Founder, Mention, Source

SEARCH = "https://efts.sec.gov/LATEST/search-index"
DOC = "https://www.sec.gov/Archives/edgar/data/{cik}/{adsh}/primary_doc.xml"
FILING = "https://www.sec.gov/Archives/edgar/data/{cik}/{adsh}/"
OPERATING = re.compile(r"\b(inc|corp|corporation|pbc|co|labs)\b\.?\s*$", re.I)
NOT_STARTUP = re.compile(
    r"\b(fund|funds|llc|lp|l\.p|trust|holdings|capital|partners|series|ventures|spv|"
    r"properties|realty|real estate|investments?|reit|bancorp|bank|acquisition)\b",
    re.I,
)
SKIP_INDUSTRY = re.compile(r"pooled|real estate|reit|oil and gas|mining|commercial banking", re.I)
MAX_RAISE_USD = 20e6
MAX_AGE_YEARS = 3


def clean_name(display: str) -> str:
    return re.sub(r"\s*\(CIK \d+\)\s*$", "", display).strip()


def filings(search_json: dict) -> list[dict]:
    """Form D filings by likely startups: {name, cik, adsh, location, date}."""
    out = []
    for hit in search_json.get("hits", {}).get("hits", []):
        s = hit.get("_source", {})
        name = clean_name((s.get("display_names") or [""])[0])
        items = s.get("items") or []
        if s.get("form") != "D" or any(i.startswith("3C") for i in items):
            continue  # amendments, and funds exempt under the Investment Company Act
        if not OPERATING.search(name) or NOT_STARTUP.search(name):
            continue
        out.append(
            {
                "name": name,
                "cik": str(int((s.get("ciks") or ["0"])[0])),
                "adsh": s.get("adsh", ""),
                "location": (s.get("biz_locations") or [""])[0],
                "date": s.get("file_date"),
            }
        )
    return out


def _find(root: ET.Element, path: str) -> str:
    el = root.find(path)
    return (el.text or "").strip() if el is not None else ""


def parse_doc(xml: str) -> dict:
    """Facts from primary_doc.xml: industry, year, amount_sold, officers."""
    try:
        root = ET.fromstring(xml.strip())
    except ET.ParseError:
        return {}
    officers = []
    for p in root.iter("relatedPersonInfo"):
        roles = [r.text or "" for r in p.iter("relationship")]
        if "Executive Officer" in roles:
            first = _find(p, "relatedPersonName/firstName")
            last = _find(p, "relatedPersonName/lastName")
            officers.append(f"{first} {last}".strip().title())
    sold = _find(root, ".//offeringSalesAmounts/totalAmountSold")
    year = _find(root, ".//yearOfInc/value")
    return {
        "industry": _find(root, ".//industryGroup/industryGroupType"),
        "year": int(year) if year.isdigit() else None,
        "amount_sold": float(sold) if re.fullmatch(r"\d+(\.\d+)?", sold) else None,
        "officers": officers[:4],
    }


def mention(f: dict, doc: dict, now: datetime) -> Mention | None:
    if not doc or SKIP_INDUSTRY.search(doc.get("industry", "")):
        return None
    if doc.get("year") is None or doc["year"] < now.year - MAX_AGE_YEARS:
        return None
    sold = doc.get("amount_sold")
    if sold is not None and sold > MAX_RAISE_USD:
        return None
    date = datetime.fromisoformat(f["date"]).replace(tzinfo=UTC) if f.get("date") else None
    return Mention(
        name=re.sub(r",?\s*(inc|corp|pbc)\.?$", "", f["name"], flags=re.I).strip(),
        location=f["location"],
        round="round" if sold else None,
        amount_usd=sold or None,
        amount_text=f"${sold:,.0f} sold" if sold else "",
        founders=[Founder(name=n) for n in doc.get("officers", [])],
        tags=[doc["industry"]] if doc.get("industry") else [],
        source=Source(
            kind="sec",
            publisher="SEC EDGAR",
            url=FILING.format(cik=f["cik"], adsh=f["adsh"].replace("-", "")),
            title=f"Form D: {f['name']}",
            date=date,
        ),
    )


def fetch(
    client: PoliteClient, now: datetime, contact: str, days: int = 7, limit: int = 60
) -> tuple[list, list]:
    if not contact:
        return [], ["SEC EDGAR: skipped (set JOBSCOOP_CONTACT; SEC asks bots for a contact)"]
    params = {
        "forms": "D",
        "startdt": (now - timedelta(days=days)).date().isoformat(),
        "enddt": now.date().isoformat(),
    }
    try:
        r = client.get(SEARCH, params=params)
        found = filings(r.json()) if r.status == 200 else []
    except Exception as e:  # noqa: BLE001
        return [], [f"SEC EDGAR: {type(e).__name__}"]
    out, problems = [], []
    for f in found[:limit]:
        try:
            d = client.get(DOC.format(cik=f["cik"], adsh=f["adsh"].replace("-", "")))
        except Exception as e:  # noqa: BLE001
            problems.append(f"SEC EDGAR {f['adsh']}: {type(e).__name__}")
            continue
        m = mention(f, parse_doc(d.text), now) if d.status == 200 else None
        if m:
            out.append(m)
    return out, problems
