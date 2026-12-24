"""Throwaway: do the apply links of random live jobs still open?"""
import re, pathlib, collections
from concurrent.futures import ThreadPoolExecutor
from pipeline.http import PoliteClient
c=PoliteClient("JobScoop/0.1.0",timeout=25,retries=1)
GONE=re.compile(r"no longer (?:available|accepting|open)|has been (?:filled|closed)|job (?:is )?not found|page not found|position (?:is )?closed|couldn.t find|doesn.t exist|expired",re.I)
def one(l):
    s,t,u=l.split("\t")
    try:
        if not c.allowed(u): return s,"robots",t,u,""
        r=c._request(u,{}); m=GONE.search(re.sub(r"<script.*?</script>|<[^>]+>"," ",r.text,flags=re.S)); w=[x for x in re.findall(r"\w{4,}",t)][:1]
        return s,("dead" if r.status_code in(404,410) else f"HTTP {r.status_code}" if r.status_code>=400 else "says closed" if m else "open"),t,u,(m.group(0) if m else "")+f" title={bool(w and w[0].lower() in r.text.lower())} end={str(r.url)[:90]}"
    except Exception as e: return s,type(e).__name__,t,u,""
with ThreadPoolExecutor(16) as p: R=list(p.map(one,pathlib.Path("probe.txt").read_text().splitlines()))
t=collections.defaultdict(collections.Counter)
for r in R: t[r[0]][r[1]]+=1
for s,k in t.items(): print("LK",s,dict(k))
print("LKALL",collections.Counter(r[1] for r in R))
for r in R:
    if r[1] not in("open","robots"): print("LKBAD",*r)
