"""Throwaway: GoHire in detail."""
import json, re, collections, pathlib, html
from concurrent.futures import ThreadPoolExecutor
from pipeline.http import PoliteClient, HOST_INTERVALS
HOST_INTERVALS.update({"jobs.gohire.io":0.4})
rows=[l.split(" ",2) for l in pathlib.Path("probe.txt").read_text().splitlines() if l.startswith("gohire")]
c=PoliteClient("JobScoop/0.1.0",timeout=25,retries=1)
x=c.get("https://jobs.gohire.io/QElpXDaE",cache=False).text
i=x.find('id="jobs"'); print("LIST", x[i-200:i+3500])
def one(r):
    try: return r,c.get(f"https://jobs.gohire.io/{r[1]}",cache=False).text
    except Exception as e: return r,""
with ThreadPoolExecutor(12) as p: got=list(p.map(one,rows))
n=0
pick=[]
for r,t in got:
    m=re.search(r">(\d+) open job",t); k=int(m.group(1)) if m else 0; n+=k
    if k: pick.append((r,k,sorted(set(re.findall(r'href="([^"]*)"',t[t.find('id="jobs"'):])))[:4]))
print("OPEN",n,"boards",len(pick))
for p in pick[:60]: print(p[0][1],p[0][2],p[1],p[2][:2])
