"""Throwaway, round 3: do Zoho Recruit's allowed /jobs pages carry the job data?"""
import html, json, re, time
import httpx

c = httpx.Client(headers={"User-Agent": "JobScoop/0.1.0"}, follow_redirects=True, timeout=30)
for base in ("https://cheq.zohorecruit.in", "https://drinkprime.zohorecruit.in"):
    r = c.get(base + "/jobs/Careers"); s = r.text
    print("=====", base, r.status_code, len(s))
    for pat in ("Posting_Title", "Job_Opening_Name", "Date_Opened", "ld+json", "JobPosting", "jobs/Careers/"):
        print(f"  {pat}: {s.count(pat)}")
    for m in re.finditer(r'<input[^>]*id="(\w+)"[^>]*value="([^"]{0,200})', s):
        print("  input", m.group(1), html.unescape(m.group(2))[:200])
    ids = sorted(set(re.findall(r"jobs/Careers/(\d{10,})", s)))
    print("  job ids in page:", len(ids), ids[:5])
    m = re.search(r"Posting_Title.{0,600}", html.unescape(s))
    print("  around Posting_Title:", m.group(0)[:600] if m else None)
    time.sleep(1)
    jid = "83182000010167001" if "cheq" in base else "219535000000568081"
    j = c.get(f"{base}/jobs/Careers/{jid}/x?source=CareerSite"); t = j.text
    print("  job page:", j.status_code, len(t), "final", j.url)
    for blk in re.findall(r'<script[^>]*ld\+json[^>]*>(.*?)</script>', t, re.S):
        print("  job json-ld:", re.sub(r"\s+", " ", blk)[:1500])
    for pat in ("Posting_Title", "Date_Opened", "datePosted"):
        print(f"  job {pat}: {t.count(pat)}")
    m = re.search(r'<meta[^>]*(og:title|og:description)[^>]*>', t); print("  og:", m.group(0)[:300] if m else None)
    time.sleep(1)
