from collections import Counter

import pytest

from datasteward.agent.loop import failed_checks
from datasteward.dbt_runner import build
from datasteward.evaluation.baselines import Prediction
from datasteward.evaluation.report import list_runs
from datasteward.evaluation.runner import create_run, run_evaluation, score
from datasteward.faults.challenge import CHALLENGES
from datasteward.faults.inject import prepare_scenario


@pytest.fixture(scope="module", autouse=True)
def staging_views(test_database):
    build()


def prepare(conn, scenario, folder):
    incident_id = prepare_scenario(conn, scenario, folder, build_models=False)
    assert incident_id is not None
    return {(c["check_name"], c["table_name"]) for c in failed_checks(conn, incident_id)}


def test_suite_shape():
    assert Counter(c.fault_type for c in CHALLENGES) == {
        "compound": 4,
        "flash_sale": 2,
        "quiet_day": 2,
        "wholesale": 2,
    }
    for challenge in CHALLENGES:
        tables = [fault.table for fault in challenge.faults]
        assert len(tables) == len(set(tables))  # ghi đè cùng một file sẽ làm mất lỗi đầu


@pytest.mark.parametrize("challenge", CHALLENGES, ids=lambda c: c.scenario_id)
def test_every_challenge_raises_an_incident(conn, tmp_path, challenge):
    failed = prepare(conn, challenge, tmp_path)
    if challenge.fault_type == "compound":
        assert len(failed) >= 2
    elif challenge.fault_type == "wholesale":
        assert failed == {
            ("avg_amount_daily", "staging.stg_orders"),
            ("avg_amount_daily", "staging.stg_payments"),
        }
    else:
        assert failed == {
            ("row_count_daily", f"raw.{table}") for table in ("orders", "order_items", "payments")
        }


@pytest.mark.parametrize(
    "challenge", [c for c in CHALLENGES if c.event], ids=lambda c: c.scenario_id
)
def test_false_alarms_are_consistent_data(conn, tmp_path, challenge):
    """Đáp án `inconclusive` chỉ công bằng nếu thật sự không có lỗi dữ liệu nào để tìm."""
    prepare(conn, challenge, tmp_path)
    problems = conn.execute(
        """WITH items AS (
               SELECT order_id, sum(quantity * unit_price) AS total
               FROM staging.stg_order_items GROUP BY order_id
           )
           SELECT count(*) FILTER (WHERE i.total IS DISTINCT FROM o.total_amount) AS wrong_total,
                  count(*) FILTER (WHERE p.amount IS DISTINCT FROM o.total_amount
                                   AND o.status = 'completed') AS wrong_payment,
                  count(*) - count(DISTINCT o.order_id) AS duplicates
           FROM staging.stg_orders o LEFT JOIN items i USING (order_id)
           LEFT JOIN staging.stg_payments p USING (order_id)"""
    ).fetchone()
    assert problems == {"wrong_total": 0, "wrong_payment": 0, "duplicates": 0}
    ids = conn.execute(
        "SELECT count(*) - count(DISTINCT payment_id) AS n FROM staging.stg_payments"
    ).fetchone()
    assert ids["n"] == 0


@pytest.mark.parametrize(
    ("prediction", "expected"),
    [
        (("unit_error", "raw.orders"), (True, True)),
        (("duplicate_load", "payments"), (True, True)),
        (("duplicate_load", "raw.orders"), (True, False)),  # ghép nửa lỗi này với nửa lỗi kia
        (("orphan_key", None), (False, False)),
    ],
)
def test_compound_accepts_either_fault(prediction, expected):
    answers = [("unit_error", "raw.orders"), ("duplicate_load", "raw.payments")]
    assert score(Prediction(*prediction, "x"), answers) == expected


def test_rules_cannot_recognise_false_alarms(conn, monkeypatch):
    monkeypatch.setattr("datasteward.faults.inject.build", lambda: None)
    run_id = create_run(conn, "rules", None)
    run_evaluation(conn, run_id, [CHALLENGES[0], CHALLENGES[4]], None)
    [run] = list_runs(conn)
    assert (run["suite"], run["scenarios"], run["both_correct"]) == ("challenge", 2, 1)
