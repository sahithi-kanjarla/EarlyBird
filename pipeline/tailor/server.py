"""`python -m pipeline serve`: a small local API for the web app's Tailor button.

It listens on 127.0.0.1 only and answers only pages from localhost or the site named in
JOBSCOOP_SITE, so other websites can't read the profile through it. No new
dependencies: the standard library's HTTP server is enough for one user."""

from __future__ import annotations

import base64
import json
import os
import re
from dataclasses import asdict
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from typing import Any

from pipeline.config import DATA_DIR
from pipeline.http import PoliteClient
from pipeline.llm import LLM
from pipeline.tailor import run as trun
from pipeline.tailor.compile import find_engine

PORT = 8765
LOCAL = re.compile(r"^https?://(localhost|127\.0\.0\.1)(:\d+)?$")
MAX_BODY = 200_000


def allowed_origin(origin: str, site: str) -> bool:
    return bool(LOCAL.match(origin)) or (bool(site) and origin == site.rstrip("/"))


def result_json(r: trun.Result) -> dict[str, Any]:
    t = r.tailored
    return {
        "job": asdict(r.job) | {"text": ""},
        "tex": r.tex,
        "pdf_base64": base64.b64encode(r.pdf).decode() if r.pdf else None,
        "pages": r.pages,
        "engine": r.engine,
        "compile_error": r.compile_error,
        "notes": r.notes,
        "projects": [p.entry.title for p in t.projects],
        "gaps": t.gaps,
        "cut": t.cut,
        "full": r.full,
        "short": r.short,
        "refused": r.refused,
        "cover_letter": r.drafts.cover_letter,
        "email_subject": r.drafts.email_subject,
        "email": r.drafts.email,
        "linkedin": r.drafts.linkedin,
        "hook": asdict(r.drafts.hook),
    }


class App:
    """What the handler needs, kept outside it so tests can build one."""

    def __init__(self, profile_dir: Path, client: PoliteClient, llm: LLM | None, site: str = "",
                 data_dir: Path = DATA_DIR) -> None:  # fmt: skip
        self.profile_dir, self.client, self.llm = profile_dir, client, llm
        self.site, self.data_dir = site or os.getenv("JOBSCOOP_SITE", "").strip(), data_dir

    def health(self) -> dict[str, Any]:
        engine = find_engine()
        mine = (self.profile_dir / "projects.yaml").exists()
        return {
            "ok": True,
            "profile": "yours" if mine else "example",
            "engine": engine[0] if engine else None,
            "llm": bool(self.llm and self.llm.enabled),
        }

    def tailor(self, body: dict[str, Any]) -> dict[str, Any]:
        if body.get("job_id"):
            job = trun.job_from_feed(str(body["job_id"]), self.data_dir, self.client)
        elif str(body.get("text", "")).strip():
            job = trun.Job(
                str(body.get("title", "")), str(body.get("company", "")), str(body["text"])
            )
        else:
            raise ValueError("send job_id, or text with title and company")
        inputs = trun.load_inputs(self.profile_dir)
        return result_json(trun.tailor(job, inputs, self.llm, self.data_dir))


def make_handler(app: App) -> type[BaseHTTPRequestHandler]:
    class Handler(BaseHTTPRequestHandler):
        server_version = "JobScoopLocal"

        def _cors(self) -> bool:
            origin = self.headers.get("Origin", "")
            if not origin:
                return True  # curl and scripts on this machine
            if not allowed_origin(origin, app.site):
                return False
            self.send_header("Access-Control-Allow-Origin", origin)
            self.send_header("Vary", "Origin")
            return True

        def _send(self, status: int, data: dict[str, Any]) -> None:
            body = json.dumps(data).encode()
            self.send_response(status)
            if not self._cors():
                body = b'{"error": "origin not allowed"}'
            self.send_header("Content-Type", "application/json")
            self.send_header("Content-Length", str(len(body)))
            self.end_headers()
            self.wfile.write(body)

        def do_OPTIONS(self) -> None:  # noqa: N802 - http.server naming
            self.send_response(
                204 if allowed_origin(self.headers.get("Origin", ""), app.site) else 403
            )
            self._cors()
            self.send_header("Access-Control-Allow-Methods", "GET, POST, OPTIONS")
            self.send_header("Access-Control-Allow-Headers", "Content-Type")
            self.send_header("Access-Control-Allow-Private-Network", "true")
            self.end_headers()

        def do_GET(self) -> None:  # noqa: N802
            if self.path.rstrip("/") == "/api/health":
                self._guarded(app.health)
            else:
                self._send(404, {"error": "not found"})

        def do_POST(self) -> None:  # noqa: N802
            if self.path.rstrip("/") != "/api/tailor":
                return self._send(404, {"error": "not found"})
            size = int(self.headers.get("Content-Length") or 0)
            if size > MAX_BODY:
                return self._send(413, {"error": "too large"})
            try:
                body = json.loads(self.rfile.read(size) or b"{}")
            except json.JSONDecodeError:
                return self._send(400, {"error": "not JSON"})
            self._guarded(lambda: app.tailor(body))

        def _guarded(self, fn) -> None:
            origin = self.headers.get("Origin", "")
            if origin and not allowed_origin(origin, app.site):
                return self._send(403, {"error": "origin not allowed"})
            try:
                self._send(200, fn())
            except (LookupError, ValueError) as e:
                self._send(400, {"error": str(e)})
            except Exception as e:  # noqa: BLE001 - report, keep serving
                self._send(500, {"error": f"{type(e).__name__}: {e}"})

        def log_message(self, fmt: str, *args: Any) -> None:
            print(f"  {self.command} {self.path} -> {args[1] if len(args) > 1 else ''}")

    return Handler


def serve(app: App, port: int = PORT) -> None:
    httpd = ThreadingHTTPServer(("127.0.0.1", port), make_handler(app))
    print(f"JobScoop local API on http://127.0.0.1:{port} (profile: {app.health()['profile']})")
    print("Open the site and use Tailor on any job. Ctrl+C stops it.")
    try:
        httpd.serve_forever()
    except KeyboardInterrupt:
        pass
    finally:
        httpd.server_close()
