"""Throwaway: GoHire job dates and titles."""
import json, re, collections, pathlib
from concurrent.futures import ThreadPoolExecutor
from pipeline.http import PoliteClient, HOST_INTERVALS
HOST_INTERVALS.update({"jobs.gohire.io":0.3})
rows=[l.split(" ",2) for l in pathlib.Path("probe.txt").read_text().splitlines() if l.startswith("gohire")]
c=PoliteClient("JobScoop/0.1.0",timeout=25,retries=1)
def get(u):
    try: return c.get(u,cache=False).text
    except Exception as e: return ""
t=get("https://jobs.gohire.io/EpKznp73"); i=t.find("open jobs"); k=[m.start() for m in re.finditer("href|onclick",t) if m.start()>i]
print("SNIP",re.sub(r"\s+"," ",t[k[1]-600:k[1]+1500]))
def one(r):
    t=get(f"https://jobs.gohire.io/{r[1]}")
    return r,sorted({u for u in re.findall(r"""["']((?:https://jobs\.gohire\.io)?/[^"'\s]*-\d{3,}/?)["']""",t)})
with ThreadPoolExecutor(10) as p: got=list(p.map(one,rows))
urls=[(r,u if u.startswith("http") else "https://jobs.gohire.io"+u) for r,us in got for u in us]
print("LINKS",len(urls),urls[:2])
def job(x):
    t=get(x[1]); m=re.search(r'<script[^>]*ld\+json[^>]*>(.*?)</script>',t,re.S)
    try: return x,json.loads(m.group(1),strict=False)
    except Exception as e: return x,None
with ThreadPoolExecutor(10) as p: js=list(p.map(job,urls))
ok=[(x,j) for x,j in js if j]; print("PARSED",len(ok))
if ok: print("SAMPLE",json.dumps(ok[0][1])[:1500])
by=collections.Counter(str(j.get("datePosted"))[:7] for x,j in ok); print("MONTHS",sorted(by.items())[-14:], "older", sum(v for k,v in sorted(by.items())[:-14]))
for x,j in ok:
    if str(j.get("datePosted"))[:10]>="2026-11-20": print("NEW",x[0][2],"|",j.get("title"),"|",str(j.get("datePosted"))[:10],"|",json.dumps(j.get("jobLocation"))[:110])
