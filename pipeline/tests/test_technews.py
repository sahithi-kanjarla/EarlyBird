"""Tech news against feeds recorded live on 2026-12-22."""

from __future__ import annotations

import json
from datetime import UTC, datetime
from pathlib import Path

import httpx

from pipeline import technews as t
from pipeline.llm import LLM, Provider

FIX = Path(__file__).parent / "fixtures" / "news"
NOW = datetime(2026, 12, 22, 6, tzinfo=UTC)


def read(name: str) -> str:
    return (FIX / name).read_text(encoding="utf-8")


def all_items() -> list[t.NewsItem]:
    items = t.from_hn(read("hn_front_page.json"))
    for name, f in (
        ("TechCrunch", "techcrunch.xml"),
        ("Inc42", "inc42.xml"),
        ("YourStory", "yourstory.xml"),
    ):
        items += t.from_feed(read(f), name)
    return items


def test_hn_items_have_points_and_thread():
    items = t.from_hn(read("hn_front_page.json"))
    assert (
        len(items) == 8
        and items[0].points
        and items[0].discussion.startswith("https://news.ycombinator.com/item?id=")
    )


def test_feed_items_get_a_first_sentence_summary():
    items = t.from_feed(read("techcrunch.xml"), "TechCrunch")
    assert items and all(it.url.startswith("https://techcrunch.com/") for it in items)
    assert any(it.summary and it.summary_by == "feed" for it in items)


def test_rank_keeps_ten_fresh_capped_per_source():
    top = t.rank(all_items(), NOW)
    assert 1 <= len(top) <= t.KEEP
    assert max(sum(it.source == s for it in top) for s in {it.source for it in top}) <= t.PER_SOURCE
    assert [it.score for it in top] == sorted((it.score for it in top), reverse=True)
    assert t.rank(all_items(), datetime(2027, 2, 1, tzinfo=UTC)) == []


def test_same_story_from_two_sites_is_kept_once():
    a = t.title_words("Acko files draft papers for IPO with Rs 1,250 Cr fresh issue")
    b = t.title_words("Amazon-Backed Acko Files DRHP For ₹1,250 Cr Fresh Issue")
    assert t.same_story(a, b)
    assert not t.same_story(a, t.title_words("OpenAI loosens model limits for security pros"))


def test_first_sentence():
    assert t.first_sentence("One. Two.") == "One."
    assert t.first_sentence("x " * 200).endswith("…")


def _llm(answer: str) -> LLM:
    def handler(req):
        return httpx.Response(200, json={"choices": [{"message": {"content": answer}}]})

    return LLM([Provider("https://llm.test", "m")], transport=httpx.MockTransport(handler))


def test_llm_summary_without_new_numbers_is_used():
    items = [
        t.NewsItem(id="a", title="Acko files for IPO with ₹1,250 Cr issue", url="u", source="s")
    ]
    t.summarize(
        items,
        _llm(
            json.dumps([{"i": 0, "summary": "Acko filed IPO papers for a ₹1,250 Cr fresh issue."}])
        ),
    )
    assert items[0].summary_by == "llm"


def test_llm_summary_with_an_invented_number_is_dropped():
    items = [
        t.NewsItem(
            id="a", title="Acko files for IPO", url="u", source="s", summary="Draft papers filed."
        )
    ]
    t.summarize(items, _llm(json.dumps([{"i": 0, "summary": "Acko seeks a $2B valuation."}])))
    assert items[0].summary == "Draft papers filed." and items[0].summary_by == ""
    t.summarize(items, None)  # no LLM: nothing changes
    assert items[0].summary == "Draft papers filed."
