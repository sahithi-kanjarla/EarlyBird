"""Throwaway: how many useful jobs do these systems' India boards hold?"""
import json, re, collections, pathlib, datetime as D
from concurrent.futures import ThreadPoolExecutor
from pipeline.http import PoliteClient, HOST_INTERVALS
from pipeline.region import INDIA
HOST_INTERVALS.update({"jsapi.recruiterbox.com":0.4,"jobs.gohire.io":0.4})
rows=[l.split(" ",2) for l in pathlib.Path("probe.txt").read_text().splitlines()]
c=PoliteClient("JobScoop/0.1.0",timeout=25,retries=1)
def one(r):
    a,t,n=r
    try:
        if a=="trakstar":
            x=c.get(f"https://jsapi.recruiterbox.com/v1/openings?client_name={t}&limit=100",cache=False); return r,x.status,(x.json() if x.status==200 else x.text[:80])
        if a=="breezy":
            x=c.get(f"https://{t}.breezy.hr/json",cache=False); return r,x.status,(x.json() if x.status==200 else x.text[:80])
        x=c.get(f"https://jobs.gohire.io/{t}",cache=False); return r,x.status,x.text
    except Exception as e: return r,0,f"{type(e).__name__}: {e}"[:120]
with ThreadPoolExecutor(12) as p: got=list(p.map(one,rows))
for a in ("trakstar","breezy"):
    g=[x for x in got if x[0][0]==a]; print("##",a,collections.Counter(x[1] for x in g))
    shown=False
    for r,s,b in g:
        js=b.get("objects",[]) if isinstance(b,dict) else b if isinstance(b,list) else []
        if js:
            if not shown: print(json.dumps({k:(v if len(str(v))<300 else str(v)[:300]) for k,v in js[0].items()},indent=1)); shown=True
            print(r[1],"|",r[2],"|",len(js),"|",[(j.get("title") or j.get("name"),str(j.get("location"))[:60],j.get("published_date")) for j in js[:4]])
g=[x for x in got if x[0][0]=="gohire"]; print("## gohire",collections.Counter(x[1] for x in g), [x[2] for x in g if x[1]!=200][:3])
g=[x for x in g if x[1]==200]
big=max(g,key=lambda x:len(x[2])); print(big[0],len(big[2])); print(big[2][:1500]); i=big[2].find("<body"); print(big[2][i:i+6000])
print([(x[0][1],x[0][2],len(x[2]),len(re.findall(r"/[a-z0-9-]+-\d+/?[\"']",x[2]))) for x in g])
