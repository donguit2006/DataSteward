from collections import Counter
from datetime import date, timedelta

import pytest

from datasteward.checks.rules import compare_schemas
from datasteward.checks.runner import run_checks
from datasteward.dbt_runner import build
from datasteward.faults.inject import prepare_scenario
from datasteward.faults.scenarios import SCENARIOS, get_scenario
from datasteward.generator.sales import generate_days, write_day
from datasteward.ingestion.loader import load_day, load_file

START = date(2026, 10, 1)

EXPECTED_CHECKS = {
    "duplicate_load": {"row_count_daily"},
    "missing_data": {"row_count_daily"},
    "schema_change": {"schema_match", "not_null_keys"},
    "unit_error": {"avg_amount_daily"},
    "orphan_key": {"fk_order_customer"},
}


@pytest.fixture(scope="module", autouse=True)
def staging_views(test_database):
    build()


def load_history(conn, tmp_path, days):
    for day in generate_days(42, START, days):
        write_day(day, tmp_path)
        load_day(conn, tmp_path, day.business_date)


def incidents(conn):
    return conn.execute("SELECT * FROM ops.incident ORDER BY incident_id").fetchall()


@pytest.mark.parametrize("seed", [1, 42, 2026])
def test_clean_data_raises_no_incident(conn, tmp_path, seed):
    for day in generate_days(seed, START, 30):
        write_day(day, tmp_path)
        load_day(conn, tmp_path, day.business_date)
    for offset in range(30):
        check_run = run_checks(conn, START + timedelta(days=offset))
        assert check_run.failures == []
        assert check_run.incident_id is None
    assert incidents(conn) == []


@pytest.mark.parametrize("scenario", SCENARIOS, ids=lambda s: s.scenario_id)
def test_every_scenario_is_detected_only_on_its_day(conn, tmp_path, scenario):
    incident_id = prepare_scenario(conn, scenario, tmp_path, build_models=False)

    assert [(i["incident_id"], i["business_date"]) for i in incidents(conn)] == [
        (incident_id, scenario.business_date)
    ]
    rows = conn.execute("SELECT DISTINCT check_name FROM ops.check_result WHERE NOT passed")
    failed = {row["check_name"] for row in rows}
    assert EXPECTED_CHECKS[scenario.fault_type] <= failed
    if scenario.fault_type == "duplicate_load" and scenario.table == "orders":
        assert "unique_order_id" in failed


def test_scenario_catalog():
    assert len(SCENARIOS) == 30
    assert set(Counter(s.fault_type for s in SCENARIOS).values()) == {6}
    assert sum(s.is_holdout for s in SCENARIOS) == 10
    assert len({(s.fault_type, s.table, str(s.params)) for s in SCENARIOS}) == 30


def test_same_scenario_gives_same_files(conn, tmp_path):
    for name in ("a", "b"):
        prepare_scenario(conn, get_scenario("s07"), tmp_path / name, build_models=False)
    files = list((tmp_path / "a").rglob("*.csv"))
    assert len(files) == 75
    for file in files:
        other = tmp_path / "b" / file.relative_to(tmp_path / "a")
        assert file.read_bytes() == other.read_bytes()


def test_answer_is_not_visible_outside_eval(conn, tmp_path):
    """Các bảng ops mà agent đọc được không chứa mã kịch bản hay tên loại lỗi."""
    scenario = get_scenario("s01")
    prepare_scenario(conn, scenario, tmp_path, build_models=False)
    for table in ("load_history", "schema_snapshot", "check_result"):
        rows = conn.execute(f"SELECT string_agg(t::text, ' ') AS x FROM ops.{table} t")  # noqa: S608
        text = rows.fetchone()["x"]
        assert scenario.fault_type not in text and scenario.scenario_id not in text


def test_rerun_does_not_create_second_incident(conn, tmp_path):
    load_history(conn, tmp_path, 8)
    day = START + timedelta(days=7)
    load_file(conn, tmp_path, "orders", day, force=True)
    first, second = run_checks(conn, day), run_checks(conn, day)
    assert first.incident_id == second.incident_id
    assert len(incidents(conn)) == 1
    linked = conn.execute(
        "SELECT DISTINCT run_id FROM ops.incident_check JOIN ops.check_result USING (check_id)"
    ).fetchall()
    assert linked == [{"run_id": second.run_id}]


def test_yesterday_fault_does_not_flag_today(conn, tmp_path):
    load_history(conn, tmp_path, 10)
    load_file(conn, tmp_path, "orders", START + timedelta(days=8), force=True)
    assert run_checks(conn, START + timedelta(days=8)).failures
    assert run_checks(conn, START + timedelta(days=9)).failures == []


def test_missing_day_is_reported(conn, tmp_path):
    load_history(conn, tmp_path, 8)
    failures = run_checks(conn, START + timedelta(days=8)).failures
    failed = {(f.check_name, f.table_name) for f in failures}
    assert ("schema_match", "raw.customers") in failed
    assert ("row_count_daily", "raw.orders") in failed


def test_compare_schemas_ignores_empty_columns():
    assert not any(compare_schemas({"a": "integer"}, {"a": "empty"}).values())
    assert compare_schemas({"a": "integer", "b": "text"}, {"a": "text", "c": "text"}) == {
        "added": ["c"],
        "removed": ["b"],
        "type_changed": [{"column": "a", "from": "integer", "to": "text"}],
    }
