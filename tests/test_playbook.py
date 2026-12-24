"""Đối chứng SQL viết sẵn. Chỉ dùng phần dev, để holdout còn giá trị khi chạy đánh giá."""

import pytest
from typer.testing import CliRunner

from datasteward.agent.loop import failed_checks
from datasteward.cli import app
from datasteward.dbt_runner import build
from datasteward.evaluation import playbook
from datasteward.evaluation.playbook import diagnose_with_playbook
from datasteward.evaluation.report import list_runs
from datasteward.evaluation.runner import create_run, run_evaluation, score
from datasteward.faults.hard import HARD_SCENARIOS
from datasteward.faults.inject import prepare_scenario
from datasteward.faults.scenarios import SCENARIOS, get_scenario

DEV = [s for s in [*SCENARIOS, *HARD_SCENARIOS] if not s.is_holdout]


@pytest.fixture(scope="module", autouse=True)
def staging_views(test_database):
    build()


@pytest.mark.parametrize("scenario", DEV, ids=lambda s: s.scenario_id)
def test_playbook_on_dev_scenarios(conn, tmp_path, scenario):
    incident_id = prepare_scenario(conn, scenario, tmp_path, build_models=False)
    checks = failed_checks(conn, incident_id)
    prediction = diagnose_with_playbook(checks, scenario.business_date)
    assert score(prediction, scenario.answers) == (True, True), prediction


def test_playbook_only_uses_the_read_only_user(conn, tmp_path, monkeypatch):
    """So sánh chỉ công bằng khi playbook không đọc được gì nhiều hơn agent."""
    scenario = get_scenario("s01")
    incident_id = prepare_scenario(conn, scenario, tmp_path, build_models=False)
    checks = failed_checks(conn, incident_id)
    users = []

    def spy():
        connection = connect_agent()
        users.append(connection.info.user)
        return connection

    connect_agent = playbook.connect_agent
    monkeypatch.setattr(playbook, "connect_agent", spy)
    assert not hasattr(playbook, "connect")
    diagnose_with_playbook(checks, scenario.business_date)
    assert users == ["datasteward_agent"]


def test_playbook_run_is_saved_without_model_or_tokens(conn, monkeypatch):
    monkeypatch.setattr("datasteward.faults.inject.build", lambda: None)
    run_evaluation(conn, create_run(conn, "playbook", None), [get_scenario("s01")], None)
    run = list_runs(conn)[0]
    assert (run["method"], run["model"], run["prompt_version"]) == ("playbook", None, None)
    assert (run["both_correct"], run["avg_steps"], run["avg_tokens"]) == (1, 0, 0)


@pytest.mark.parametrize("method", ["rules", "playbook"])
def test_repeating_a_fixed_method_is_refused(method):
    result = CliRunner().invoke(app, ["eval", "run", "--method", method, "--repeat", "2"])
    assert result.exit_code == 1 and "chạy lặp không có ích" in result.output
