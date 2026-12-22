"""Throwaway, round 4: dump real pages (gzip+base64) so fixtures can be recorded."""
import base64, gzip, re, time
import httpx

c = httpx.Client(headers={"User-Agent": "JobScoop/0.1.0"}, follow_redirects=True, timeout=30)

def dump(name, url):
    time.sleep(1)
    r = c.get(url)
    blob = base64.b64encode(gzip.compress(r.content)).decode()
    print(f"@@FILE {name} {r.status_code} {r.headers.get('etag')} {len(r.content)}")
    for i in range(0, len(blob), 4000):
        print("@@" + blob[i:i + 4000])
    print("@@END")
    return r

for slug in ("cheq", "drinkprime", "nosuchco-xyz123"):
    dump(f"zoho_{slug}.html", f"https://{slug}.zohorecruit.in/jobs/Careers")
for slug in ("ninjacart", "amberstudent", "tazapay", "sunculture", "greencodesoftware", "kwtsteel"):
    r = dump(f"freshteam_{slug}.html", f"https://{slug}.freshteam.com/jobs")
    links = sorted(set(re.findall(r'href="(/jobs/[^"/]+/[^"]+)"', r.text)))
    print(f"@@INFO {slug} {len(links)} links")
    if slug == "ninjacart":
        for i, l in enumerate(links[:3]):
            dump(f"freshteam_ninjacart_job{i}.html", f"https://ninjacart.freshteam.com{l}")
