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
from pipeline.plainwords import plain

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


def rank(items: list[t.NewsItem], now: datetime = NOW) -> list[t.NewsItem]:
    """Stories without a description are left out, so the short test items get one."""
    for i in items:
        i.summary = i.summary or "The story in one plain sentence."
    return t.rank(t.stories(items, now))


def test_days_are_newest_first_and_ranked_inside():
    top = rank(all_items() + t.from_anthropic(read("anthropic_news.html")))
    days = [t.day_of(i) for i in top]
    assert days == sorted(days, reverse=True) and top
    for day in set(days):
        scores = [i.score for i in top if t.day_of(i) == day]
        assert scores == sorted(scores, reverse=True) and len(scores) <= t.PER_DAY
    assert any(
        (i.headline or "").startswith("Anthropic launches Claude Opus 5.6 and Claude Sonnet 5.6, ")
        for i in top
    )
    assert rank(all_items(), datetime(2027, 2, 1, tzinfo=UTC)) == []


def test_jobs_news_comes_first_and_talk_is_left_out():
    top = rank(
        [
            item("Some clever hack", "Hacker News", points=900),
            item("How a tiffin brand found its market", "YourStory"),
            item("Fintech startup Fooly raises $40M Series B", "Inc42"),
            item("Introducing GPT-6", "OpenAI"),
            item("Zoho to hire 500 freshers in Chennai", "YourStory"),
        ]
    )
    assert [i.kind for i in top] == ["hiring", "launch", "funding"]


@pytest.mark.parametrize(
    ("title", "source", "kind"),
    [
        ("Zoho to hire 500 freshers in Chennai", "YourStory", "hiring"),
        ("Why entry-level tech jobs are changing", "TechCrunch", "hiring"),
        ("Acme hires former Google executive as CFO", "Inc42", None),
        ("Ola lays off 200 employees", "Inc42", "layoffs"),
        ("Acme cuts 10% of its workforce", "TechCrunch", "layoffs"),
        ("Ride Hailing Startup Shoffr Halts Services", "Inc42", "layoffs"),
        ("Stripe opens engineering centre in Bengaluru", "Inc42", "office"),
        ("Fooly raises $4M seed round", "Entrackr", "funding"),
        ("Ice cream maker Hocco raises Rs 460 crore from Sofina", "Entrackr", None),
        ("Palo Alto Networks to acquire Terra Security", "TechCrunch", "funding"),
        ("Acko files DRHP for Rs 1,250 Cr fresh issue", "Entrackr", None),
        ("INDmoney revenue grows 63% to Rs 269 Cr in FY26", "Entrackr", None),
        ("Two graduates take their company public after IPO", "Entrackr", None),
        ("Kimi K3.2 Flash", "Hacker News", "launch"),
        ("OpenAI launches GPT-6 for everyone", "The Verge", "launch"),
        ("Introducing Claude Conjectures", "Anthropic", "launch"),
        ("Highlights from Git 2.98", "GitHub", "skills"),
        ("OneText (YC W23) Is Hiring an Engineering Leader", "Hacker News", None),
        ("SpaceX details its restrictions on Starlink", "Ars Technica", None),
        ("Startup news and updates: daily roundup", "YourStory", None),
        ("Why Claude Opus 5.6 is good at tests", "Hacker News", None),
    ],
)
def test_kinds(title, source, kind):
    assert t.kind_of(item(title, source)) == kind


def test_headlines_are_plain_and_why_is_only_given_when_supported():
    def one(title: str, source: str = "Entrackr") -> tuple[str, str]:
        (i,) = rank([item(title, source)])
        return i.headline or i.title, i.why

    assert one("[Update] AI startup Fooly bags INR 25 Cr in Series A led by Peak XV")[0] == (
        "AI startup Fooly raises ₹25 crore"
    )
    head, why = one("Zoho to hire 500 freshers in Chennai")
    assert head == "Zoho will hire 500 freshers in Chennai" and why.startswith("They say they are")
    assert one("Why entry-level tech jobs are changing")[1].startswith(
        "It is about how companies hire"
    )
    assert one("Acme unveils AI coding tool amid rivalry", "TechCrunch")[0] == (
        "Acme launches AI coding tool"
    )
    # A purchase says nothing about jobs, so nothing is claimed.
    assert one("Palo Alto Networks to acquire Terra Security to fight attacks", "TechCrunch") == (
        "Palo Alto Networks will buy Terra Security to fight attacks",
        "",
    )


def test_simpler_words_stay_the_same_when_run_again():
    text = "GCCs in India hire more; one GCC acquires a startup for Rs 25 Cr amid 20% YoY growth."
    once = plain(text)
    assert once.startswith("Global company offices (GCCs) in India") and "₹25 crore" in once
    assert plain(once) == once  # stories stay a week and are read back on every run
    assert plain('He said "we leverage AI".') == 'He said "we leverage AI".'  # quotes are kept


def test_two_reports_of_one_raise_are_one_story():
    got = rank(
        [
            item(
                "EV maker Bounce raises $27 Mn led by Sofina, Eicher Motors joins the round",
                "Entrackr",
            ),
            item("Bounce bags $27M from Sofina, Eicher Motors and others", "YourStory"),
            item("Fintech startup Fooly raises $27 Mn led by Sofina", "Entrackr"),
        ]
    )
    assert sorted(len(i.also) for i in got) == [0, 1]


def test_a_story_without_a_description_is_left_out():
    assert t.rank(t.stories([item("Zoho to hire 500 freshers in Chennai")], NOW)) == []


def test_older_files_with_other_kinds_still_load(tmp_path):
    row = item("Introducing GPT-6", "OpenAI", summary="A new model.").model_dump(mode="json")
    (tmp_path / "news.json").write_text(json.dumps({"items": [row | {"kind": "release"}]}))
    (got,) = t.load(tmp_path / "news.json")
    assert got.title == "Introducing GPT-6" and got.kind is None


def test_one_release_told_by_four_sources_is_one_story():
    url = "https://openai.com/index/gpt-6"
    got = t.stories(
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
    got = rank([official, press, other])
    assert {i.title: len(i.also) for i in got} == {official.title: 1, other.title: 0}


def test_shopping_and_reviews_are_left_out():
    assert rank([item("The best laptop deals: $200 off today", "The Verge")]) == []
    assert rank([item("Pixel 12 review: fine", "The Verge")]) == []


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


@pytest.mark.parametrize(
    ("title", "source", "summary", "want"),
    [
        # What the company is comes from the story's own words, wherever they stand.
        (
            "Bounce raises $27 Mn led by Sofina",
            "Entrackr",
            "The electric two-wheeler maker, which serves delivery workers, plans a bigger fleet.",
            "Electric two-wheeler maker Bounce raises $27 million",
        ),
        (
            "Five Lasercut raises Rs 20 Cr led by Negen Capital",
            "Entrackr",
            "Five Lasercut Metal Technology, a precision engineering company, has raised money.",
            "Precision engineering company Five Lasercut raises ₹20 crore",
        ),
        (
            "Savitar raises $45 million, plans to grow India team to 1,000",
            "Indian Startup News",
            "Savitar Enterprises, a startup that builds AI software and runs services for "
            "utilities, has raised $45 million from RMB.",
            "Savitar, a startup that builds AI software, raises $45 million",
        ),
        (
            "Healthcare startup Zoomedo raises pre-seed round led by founders",
            "Entrackr",
            "Jaipur-based healthcare startup Zoomedo has raised $350,000in a pre-seed round.",
            "Healthcare startup Zoomedo raises $350,000",
        ),
        (
            "Moonshot Kimi 3.2 Flash",
            "Hacker News",
            "Get started with the Kimi K3.2 Flash API: a fast, cheap model for everyday work.",
            "Moonshot Kimi 3.2 Flash is out: a fast, cheap model for everyday work",
        ),
        (
            "Introducing GPT-6.2 Cyber and cyber-critical models in Daybreak",
            "OpenAI",
            "Meet GPT-6.2 Cyber, OpenAI’s newest security model, with early access.",
            "OpenAI launches GPT-6.2 Cyber, its newest security model",
        ),
        (
            "Opening an OpenAI Office in Canada",
            "OpenAI",
            "OpenAI is opening an office in Toronto and hiring locally. See how it works.",
            "OpenAI is opening an office in Toronto and hiring locally",
        ),
        (
            "Highlights from Git 2.98",
            "GitHub",
            "Git 2.98 speeds up pushes into large repositories.",
            "Git 2.98 is out: what is new in the tool developers use to track code changes",
        ),
    ],
)
def test_headlines_say_who_did_what(title, source, summary, want):
    summary = t.clean_summary(summary, title)
    (got,) = t.rank(t.stories([item(title, source, summary=summary)], NOW))
    assert got.headline == want


def test_a_headline_that_stays_unclear_is_left_out():
    def shown(title: str, source: str, summary: str) -> list[t.NewsItem]:
        return t.rank(t.stories([item(title, source, summary=summary)], NOW))

    text = "Our scientists have been searching public data for patterns."
    assert shown("Introducing Claude Conjectures", "Anthropic", text) == []
    assert shown("IIT Delhi-incubated Fooly raises $4M", "Entrackr", "It did so today again.") == []
    assert shown("Fooly raises $4M", "Entrackr", "The round was led by Bar Capital.") == []


def test_why_uses_only_what_the_source_says_of_this_company():
    def why(title: str, summary: str) -> str:
        (got,) = t.rank(t.stories([item(title, "Entrackr", summary=summary)], NOW))
        return got.why

    plan = why("AI startup Savitar raises $45M, plans to grow India team to 1,000", "It did so.")
    assert plan == "It plans to grow its India team to 1,000. Look for open jobs there."
    assert why(
        "Fintech startup Kello raises $3M", "Pune-based fintech startup Kello did."
    ).startswith("Based in Pune.")
    # The city is the investor's, so it is not claimed for the company.
    other = "Solar startup Metafin has raised $9M led by London-based investment firm Lightrock."
    assert "London" not in why("Solar startup Metafin raises $9M", other)


def test_title_case_becomes_a_sentence_and_names_stay():
    title = "Ride Hailing Startup Shoffr Halts Services Amid “Precarious Financial Condition”"
    said = "Shoffr's cofounder told staff that the ride hailing startup halts all services today."
    (got,) = t.rank(t.stories([item(title, "Inc42", summary=said)], NOW))
    assert got.headline == "Ride hailing startup Shoffr stops its services"
