"""Throwaway: recent India or worldwide-remote jobs on Breezy; hiring posts on open social APIs."""
import json, re, pathlib, datetime as D
from concurrent.futures import ThreadPoolExecutor
from pipeline.http import PoliteClient, HOST_INTERVALS
from pipeline.region import INDIA
c=PoliteClient("JobScoop/0.1.0",timeout=20,retries=1)
for u in ["https://public.api.bsky.app/xrpc/app.bsky.feed.searchPosts?q=%22we're+hiring%22+india&sort=latest&limit=40","https://api.bsky.app/xrpc/app.bsky.feed.searchPosts?q=hiring+india&sort=latest&limit=40","https://mastodon.social/api/v1/timelines/tag/hiring?limit=40","https://mastodon.social/api/v1/timelines/tag/fedihire?limit=40"]:
    try:
        r=c.get(u,cache=False); j=r.json() if r.status==200 else r.text[:200]
        print("SOC",u[:90],r.status)
        for p in (j.get("posts",[]) if isinstance(j,dict) else j if isinstance(j,list) else [])[:40]:
            t=p.get("record",{}).get("text") if "record" in p else re.sub("<[^>]+>"," ",p.get("content","")); w=p.get("indexedAt") or p.get("created_at")
            print("  POST",w[:16],"|",re.sub(r"\s+"," ",t)[:170])
        if isinstance(j,str): print(j)
    except Exception as e: print("SOC",u[:60],type(e).__name__,e)
since=(D.datetime.now(D.UTC)-D.timedelta(days=30)).isoformat()
rows=[l.split("\t") for l in pathlib.Path("probe.txt").read_text().splitlines()]
class Pace:  # every company is one subdomain of one service: 5 requests a second for all
    import threading,time; lock=threading.Lock(); last=0.0
    @classmethod
    def wait(k):
        with k.lock:
            d=k.last+0.2-k.time.monotonic(); 
            if d>0: k.time.sleep(d)
            k.last=k.time.monotonic()
def one(r):
    Pace.wait()
    try:
        x=c.get(f"https://{r[0]}.breezy.hr/json",cache=False,quick=True); return r,(x.json() if x.status==200 else [])
    except Exception: return r,None
tot=bad=0
with ThreadPoolExecutor(8) as p:
    for r,js in p.map(one,rows):
        if js is None: bad+=1; continue
        for j in js:
            tot+=1
            l=json.dumps(j.get("locations") or j.get("location"))
            if (j.get("published_date") or "")>=since and ('"IN"' in l or re.search(r"worldwide|anywhere|asia|apac",l,re.I)): print("BZ",r[0],"|",r[1],"|",j["name"],"|",j["published_date"][:10],"|",(j.get("location") or {}).get("name"))
print("BZTOTAL",tot,"bad",bad)
