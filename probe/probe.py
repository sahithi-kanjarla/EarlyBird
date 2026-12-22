"""Throwaway: look at Freshteam and Zoho Recruit careers sites (robots.txt first)."""
import json, re, sys, time
from urllib import robotparser
import httpx

UA = "JobScoop/0.1.0"
SITES = [
    ("freshteam", "https://joinditto.freshteam.com", "/jobs"),
    ("freshteam", "https://travclan.freshteam.com", "/jobs"),
    ("freshteam", "https://ninjacart.freshteam.com", "/jobs"),
    ("zoho", "https://cheq.zohorecruit.in", "/jobs/careers"),
    ("zoho", "https://drinkprime.zohorecruit.in", "/jobs/careers"),
    ("zoho", "https://etmoney.zohorecruit.in", "/jobs/careers"),
    ("zoho", "https://3coresystems.zohorecruit.com", "/jobs/careers"),
]
c = httpx.Client(headers={"User-Agent": UA}, follow_redirects=True, timeout=30)

def show(label, url, rp, n=1500):
    if not rp.can_fetch(UA, url):
        print(f"   {label}: robots.txt DISALLOWS {url}"); return None
    time.sleep(1)
    try:
        r = c.get(url)
    except Exception as e:
        print(f"   {label}: {url} -> {type(e).__name__} {e}"); return None
    print(f"   {label}: {url} -> {r.status_code} {r.headers.get('content-type')} {len(r.content)}B final={r.url}")
    return r

for kind, base, path in SITES:
    print(f"\n===== {kind} {base}")
    rob = c.get(base + "/robots.txt")
    print("robots:", rob.status_code, "|", " / ".join(rob.text.strip().splitlines()[:25]) if rob.status_code == 200 else "")
    rp = robotparser.RobotFileParser(); rp.parse(rob.text.splitlines() if rob.status_code == 200 else [])
    r = show("page", base + path, rp)
    if r is None or r.status_code != 200:
        continue
    s = r.text
    lds = re.findall(r'<script[^>]*ld\+json[^>]*>(.*?)</script>', s, re.S)
    print("   json-ld blocks:", len(lds), [l.strip()[:300] for l in lds[:2]])
    print("   cf/challenge:", bool(re.search(r"cf-chl|_cf_chl|captcha|challenge-platform", s, re.I)))
    urls = sorted(set(re.findall(r'["\'](/[^"\' <>]*(?:api|json|jobs|recruit)[^"\' <>]*)["\']', s)))[:40]
    print("   paths in page:", urls)
    abs_urls = sorted(set(re.findall(r'https?://[^"\' <>]*(?:api|json)[^"\' <>]*', s)))[:20]
    print("   api-ish urls:", abs_urls)
    print("   scripts:", re.findall(r'<script[^>]*src="([^"]+)"', s)[:12])
    jobs = sorted(set(re.findall(r'href="([^"]*/jobs/[^"]+)"', s)))[:5]
    print("   job links:", len(jobs), jobs)
    txt = re.sub(r"<script.*?</script>|<style.*?</style>", " ", s, flags=re.S)
    txt = re.sub(r"<[^>]+>", " ", txt); print("   text:", re.sub(r"\s+", " ", txt)[:700])
    if jobs:
        j = jobs[0] if jobs[0].startswith("http") else base + jobs[0]
        jr = show("job", j, rp)
        if jr is not None and jr.status_code == 200:
            l2 = re.findall(r'<script[^>]*ld\+json[^>]*>(.*?)</script>', jr.text, re.S)
            print("   job json-ld:", [x.strip()[:1200] for x in l2[:2]])
    for extra in (["/hire/widgets/jobs.json", "/api/job_postings", "/jobs.json"] if kind == "freshteam"
                  else ["/recruit/v2/public/Job_Openings?pagename=Careers&source=CareerSite", "/jobs/careers?format=json"]):
        er = show("try", base + extra, rp)
        if er is not None: print("      ", er.text[:400].replace("\n", " "))
