import httpx

from pipeline import seed
from pipeline.companies import load_companies
from pipeline.http import PoliteClient

SITES = {
    "linked.test": '<a href="https://jobs.lever.co/linkedco">Careers</a>',
    "guessme.test": "<p>no careers link</p>",
    "wrongco.test": "<p>nothing</p>",
    "none.test": "<p>nothing</p>",
}


def handler(req: httpx.Request) -> httpx.Response:
    host, path = req.url.host, req.url.path
    if path == "/robots.txt":
        return httpx.Response(404)
    if host in SITES:
        return httpx.Response(200, text=SITES[host]) if path == "/" else httpx.Response(404)
    if host == "api.ashbyhq.com" and path.endswith("/guessme"):
        return httpx.Response(200, json={"jobs": [{"descriptionPlain": "Apply at guessme.test"}]})
    if host == "api.ashbyhq.com" and path.endswith("/wrongco"):
        return httpx.Response(200, json={"jobs": [{"descriptionPlain": "Some other company"}]})
    return httpx.Response(404, text="Not Found")


def test_seed_links_guesses_and_reviews(tmp_path):
    cands = [
        seed.Candidate("Linked Co", "https://linked.test/", ["curated"]),
        seed.Candidate("GuessMe", "https://guessme.test/", ["curated"]),
        seed.Candidate("WrongCo", "https://wrongco.test/", ["curated"]),
        seed.Candidate("None", "https://none.test/", ["curated"]),
    ]
    companies_path, review_path = tmp_path / "companies.yaml", tmp_path / "review.yaml"
    with PoliteClient("t", transport=httpx.MockTransport(handler), sleep=lambda s: None) as c:
        report = seed.run(c, cands, companies_path, review_path, use_guess=True, workers=2)
    saved = {c.id: c for c in load_companies(companies_path)}
    assert saved["linked.test"].ats_slug == "linkedco" and saved["linked.test"].ats_linked
    assert saved["guessme.test"].ats == "ashby" and not saved["guessme.test"].ats_linked
    assert "wrongco.test" not in saved and "wrongco" in review_path.read_text(encoding="utf-8")
    assert report.missing == ["None (https://none.test/)"]


def test_unrelated_linked_board_goes_to_review():
    c = seed.Candidate("Cargo", "https://getcargo.io", ["yc"])
    assert not seed.slug_looks_related(c, "clera")
    assert seed.slug_looks_related(c, "cargo")
    assert seed.slug_looks_related(
        seed.Candidate("Razorpay", "https://razorpay.com", []), "razorpaysoftwareprivatelimited"
    )


def test_seed_keeps_existing_entries(tmp_path):
    path = tmp_path / "companies.yaml"
    path.write_text(
        "- {id: linked.test, name: Mine, ats: lever, ats_slug: linkedco, ats_linked: true}\n",
        encoding="utf-8",
    )
    cands = [seed.Candidate("Linked Co", "https://linked.test/", ["curated"])]
    with PoliteClient("t", transport=httpx.MockTransport(handler), sleep=lambda s: None) as c:
        seed.run(c, cands, path, tmp_path / "r.yaml", use_guess=False, workers=1)
    saved = load_companies(path)
    assert len(saved) == 1 and saved[0].name == "Mine"
