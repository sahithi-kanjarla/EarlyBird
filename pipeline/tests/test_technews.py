"""Tech news against feeds and the Anthropic news page recorded live on 2026-12-22."""

from __future__ import annotations

import json
from datetime import UTC, datetime, timedelta
from pathlib import Path

import httpx
import pytest

from pipeline import technews as t
from pipeline.http import PoliteClient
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


def item(title: str, source: str = "TechCrunch", hours: float = 3, **kw) -> t.NewsItem:
    url = kw.pop("url", f"https://{source.replace(' ', '')}.test/{abs(hash(title))}")
    when = NOW - timedelta(hours=hours)
    return t.NewsItem(
        id=t.item_id(url, title), title=title, url=url, source=source, published=when, **kw
    )


def test_anthropic_page_gives_dated_cards():
    items = t.from_anthropic(read("anthropic_news.html"))
    first = items[0]
    assert first.title == "Introducing Claude Opus 5.6 and Claude Sonnet 5.6"
    assert first.url == "https://www.anthropic.com/claude-opus-5-6-and-sonnet-5-6"
    assert first.published.date().isoformat() == "2026-12-21" and first.summary.endswith(".")
    assert len(items) >= 4


def test_days_are_newest_first_and_ranked_inside():
    top = t.rank(all_items() + t.from_anthropic(read("anthropic_news.html")), NOW)
    days = [t.day_of(i) for i in top]
    assert days == sorted(days, reverse=True) and len(top) > 10
    for day in set(days):
        scores = [i.score for i in top if t.day_of(i) == day]
        assert scores == sorted(scores, reverse=True) and len(scores) <= t.PER_DAY
        assert sum(t.GROUPS[i.source] == "india" for i in top if t.day_of(i) == day) <= t.INDIA_DAY
    assert next(i for i in top if t.day_of(i) == "2026-12-21").title.startswith(
        "Introducing Claude Opus 5.6"
    )
    assert t.rank(all_items(), datetime(2027, 2, 1, tzinfo=UTC)) == []


def test_a_model_release_beats_popular_talk_and_funding():
    top = t.rank(
        [
            item("Fintech startup raises $40M Series B", "Inc42"),
            item("How a tiffin brand found its market", "YourStory"),  # not about tech
            item("Some clever hack", "Hacker News", points=900),
            item("Introducing GPT-6", "OpenAI"),
        ],
        NOW,
    )
    assert [i.source for i in top] == ["OpenAI", "Hacker News", "Inc42"]
    assert [i.kind for i in top] == ["release", "tech", "india"]


@pytest.mark.parametrize(
    ("title", "source", "kind"),
    [
        ("Kimi K3.2 Flash", "Hacker News", "release"),
        ("OpenAI launches GPT-6 for everyone", "The Verge", "release"),
        ("Introducing Claude Conjectures", "Anthropic", "ai"),
        ("Copilot can now review pull requests", "GitHub", "ai"),
        ("SQLite gets a new query planner", "Hacker News", "dev"),
        ("Zepto cuts delivery time", "Inc42", "india"),
        ("Why Claude Opus 5.6 is good at tests", "Hacker News", "ai"),
    ],
)
def test_kinds(title, source, kind):
    assert t.kind_of(item(title, source)) == kind


def test_one_release_told_by_four_sources_is_one_story():
    url = "https://openai.com/index/gpt-6"
    got = t.rank(
        [
            item("GPT-6 is here", "TechCrunch", summary="OpenAI released GPT-6 today."),
            item("OpenAI launches GPT-6 with longer memory", "The Verge"),
            item("GPT-6", "Hacker News", url=url + "?utm=hn", points=1500, comments=700,
                 discussion="https://news.ycombinator.com/item?id=1"),
            item("Introducing GPT-6", "OpenAI", url=url),
            item("Introducing GPT-6 mini tools", "OpenAI", hours=100),
        ],
        NOW,
    )  # fmt: skip
    lead = got[0]
    assert lead.source == "OpenAI" and lead.points == 1500 and lead.discussion
    assert {a["source"] for a in lead.also} == {"TechCrunch", "The Verge"}
    assert lead.summary == "OpenAI released GPT-6 today."
    assert len(got) == 2  # a later, separate post stays


def test_a_story_about_the_launch_joins_the_official_post():
    official = item("Introducing Claude Opus 5.6 and Claude Sonnet 5.6", "Anthropic", hours=20)
    press = item("Anthropic releases new Sonnet and Opus models with 3D skills", "TechCrunch")
    other = item("Anthropic releases new Haiku tutorials", "TechCrunch")
    got = t.rank([official, press, other], NOW)
    assert {i.title: len(i.also) for i in got} == {official.title: 1, other.title: 0}


def test_shopping_and_reviews_are_left_out():
    assert t.rank([item("The best laptop deals: $200 off today", "The Verge")], NOW) == []
    assert t.rank([item("Pixel 12 review: fine", "The Verge")], NOW) == []


def test_earlier_runs_keep_stories_and_written_summaries():
    old = [
        item("Introducing GPT-6", "OpenAI", summary="Plain words.", summary_by="llm"),
        item("Gone from the feed", "GitHub", hours=60),
    ]
    now_read = [item("Introducing GPT-6", "OpenAI", summary="Feed words here now.")]
    got = t.refresh(now_read, old)
    assert [i.title for i in got] == ["Introducing GPT-6", "Gone from the feed"]
    assert got[0].summary == "Plain words."


def test_same_story_from_two_sites_is_kept_once():
    a = t.title_words("Acko files draft papers for IPO with Rs 1,250 Cr fresh issue")
    b = t.title_words("Amazon-Backed Acko Files DRHP For ₹1,250 Cr Fresh Issue")
    assert t.same_story(a, b)
    assert not t.same_story(a, t.title_words("OpenAI loosens model limits for security pros"))


def test_summaries_are_whole_sentences():
    c = t.clean_summary
    assert c("One thing happened today. It matters a lot here. X " + "x " * 200) == (
        "One thing happened today. It matters a lot here."
    )
    assert c("A story that is cut off in the mid…") == ""
    assert c("Dr. Rao of U.S. Labs built it. The post Foo appeared first on Bar.") == (
        "Dr. Rao of U.S. Labs built it."
    )
    assert c("A full sentence sits here. And a cut one [&hellip;]") == "A full sentence sits here."
    assert not any("…" in i.summary for i in all_items())


def test_customer_stories_go_and_the_short_description_is_used():
    def entry(title: str, category: str) -> str:
        return f"""<item><title>{title}</title><link>https://openai.com/{category}</link>
        <category><![CDATA[{category}]]></category><pubDate>Tue, 22 Dec 2026 00:00:00 GMT</pubDate>
        <description>The lab released a new small model that runs on a phone today.</description>
        <content:encoded>It was a cold morning in Paris when it began.</content:encoded></item>"""

    xml = f"""<rss xmlns:content="http://purl.org/rss/1.0/modules/content/"><channel>
    {entry("How Brex saves time", "Story")}{entry("A small model", "Product")}</channel></rss>"""
    (only,) = t.from_feed(xml, "OpenAI")
    assert only.title == "A small model" and only.summary.startswith("The lab released")


def test_page_description():
    page = """<meta name="description" content="Short words about the page here.">
    <meta property="og:description" content="It&#x27;s a new model. It runs on a phone.">"""
    assert t.page_description(page, "x") == "It's a new model. It runs on a phone."
    motto = '<meta name="description" content="Writing, software, photography, and resume.">'
    assert t.page_description(motto, "x") == ""


def _llm(answer: str) -> LLM:
    def handler(req):
        return httpx.Response(200, json={"choices": [{"message": {"content": answer}}]})

    return LLM([Provider("https://llm.test", "m")], transport=httpx.MockTransport(handler))


def test_llm_text_is_used_only_when_the_source_supports_it():
    def run(headline: str, summary: str) -> t.NewsItem:
        it = item("Acko files for IPO with ₹1,250 Cr issue", "Inc42", summary="Papers were filed.")
        t.summarize([it], _llm(json.dumps([{"i": 0, "headline": headline, "summary": summary}])))
        return it

    good = run("Acko files for a ₹1,250 Cr IPO", "The insurer Acko filed papers to go public.")
    assert good.summary_by == "llm" and good.headline == "Acko files for a ₹1,250 Cr IPO"
    for bad in ("Acko seeks a $2B valuation.", "It is backed by Amazon.", "Acko filed papers to"):
        it = run("Acko and Amazon file", bad)
        assert it.summary == "Papers were filed." and it.headline is None


def test_one_source_failing_does_not_stop_the_rest():
    def handler(req: httpx.Request) -> httpx.Response:
        if req.url.host == "inc42.com" and req.url.path == "/feed/":
            return httpx.Response(200, text=read("inc42.xml"))
        return httpx.Response(404 if req.url.path == "/robots.txt" else 500)

    client = PoliteClient(
        "x", transport=httpx.MockTransport(handler), sleep=lambda _: None, retries=0
    )
    items, report = t.collect(client)
    assert items and list(report.fetched) == ["Inc42"]
    assert "OpenAI: HTTP 500" in report.problems
