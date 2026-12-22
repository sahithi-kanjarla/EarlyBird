"""Which jobs the feed keeps for a region (`JOBSCOOP_REGION`, default "india").

A job is kept when one of its locations is in India, or when it is remote and open to
India: worldwide, India, or Asia-Pacific. A remote job that does not say from where is
dropped: "remote" alone very often means US-only, so it is no evidence for India.
"""

from __future__ import annotations

import re

from pipeline import classify
from pipeline.models import Job

INDIA = re.compile(
    r"\b(india|bengaluru|bangalore|hyderabad|mumbai|pune|gurugram|gurgaon|delhi|noida|"
    r"chennai|kolkata|ahmedabad|jaipur|kochi|coimbatore|indore|chandigarh|"
    r"thiruvananthapuram|trivandrum|mysuru|mysore|bhubaneswar|vadodara|surat|lucknow|nagpur|"
    r"mohali|gandhinagar|gift[- ]city|visakhapatnam|vizag|vijayawada|raipur|thane|faridabad|"
    r"ghaziabad|baroda|nashik|bhopal|patna|dehradun|karnataka|maharashtra|telangana|tamil nadu|"
    r"kerala|gujarat|haryana|uttar pradesh|west bengal|rajasthan|andhra pradesh|"
    r"madhya pradesh|odisha)\b|(?-i:\bIND\b)",
    re.I,
)
ELSEWHERE = re.compile(r"\bpakistan\b", re.I)  # Hyderabad is also a city in Pakistan
ASIA_PACIFIC = re.compile(r"\b(apac|asia[- ]pacific|asia)\b", re.I)
REGIONS = ("india", "all")


def in_india(job: Job) -> bool:
    return any(INDIA.search(loc) and not ELSEWHERE.search(loc) for loc in job.locations)


def open_to_india(job: Job) -> bool:
    """In India, or remote from anywhere that includes India."""
    if in_india(job):
        return True
    if job.remote != "remote":
        return False
    return any(classify.is_worldwide(loc) or ASIA_PACIFIC.search(loc) for loc in job.locations)


def keep(job: Job, region: str) -> bool:
    return region != "india" or open_to_india(job)
