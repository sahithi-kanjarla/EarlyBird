"""Throwaway: look at candidate hiring systems with the project's own client."""
import re, sys, json, pathlib
from pipeline.http import PoliteClient, RobotsBlocked
out = pathlib.Path("probe-out"); out.mkdir(exist_ok=True)
URLS = [l.split(" ",1) for l in pathlib.Path("probe.txt").read_text().splitlines() if l.strip() and not l.startswith("#")]
with PoliteClient("JobScoop/0.1.0", timeout=25, retries=1) as c:
    for i,(kind,url) in enumerate(URLS):
        try:
            if kind == "ROBOTS":
                r = c._http.get(url.rstrip("/") + "/robots.txt")
                print(f"\n### ROBOTS {url} {r.status_code}\n" + r.text[:1500]); continue
            if kind == "GET": r = c.get(url, cache=False)
            else:
                u, body = url.split(" ",1); r = c.post_json(u, json.loads(body))
            name = f"{i:02d}-" + re.sub(r"\W+","_",url)[:70]
            (out/name).write_text(r.text)
            print(f"\n### {kind} {url}\n{r.status} {len(r.text)} {r.headers.get('content-type')} etag={r.headers.get('etag')}\n" + r.text[:700].replace("\n"," "))
        except RobotsBlocked: print(f"\n### {url}\nBLOCKED by robots.txt")
        except Exception as e: print(f"\n### {url}\n{type(e).__name__}: {e}")
        sys.stdout.flush()
