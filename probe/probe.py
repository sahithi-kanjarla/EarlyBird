"""Throwaway, round 2: full robots.txt, Zoho JSON fields, RSS, Freshteam JobPosting fields."""
import json, re, time
from urllib import robotparser
import httpx

UA = "JobScoop/0.1.0"
c = httpx.Client(headers={"User-Agent": UA}, follow_redirects=True, timeout=30)

def robots(base):
    r = c.get(base + "/robots.txt"); rp = robotparser.RobotFileParser(); rp.parse(r.text.splitlines())
    return r.text, rp

print("===== ZOHO robots.txt (full)")
txt, rp = robots("https://cheq.zohorecruit.in"); print(txt)
for base in ("https://cheq.zohorecruit.in", "https://drinkprime.zohorecruit.in", "https://3coresystems.zohorecruit.com", "https://nosuchco-xyz123.zohorecruit.in"):
    u = base + "/recruit/v2/public/Job_Openings?pagename=Careers&source=CareerSite"
    print("\n===== ZOHO", u, "allowed:", rp.can_fetch(UA, u)); time.sleep(1)
    r = c.get(u); print(r.status_code, r.headers.get("content-type"), len(r.content))
    try:
        d = r.json()
    except Exception:
        print(r.text[:300]); continue
    print("top keys:", list(d.keys()), "info:", {k: v for k, v in d.items() if k != "data"})
    data = d.get("data") or []
    print("count:", len(data))
    if data:
        print("keys:", sorted(data[0].keys()))
        one = {k: (v[:150] if isinstance(v, str) else v) for k, v in data[0].items()}
        print("first:", json.dumps(one, ensure_ascii=False)[:3000])
        for k in ("Date_Opened", "Publish", "Job_Type", "Work_Experience", "Remote_Job", "City", "State", "Country", "Job_Opening_Status", "Created_Time", "Modified_Time", "id", "$url", "Posting_Title"):
            print(f"  {k}:", sorted({str(x.get(k))[:40] for x in data})[:8])
for p in ("/recruit/downloadrssfeed", "/recruit/sitemapfeed", "/jobs/careers/rss"):
    u = "https://cheq.zohorecruit.in" + p; time.sleep(1)
    r = c.get(u); print("\n=====", u, r.status_code, r.headers.get("content-type"), len(r.content)); print(r.text[:800])

print("\n===== FRESHTEAM robots/job")
txt, rp = robots("https://ninjacart.freshteam.com")
r = c.get("https://ninjacart.freshteam.com/jobs"); s = r.text
links = sorted(set(re.findall(r'href="(/jobs/[^"]+)"', s)))
print("listing links:", len(links))
m = re.search(r'(<li[^>]*>.{0,1500}?/jobs/[^"]+".{0,1500}?</li>)', s, re.S)
print("listing item html:", re.sub(r"\s+", " ", m.group(1))[:2500] if m else None)
time.sleep(1)
j = c.get("https://ninjacart.freshteam.com" + links[0])
for blk in re.findall(r'<script[^>]*ld\+json[^>]*>(.*?)</script>', j.text, re.S):
    try:
        d = json.loads(blk)
        d["description"] = d.get("description", "")[:120]
        print("job json-ld:", json.dumps(d, ensure_ascii=False)[:2500])
    except Exception as e:
        print("bad json-ld", e, blk[:500])
time.sleep(1)
g = c.get("https://nosuchco-xyz123.freshteam.com/jobs"); print("unknown slug:", g.status_code, len(g.content), "couldn't find" in g.text)
