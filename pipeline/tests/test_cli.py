import json

from pipeline.__main__ import main
from pipeline.config import Settings


def test_info_runs(capsys):
    assert main(["info"]) == 0
    assert "User-Agent: JobScoop/" in capsys.readouterr().out


def test_schema_is_valid_json(capsys):
    assert main(["schema"]) == 0
    assert "Job" in json.loads(capsys.readouterr().out)


def test_planned_command_says_not_built(capsys):
    assert main(["news"]) == 0
    assert "Phase 6" in capsys.readouterr().out


def test_user_agent_without_and_with_contact():
    assert Settings().user_agent.startswith("JobScoop/")
    assert "(" not in Settings().user_agent
    assert Settings(contact="https://github.com/x/jobscoop").user_agent.endswith(
        "(+https://github.com/x/jobscoop)"
    )
