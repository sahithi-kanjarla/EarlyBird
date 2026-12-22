"""Company logos: finding the icon, making it small, and when a site is asked."""

from __future__ import annotations

import base64
import io
from datetime import UTC, datetime, timedelta
from types import SimpleNamespace

import httpx
from PIL import Image

from pipeline import logos
from pipeline.http import PoliteClient

NOW = datetime(2026, 12, 22, tzinfo=UTC)


def png(size=(180, 180), color=(200, 30, 30, 255), fmt="PNG", mark=None) -> bytes:
    img = Image.new("RGBA", size, color)
    if mark:
        img.paste(mark, (size[0] // 3, size[1] // 3, 2 * size[0] // 3, 2 * size[1] // 3))
    out = io.BytesIO()
    img.save(out, fmt)
    return out.getvalue()


def client(files: dict[str, httpx.Response]) -> PoliteClient:
    def handler(req: httpx.Request) -> httpx.Response:
        return files.get(f"{req.url.host}{req.url.path}", httpx.Response(404))

    return PoliteClient("t", transport=httpx.MockTransport(handler), sleep=lambda _: None)


def site(icon: bytes, page: str | None = None) -> dict[str, httpx.Response]:
    return {
        "acme.com/": httpx.Response(
            200, text=page or '<link rel="apple-touch-icon" href="/touch.png">'
        ),
        "acme.com/touch.png": httpx.Response(200, content=icon),
    }


ACME = logos.Target("acme.com", "Acme", "https://acme.com/")


def test_best_icon_first():
    page = """<link rel="icon" sizes="32x32" href="/32.png">
      <link rel='icon' type='image/svg+xml' href='logo.svg'>
      <link rel="apple-touch-icon" sizes="180x180" href="https://cdn.x/t.png?a=1&amp;b=2">
      <link rel="mask-icon" href="/mask.svg"><link rel="stylesheet" href="/icon.css">"""
    assert logos.icon_links(page, "https://acme.com/en/") == [
        "https://cdn.x/t.png?a=1&b=2",
        "https://acme.com/en/logo.svg",
        "https://acme.com/32.png",
    ]


def test_icons_become_small_squares():
    out = logos.shrink(png((300, 150)))
    img = Image.open(io.BytesIO(out))
    assert img.size == (96, 96) and img.format == "WEBP" and len(out) < 4000
    assert logos.shrink(png((16, 16))) is None  # too small
    assert logos.shrink(png((900, 100))) is None  # a wordmark, unreadable in a square
    assert logos.shrink(png(color=(0, 0, 0, 0))) is None  # empty
    assert logos.shrink(b"<html>not found</html>") is None
    assert logos.shrink(png((64, 64), fmt="ICO")) is not None


def test_a_white_mark_gets_a_dark_background():
    out = logos.shrink(png(color=(0, 0, 0, 0), mark=(255, 255, 255, 255)))
    corner = Image.open(io.BytesIO(out)).convert("RGBA").getpixel((2, 2))
    assert corner[3] == 255 and max(corner[:3]) < 40


def test_only_plain_small_svgs():
    ok = b'<svg viewBox="0 0 1 1"><path d="M0 0"/></svg>'
    assert logos.small_svg(ok) == ok
    assert logos.small_svg(b"<svg viewBox='0 0 1 1'><script>1</script></svg>") is None
    assert logos.small_svg(b"<svg viewBox='0 0 1 1'>" + b" " * 9000 + b"</svg>") is None


def test_run_saves_logos_and_remembers_misses(tmp_path):
    have = logos.LogoFile(generated_at=NOW)
    dead = logos.Target("dead.com", "Dead", "https://dead.com/")
    hosted = logos.Target("acme.freshteam.com", "Acme", "https://acme.freshteam.com")
    report = logos.run(client(site(png())), [ACME, dead, hosted], have, NOW)
    assert (report.asked, report.found) == (2, 1)
    assert list(have.logos) == ["acme.com"] and list(have.missing) == ["dead.com"]
    path = tmp_path / "logos.json"
    logos.save(path, have)
    again = logos.load(path, NOW)
    assert again.logos["acme.com"].name == "Acme"
    assert logos.due([ACME, dead], again, NOW + timedelta(days=1)) == []
    assert logos.due([ACME, dead], again, NOW + timedelta(days=15)) == [dead]
    assert logos.due([ACME, dead], again, NOW + timedelta(days=61)) == [dead, ACME]


def test_robots_txt_is_respected():
    files = site(png())
    files["acme.com/robots.txt"] = httpx.Response(200, text="User-agent: *\nDisallow: /")
    got, why = logos.fetch_logo(client(files), ACME)
    assert got is None and why == "RobotsBlocked"


def test_a_builders_default_icon_is_no_logo():
    data = base64.b64encode(b"same").decode()
    logo = lambda: logos.Logo(name="x", type="webp", data=data, at=NOW)  # noqa: E731
    have = logos.LogoFile(generated_at=NOW, logos={d: logo() for d in ("a.com", "b.io", "c.dev")})
    assert logos.drop_default_icons(have, NOW) == 3 and not have.logos
    group = logos.LogoFile(generated_at=NOW, logos={d: logo() for d in ("a.com", "a.in", "a.io")})
    assert logos.drop_default_icons(group, NOW) == 0


def test_targets():
    listed = [SimpleNamespace(id="kite.in", name="Kite Pay", website=None)]
    got = logos.targets_from(
        {"companies": {"acme.com": {"name": "Acme", "website": ""}}},
        [{"id": "s.ai", "name": "S", "website": "https://s.ai"}, {"id": "name:x", "name": "X"}],
        [{"company": "KitePay"}, {"company": "Unknown"}, {}],
        listed,
    )
    assert [(t.domain, t.website) for t in got] == [
        ("acme.com", "https://acme.com"),
        ("kite.in", "https://kite.in"),
        ("s.ai", "https://s.ai"),
    ]
