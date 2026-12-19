"""Kiểm tra bộ khó có công bằng không: cảnh báo không để lộ đáp án, nhưng dữ liệu thì có."""

from collections import Counter

import pytest

from datasteward.agent.loop import failed_checks
from datasteward.agent.scripted import ScriptedClient
from datasteward.db import connect_agent
from datasteward.dbt_runner import build
from datasteward.evaluation.baselines import Prediction, diagnose_with_rules
from datasteward.evaluation.report import list_runs, pair_totals, stability, totals_by
from datasteward.evaluation.runner import create_run, run_evaluation, score
from datasteward.faults.hard import HARD_SCENARIOS
from datasteward.faults.inject import prepare_scenario
from datasteward.faults.scenarios import get_scenario, save_scenario

UNPAIRED = ("volume_high", "compound")
PAIRED_FAMILIES = sorted({s.family for s in HARD_SCENARIOS} - set(UNPAIRED))


@pytest.fixture(scope="module", autouse=True)
def staging_views(test_database):
    build()


@pytest.fixture
def prepare(conn, tmp_path):
    def run(scenario):
        folder = tmp_path / scenario.scenario_id
        incident_id = prepare_scenario(conn, scenario, folder, build_models=False)
        assert incident_id is not None, f"{scenario.scenario_id} không gây cảnh báo"
        return failed_checks(conn, incident_id)

    return run


def find_inconsistencies(day):
    """Những gì một người điều tra kỹ sẽ thấy, hỏi bằng đúng quyền chỉ đọc của agent."""
    with connect_agent() as conn:
        row = conn.execute(
            """WITH orders AS (
                   SELECT o.* FROM staging.stg_orders o JOIN ops.load_history USING (load_id)
                   WHERE business_date = %(day)s
               ), items AS (
                   SELECT order_id, sum(quantity * unit_price) AS total
                   FROM staging.stg_order_items GROUP BY 1
               ), paid AS (
                   SELECT order_id, sum(amount) AS total FROM staging.stg_payments GROUP BY 1
               )
               SELECT count(*) FILTER (WHERE i.total IS DISTINCT FROM o.total_amount) AS items,
                      count(*) FILTER (WHERE (o.status = 'completed'
                                              AND p.total IS DISTINCT FROM o.total_amount)
                                          OR (o.status = 'cancelled' AND p.total IS NOT NULL))
                          AS payments,
                      max(o.order_id) %% 10000 - count(*) AS id_gaps,
                      (SELECT count(*) FROM (
                           SELECT source_table FROM ops.load_history
                           WHERE business_date = %(day)s AND status = 'success'
                           GROUP BY source_table, checksum HAVING count(*) > 1) d) AS repeated_files
               FROM orders o LEFT JOIN items i USING (order_id)
               LEFT JOIN paid p USING (order_id)""",
            {"day": day},
        ).fetchone()
        payment_gaps = conn.execute(
            """SELECT max(payment_id) %% 10000 - count(*) AS n FROM staging.stg_payments
               JOIN ops.load_history USING (load_id) WHERE business_date = %s""",
            (day,),
        ).fetchone()["n"]
    return {name for name, count in (row | {"payment_gaps": payment_gaps}).items() if count}


def test_suite_shape():
    assert len(HARD_SCENARIOS) == 38
    assert sum(s.is_holdout for s in HARD_SCENARIOS) == 19
    assert len({s.scenario_id for s in HARD_SCENARIOS}) == 38
    assert len(PAIRED_FAMILIES) == 8
    # Mỗi nhóm: một ca lỗi thật và một ca không phải lỗi, ở cả dev lẫn holdout.
    for family in PAIRED_FAMILIES:
        for is_holdout in (False, True):
            types = [
                s.fault_type
                for s in HARD_SCENARIOS
                if s.family == family and s.is_holdout == is_holdout
            ]
            assert len(types) == 2 and types.count("not_an_error") == 1
    for scenario in HARD_SCENARIOS:
        tables = [fault.table for fault in scenario.faults]
        assert len(tables) == len(set(tables))  # ghi đè cùng một file sẽ làm mất lỗi đầu


@pytest.mark.parametrize("family", PAIRED_FAMILIES)
def test_alerts_do_not_reveal_the_cause(prepare, family):
    """Cùng tập cảnh báo và số đo chồng nhau, nên không có ngưỡng nào tách được hai nguyên nhân."""
    signatures = set()
    ratios = {}  # (luật, bảng) -> {có phải cảnh báo giả: [số đo so với trung vị]}
    for scenario in HARD_SCENARIOS:
        if scenario.family != family:
            continue
        checks = prepare(scenario)
        signatures.add(frozenset((c["check_name"], c["table_name"]) for c in checks))
        for check in checks:
            by_kind = ratios.setdefault(
                (check["check_name"], check["table_name"]), {True: [], False: []}
            )
            ratio = check["observed_value"] / check["details"]["median"]
            by_kind[scenario.fault_type == "not_an_error"].append(ratio)
    assert len(signatures) == 1
    for check, by_kind in ratios.items():
        real, fault = by_kind[True], by_kind[False]
        assert max(min(real), min(fault)) < min(max(real), max(fault)), (check, by_kind)


@pytest.mark.parametrize(
    "scenario", [s for s in HARD_SCENARIOS if s.family != "compound"], ids=lambda s: s.scenario_id
)
def test_data_reveals_the_cause(prepare, scenario):
    """Đáp án chỉ công bằng nếu bằng chứng có thật và agent đọc được."""
    prepare(scenario)
    found = find_inconsistencies(scenario.business_date)
    if scenario.fault_type == "not_an_error":
        assert found == set()
    else:
        expected = {
            "amount_low": "items",
            "amount_high": "items",
            "order_amount_high": "items",
            "volume_low": "id_gaps",
            "payment_count_low": "payments",
            "line_count_low": "items",
            "line_count_high": "repeated_files",
            "payment_count_high": "repeated_files",
        }
        assert expected[scenario.family] in found


@pytest.mark.parametrize(
    "scenario", [s for s in HARD_SCENARIOS if s.family == "compound"], ids=lambda s: s.scenario_id
)
def test_compound_faults_raise_several_alerts(prepare, scenario):
    assert len(prepare(scenario)) >= 2


@pytest.mark.parametrize(
    ("prediction", "expected"),
    [
        (("unit_error", "raw.orders"), (True, True)),
        (("duplicate_load", "payments"), (True, True)),
        (("duplicate_load", "raw.orders"), (True, False)),  # ghép nửa lỗi này với nửa lỗi kia
        (("orphan_key", None), (False, False)),
        (("not_an_error", None), (False, False)),
    ],
)
def test_compound_accepts_either_fault(prediction, expected):
    answers = [("unit_error", "raw.orders"), ("duplicate_load", "raw.payments")]
    assert score(Prediction(*prediction, "x"), answers) == expected


@pytest.mark.parametrize(
    ("prediction", "expected"),
    [
        (("not_an_error", None), (True, True)),
        (("not_an_error", "raw.orders"), (True, True)),  # bảng thừa không làm sai kết luận
        (("inconclusive", None), (False, True)),
        (("unit_error", "raw.orders"), (False, False)),
    ],
)
def test_scoring_not_an_error(prediction, expected):
    assert score(Prediction(*prediction, "x"), [("not_an_error", None)]) == expected


def test_suites_are_reported_separately(conn, monkeypatch):
    monkeypatch.setattr("datasteward.faults.inject.build", lambda: None)
    wholesale = next(s for s in HARD_SCENARIOS if s.family == "amount_high")
    for scenario in (get_scenario("s01"), wholesale):
        run_evaluation(conn, create_run(conn, "rules", None), [scenario], None)
    hard, main = list_runs(conn)
    assert (main["suite"], main["both_correct"]) == ("main", 1)
    assert (hard["suite"], hard["both_correct"]) == ("hard", 0)
    assert Counter(r["fault_type"] for r in totals_by(conn, hard["run_id"], "fault_type")) == {
        "not_an_error": 1
    }


def test_scenarios_of_replaced_suite_are_not_reported(conn):
    run_id = create_run(conn, "rules", None)
    conn.execute(
        """INSERT INTO eval.scenario (scenario_id, fault_type, seed, suite)
           VALUES ('c01', 'compound', 1, 'challenge');
           INSERT INTO eval.result (run_id, scenario_id, type_correct, table_correct)
           VALUES (1, 'c01', true, true)"""
    )
    assert run_id == 1 and list_runs(conn) == []


def dev_scenario(family, fault_type):
    """Test viết cho `rules` và client giả chỉ dùng phần dev."""
    return next(
        s
        for s in HARD_SCENARIOS
        if (s.family, s.fault_type, s.is_holdout) == (family, fault_type, False)
    )


def test_rules_use_duplicate_check_to_accept_more_orders(prepare):
    sale = diagnose_with_rules(prepare(dev_scenario("volume_high", "not_an_error")))
    assert (sale.root_cause_type, sale.root_cause_table) == ("not_an_error", None)
    reloaded = diagnose_with_rules(prepare(get_scenario("s01")))
    assert (reloaded.root_cause_type, reloaded.root_cause_table) == ("duplicate_load", "raw.orders")


def test_rules_blame_data_when_alerts_are_ambiguous(prepare):
    for fault_type in ("not_an_error", "unit_error"):
        checks = prepare(dev_scenario("amount_low", fault_type))
        assert diagnose_with_rules(checks).root_cause_type == "unit_error"


def save_answer(conn, run_id, scenario, attempt, correct):
    save_scenario(conn, scenario)
    conn.execute(
        """INSERT INTO eval.result (run_id, scenario_id, attempt, type_correct, table_correct)
           VALUES (%s, %s, %s, %s, true)""",
        (run_id, scenario.scenario_id, attempt, correct),
    )


def test_pairs_need_both_causes_right(conn):
    run_id = create_run(conn, "rules", None)
    fault = dev_scenario("amount_low", "unit_error")
    normal = dev_scenario("amount_low", "not_an_error")
    outcomes = [(True, True), (True, False), (False, True), (False, False), (True, False)]
    for attempt, (fault_ok, normal_ok) in enumerate(outcomes, start=1):
        save_answer(conn, run_id, fault, attempt, fault_ok)
        save_answer(conn, run_id, normal, attempt, normal_ok)
    # Không có vế kia nên không thành cặp: khuyến mãi, lỗi kép, và nhóm mới chạy một nửa.
    save_answer(conn, run_id, dev_scenario("volume_high", "not_an_error"), 1, True)
    save_answer(conn, run_id, dev_scenario("compound", "compound"), 1, True)
    save_answer(conn, run_id, dev_scenario("volume_low", "missing_data"), 1, True)

    assert pair_totals(conn, run_id) == [
        {
            "family": "amount_low",
            "is_holdout": False,
            "pairs": 5,
            "both_correct": 1,
            "only_fault_correct": 2,
            "only_normal_correct": 1,
            "none_correct": 1,
        }
    ]
    assert stability(conn, run_id) == {"always_correct": 3, "sometimes_correct": 2}


def test_blaming_data_every_time_wins_no_pair(conn):
    """Đúng một nửa số ca nhưng không phân biệt được cặp nào."""
    run_id = create_run(conn, "rules", None)
    for scenario in HARD_SCENARIOS:
        if scenario.family in PAIRED_FAMILIES:
            save_answer(conn, run_id, scenario, 1, scenario.fault_type != "not_an_error")
    rows = pair_totals(conn, run_id)
    assert sum(row["pairs"] for row in rows) == 16
    assert sum(row["both_correct"] for row in rows) == 0
    assert sum(row["only_fault_correct"] for row in rows) == 16


def test_not_an_error_goes_through_the_whole_loop(conn, monkeypatch):
    """Client giả, không phải LLM: chỉ kiểm tra kết luận mới đi qua được vòng lặp và database."""
    monkeypatch.setattr("datasteward.faults.inject.build", lambda: None)
    run_id = create_run(conn, "agent", ScriptedClient())
    results = []
    clearance = dev_scenario("amount_low", "not_an_error")
    run_evaluation(conn, run_id, [clearance], ScriptedClient(), results.append)
    assert results[0].prediction.root_cause_type == "not_an_error"
    assert results[0].type_correct and results[0].table_correct
    stored = conn.execute("SELECT root_cause_type, evidence FROM ops.investigation").fetchone()
    assert stored["root_cause_type"] == "not_an_error" and len(stored["evidence"]) == 2
