import json

import pytest

from datasteward.agent.llm import LLMError, LLMResponse
from datasteward.agent.loop import describe_incident, failed_checks
from datasteward.agent.scripted import ScriptedClient
from datasteward.dbt_runner import build
from datasteward.evaluation.baselines import diagnose_with_rules, diagnose_with_single_call
from datasteward.evaluation.report import list_results, list_runs, stability, totals_by
from datasteward.evaluation.runner import create_run, normalize_table, run_evaluation
from datasteward.faults.inject import prepare_scenario
from datasteward.faults.scenarios import SCENARIOS, get_scenario


@pytest.fixture(scope="module", autouse=True)
def staging_views(test_database):
    build()


@pytest.fixture(autouse=True)
def skip_dbt(monkeypatch):
    """Staging là view nên không cần build lại; bỏ qua để bộ test chạy nhanh."""
    monkeypatch.setattr("datasteward.faults.inject.build", lambda: None)


class OneAnswer:
    model = "fake"

    def __init__(self, *answers):
        self.answers = list(answers)

    def complete(self, system, messages, tools):
        assert tools == [] and len(messages) == 1
        answer = self.answers.pop(0)
        if isinstance(answer, Exception):
            raise answer
        return LLMResponse(answer, [], input_tokens=50, output_tokens=5)


@pytest.mark.parametrize("scenario", SCENARIOS, ids=lambda s: s.scenario_id)
def test_tools_can_solve_every_scenario(conn, tmp_path, scenario):
    """Với đúng thứ tự điều tra, công cụ cho đủ bằng chứng ở cả 30 kịch bản.

    Test này kiểm tra công cụ và dữ liệu, không nói gì về chất lượng của LLM.
    """
    run_id = create_run(conn, "agent", ScriptedClient())
    results = []
    run_evaluation(conn, run_id, [scenario], ScriptedClient(), results.append)
    assert results[0].type_correct and results[0].table_correct
    assert results[0].trace["steps"][-1]["tool_name"] == "submit_conclusion"


def test_rules_run_and_report(conn):
    scenarios = [get_scenario(s) for s in ("s01", "s09", "s15", "s19", "s25", "s29")]
    run_id = create_run(conn, "rules", None)
    run_evaluation(conn, run_id, scenarios, None)

    run = list_runs(conn)[0]
    assert (run["run_id"], run["method"], run["model"]) == (run_id, "rules", None)
    assert run["scenarios"] == 6 and run["avg_tokens"] == 0
    by_type = {row["fault_type"]: row["scenarios"] for row in totals_by(conn, run_id, "fault_type")}
    assert by_type["orphan_key"] == 2 and len(by_type) == 5


def test_rules_order_matters(conn, tmp_path):
    """Đổi tên total_amount cũng làm hỏng avg_amount_daily, nhưng gốc là schema."""
    incident_id = prepare_scenario(conn, get_scenario("s13"), tmp_path)
    checks = failed_checks(conn, incident_id)
    assert {"schema_match", "not_null_keys", "avg_amount_daily"} == {
        c["check_name"] for c in checks
    }
    assert diagnose_with_rules(checks).root_cause_type == "schema_change"
    assert diagnose_with_rules([]).root_cause_type == "inconclusive"


@pytest.mark.parametrize(
    ("text", "expected"),
    [
        (
            '```json\n{"root_cause_type": "unit_error", "root_cause_table": "raw.orders",'
            ' "summary": "x"}\n```',
            "unit_error",
        ),
        ('{"root_cause_type": "khác", "root_cause_table": null, "summary": "x"}', None),
        ("tôi không biết", None),
    ],
)
def test_single_call_parsing(text, expected):
    prediction = diagnose_with_single_call(OneAnswer(text), "sự cố")
    assert prediction.root_cause_type == expected
    assert prediction.tokens == 55


def test_llm_failure_stops_run_and_can_resume(conn):
    scenarios = [get_scenario(s) for s in ("s01", "s02", "s03")]
    good = '{"root_cause_type": "duplicate_load", "root_cause_table": "orders", "summary": "x"}'
    run_id = create_run(conn, "llm_single", OneAnswer())
    with pytest.raises(LLMError):
        run_evaluation(conn, run_id, scenarios, OneAnswer(good, LLMError("hết quota")))
    assert list_runs(conn)[0]["scenarios"] == 1  # lỗi API không bị chấm là đoán sai

    run_evaluation(conn, run_id, scenarios, OneAnswer(good, good))
    run = list_runs(conn)[0]
    assert (run["scenarios"], run["type_correct"], run["table_correct"]) == (3, 3, 1)


def test_repeat_runs_each_scenario_several_times_and_resumes(conn, monkeypatch):
    prepared = []

    def count_prepare(conn, scenario, *args):
        prepared.append(scenario.scenario_id)
        return prepare_scenario(conn, scenario, *args)

    monkeypatch.setattr("datasteward.evaluation.runner.prepare_scenario", count_prepare)
    scenarios = [get_scenario("s01"), get_scenario("s02")]
    good = '{"root_cause_type": "duplicate_load", "root_cause_table": "orders", "summary": "x"}'
    bad = good.replace("duplicate_load", "missing_data")
    run_id = create_run(conn, "llm_single", OneAnswer())
    with pytest.raises(LLMError):
        run_evaluation(conn, run_id, scenarios, OneAnswer(good, bad, LLMError("x")), repeat=3)
    run_evaluation(conn, run_id, scenarios, OneAnswer(good, bad, bad, bad), repeat=3)

    run = list_runs(conn)[0]
    assert (run["scenarios"], run["attempts"], run["type_correct"]) == (2, 6, 2)
    assert prepared == ["s01", "s01", "s02"]  # một lần mỗi kịch bản, thêm một lần khi chạy tiếp
    attempts = [(r["scenario_id"], r["attempt"]) for r in list_results(conn, run_id)]
    assert attempts == [(s, n) for s in ("s01", "s02") for n in (1, 2, 3)]
    # s02 sai bảng nên không tính là đúng; s01 đúng 2 trên 3 lần.
    assert stability(conn, run_id) == {"always_correct": 0, "sometimes_correct": 1}


def test_agent_can_repeat_on_the_same_incident(conn):
    run_id = create_run(conn, "agent", ScriptedClient())
    results = []
    run_evaluation(conn, run_id, [get_scenario("s01")], ScriptedClient(), results.append, repeat=2)
    assert [(r.attempt, r.type_correct and r.table_correct) for r in results] == [
        (1, True),
        (2, True),
    ]
    assert len(results[0].trace["steps"]) == len(results[1].trace["steps"])


def test_context_does_not_contain_answer(conn, tmp_path):
    for scenario_id in ("s01", "s07", "s13", "s19", "s25"):
        scenario = get_scenario(scenario_id)
        incident_id = prepare_scenario(conn, scenario, tmp_path / scenario_id)
        context = describe_incident(conn, incident_id)
        assert scenario.fault_type not in context
        assert scenario_id not in context and "eval." not in context
        incident = json.loads(context.split("<incident>")[1].split("</incident>")[0])
        failed = {f"{c['check_name']} {c['table_name']}" for c in incident["failed_checks"]}
        assert len(failed) + len(incident["passed_checks"]) == 22
        assert failed.isdisjoint(incident["passed_checks"])


@pytest.mark.parametrize(
    ("name", "expected"),
    [(None, None), ("orders", "raw.orders"), (" RAW.Orders ", "raw.orders"), ("x", "x")],
)
def test_normalize_table(name, expected):
    assert normalize_table(name) == expected
