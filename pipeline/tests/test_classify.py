import pytest

from pipeline.classify import job_type, level, remote, remote_scope
from pipeline.text import html_to_text, norm_title, snippet


@pytest.mark.parametrize(
    ("title", "hint", "expected"),
    [
        ("Software Engineer Intern (Summer 2027)", None, "internship"),
        ("Risk Strategy Intern", "FullTime", "internship"),  # title beats wrong ATS field
        ("Engineer Co-op", None, "internship"),
        ("Software Engineer, New Grad", None, "new_grad"),
        ("Graduate Software Engineer", None, "new_grad"),
        ("Head of University Recruiting", None, "full_time"),  # senior words block new grad
        ("Organic Growth Lead, International", "FullTime", "full_time"),  # not "intern"
        ("Internal Communications Lead", None, "full_time"),
        ("Backend Engineer", "Intern", "internship"),
        ("Backend Engineer", "consultant", "contract"),
        ("Data Analyst (Contract)", None, "contract"),
        ("Backend Engineer", "Full Time Employee", "full_time"),
        ("Backend Engineer", None, "full_time"),
    ],
)
def test_job_type(title, hint, expected):
    assert job_type(title, hint) == expected


def test_job_type_reads_description_for_freshers():
    assert job_type("Software Engineer", None, "We hire freshers with 0-1 years") == "new_grad"
    assert job_type("Senior Engineer", None, "0-1 years") == "full_time"


def test_level():
    assert level("Senior Backend Engineer", "full_time") == "senior"
    assert level("Staff Engineer", "full_time") == "staff"
    assert level("Distinguished Technologist AI", "full_time") == "staff"
    assert level("DGM - Data Platform, AI & Analytics", "full_time") == "director"
    assert level("Software Engineer I", "full_time") == "entry"
    assert level("Software Engineer", "full_time") is None
    assert level("Data Engineer I, Translation Services", "full_time") == "entry"
    assert level("Java Developer - Assistant Vice President", "full_time") == "senior"
    assert level("Technology Developer - Vice President", "full_time") == "director"
    assert level("Anything", "internship") == "intern"


def test_remote():
    assert remote("OnSite") == "onsite"
    assert remote("Hybrid") == "hybrid"
    assert remote(None, "Remote - India") == "remote"
    assert remote(None, "Bengaluru") == "unknown"


@pytest.mark.parametrize(
    ("locations", "expected"),
    [
        (["Remote - Worldwide"], "global"),
        (["Remote, India"], "india"),
        (["Remote (US)"], "us_only"),
        (["San Francisco, CA"], "us_only"),
        (["Remote"], "unknown"),
        (["Indianapolis"], "unknown"),
        (["Utah", "Indiana"], "unknown"),
    ],
)
def test_remote_scope(locations, expected):
    assert remote_scope("remote", locations) == expected


def test_remote_scope_only_for_remote_jobs():
    assert remote_scope("onsite", ["India"]) == "unknown"


def test_html_to_text_handles_escaped_greenhouse_html():
    raw = (
        "&lt;div&gt;&lt;strong&gt;About&lt;/strong&gt;&lt;/div&gt;"
        "&lt;ul&gt;&lt;li&gt;Python&amp;amp;Go&lt;/li&gt;&lt;/ul&gt;"
    )
    assert html_to_text(raw, escaped=True) == "About\n\n- Python&Go"


def test_snippet_and_norm_title():
    assert snippet("one two three", 7) == "one ..."
    assert snippet("short", 100) == "short"
    assert norm_title("Sr. Engineer - Backend (Go/C++)") == "sr engineer backend go c++"


def test_bold_letters_are_read_as_plain_ones():
    assert html_to_text("<b>𝗧𝗵𝗶𝘀 𝗿𝗼𝗹𝗲</b> ½ ™") == "This role ½ ™"
