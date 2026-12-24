from pipeline.robots import Rules

UA = "JobScoop/0.1.0 (+https://example.org)"

# Zoho Recruit's real robots.txt (2026-12-22), shortened: the blank line before
# "Disallow: /" does not end the group.
ZOHO = """
# Zoho Corp. -- https://www.zoho.com/recruit
User-agent: *
Allow: /recruit/Portal.na
Allow: /jobs
Allow: /jobs/
Allow: /jobs/*
Allow: /forms/*

Disallow: /
"""


def test_blank_line_does_not_end_a_group():
    r = Rules.parse(ZOHO)
    assert r.can_fetch(UA, "https://acme.zohorecruit.in/jobs/Careers")
    assert r.can_fetch(UA, "https://acme.zohorecruit.in/jobs/Careers/123/x?source=CareerSite")
    assert not r.can_fetch(UA, "https://acme.zohorecruit.in/recruit/v2/public/Job_Openings?x=1")
    assert not r.can_fetch(UA, "https://acme.zohorecruit.in/")
    assert r.can_fetch(UA, "https://acme.zohorecruit.in/robots.txt")


def test_longest_rule_wins_and_allow_wins_ties():
    r = Rules.parse(
        "User-agent: *\nDisallow: /\nAllow: /jobs\nDisallow: /jobs/admin\nAllow: /a\nDisallow: /a\n"
    )
    assert r.can_fetch(UA, "https://x.test/jobs/1")
    assert not r.can_fetch(UA, "https://x.test/jobs/admin/1")
    assert r.can_fetch(UA, "https://x.test/a")  # same length: allow wins
    assert not r.can_fetch(UA, "https://x.test/other")


def test_wildcards_and_end_anchor():
    r = Rules.parse("User-agent: *\nDisallow: /*.pdf$\nDisallow: /search*q=\n")
    assert not r.can_fetch(UA, "https://x.test/files/a.pdf")
    assert r.can_fetch(UA, "https://x.test/files/a.pdf?download=1")
    assert not r.can_fetch(UA, "https://x.test/search?page=2&q=x")
    assert r.can_fetch(UA, "https://x.test/search?page=2")


def test_our_own_group_replaces_the_star_group():
    text = "User-agent: *\nDisallow: /\n\nUser-agent: LinkedInBot\nAllow: /\n"
    assert not Rules.parse(text).can_fetch(UA, "https://x.test/a")
    mine = "User-agent: *\nDisallow: /\n\nUser-agent: jobscoop\nDisallow: /private\n"
    assert Rules.parse(mine).can_fetch(UA, "https://x.test/a")
    assert not Rules.parse(mine).can_fetch(UA, "https://x.test/private/1")


def test_empty_or_missing_rules_allow_everything():
    assert Rules.parse("").can_fetch(UA, "https://x.test/a")
    assert Rules.parse("User-agent: *\nDisallow:\n").can_fetch(UA, "https://x.test/a")
    assert Rules.parse("Sitemap: https://x.test/s.xml\n").can_fetch(UA, "https://x.test/a")


def test_consecutive_agents_share_rules():
    text = "User-agent: a\nUser-agent: *\nDisallow: /x\n"
    assert not Rules.parse(text).can_fetch(UA, "https://x.test/x/1")


def test_an_empty_disallow_ends_the_list_of_agents():
    """Breezy's robots.txt (2026-12-24): everyone is welcome except AhrefsBot."""
    r = Rules.parse("User-Agent: *\nDisallow:\n\nUser-Agent: AhrefsBot\nDisallow: /\n")
    assert r.can_fetch(UA, "https://acme.breezy.hr/json")
    assert not r.can_fetch("AhrefsBot/7.0", "https://acme.breezy.hr/json")
    both = Rules.parse("User-agent: a\nUser-agent: *\nDisallow: /\n")
    assert not both.can_fetch(UA, "https://x.test/")
