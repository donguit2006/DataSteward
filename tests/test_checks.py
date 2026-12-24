from collections import Counter
from datetime import date, timedelta

import pytest

from datasteward.checks.rules import compare_schemas
from datasteward.checks.runner import run_checks
from datasteward.dbt_runner import build
from datasteward.faults.hard import HARD_SCENARIOS
from datasteward.faults.inject import prepare_scenario
from datasteward.faults.scenarios import SCENARIOS, get_scenario
from datasteward.generator.sales import HISTORY_DAYS, generate_days, write_day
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
        rows = conn.execute(f"SELECT string_agg(t::text, ' ') AS x FROM ops.{table} t")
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


def reload_clean_day(conn, tmp_path, scenario, tables=None):
    """Bên cung cấp gửi lại file đúng: ghi đè file lỗi rồi nạp như bình thường."""
    *_, day = generate_days(scenario.seed, scenario.start, HISTORY_DAYS + 1)
    write_day(day, tmp_path)
    load_day(conn, tmp_path, scenario.business_date, tables=tables)


def set_status(conn, status, note=None):
    conn.execute(
        "UPDATE ops.incident SET status = %s, resolution_note = %s,"
        " resolved_at = CASE WHEN %s = 'resolved' THEN now() END",
        (status, note, status),
    )


@pytest.mark.parametrize("scenario_id", ["s01", "s07", "s13", "s19", "s25"])
def test_reloading_the_correct_file_resolves_the_incident(conn, tmp_path, scenario_id):
    scenario = get_scenario(scenario_id)
    incident_id = prepare_scenario(conn, scenario, tmp_path, build_models=False)
    alerts = conn.execute("SELECT * FROM ops.incident_check").fetchall()
    set_status(conn, "confirmed")

    reload_clean_day(conn, tmp_path, scenario)
    check_run = run_checks(conn, scenario.business_date)

    assert (check_run.failures, check_run.incident_id) == ([], None)
    assert check_run.resolved_incident_id == incident_id
    [incident] = incidents(conn)
    assert incident["status"] == "resolved" and incident["resolved_at"] is not None
    assert incident["resolution_note"] is None
    # Cảnh báo cũ còn nguyên để xem lại, và kiểm tra lần nữa không đóng lại lần hai.
    assert conn.execute("SELECT * FROM ops.incident_check").fetchall() == alerts
    assert run_checks(conn, scenario.business_date).resolved_incident_id is None


def test_fixing_one_of_two_faults_reopens_the_incident(conn, tmp_path):
    scenario = next(s for s in HARD_SCENARIOS if len(s.faults) > 1)
    prepare_scenario(conn, scenario, tmp_path, build_models=False)
    set_status(conn, "confirmed")
    first, second = (fault.table for fault in scenario.faults)

    reload_clean_day(conn, tmp_path, scenario, [first])
    assert run_checks(conn, scenario.business_date).failures
    assert incidents(conn)[0]["status"] == "open"  # còn lỗi thứ hai, phải điều tra lại được
    reload_clean_day(conn, tmp_path, scenario, [second])
    run_checks(conn, scenario.business_date)
    assert incidents(conn)[0]["status"] == "resolved"


@pytest.mark.parametrize("status", ["open", "awaiting_review", "confirmed", "rejected"])
def test_same_alerts_keep_the_status(conn, tmp_path, status):
    scenario = get_scenario("s01")
    prepare_scenario(conn, scenario, tmp_path, build_models=False)
    set_status(conn, status)
    run_checks(conn, scenario.business_date)
    assert incidents(conn)[0]["status"] == status


@pytest.mark.parametrize("closing_note", [None, "tưởng là dữ liệu đúng"])
def test_fault_that_comes_back_reopens_the_incident(conn, tmp_path, closing_note):
    scenario = get_scenario("s01")
    prepare_scenario(conn, scenario, tmp_path, build_models=False)
    if closing_note:
        set_status(conn, "resolved", closing_note)
    reload_clean_day(conn, tmp_path, scenario)
    run_checks(conn, scenario.business_date)
    load_file(conn, tmp_path, "orders", scenario.business_date, force=True)
    run_checks(conn, scenario.business_date)
    [incident] = incidents(conn)
    assert (incident["status"], incident["resolved_at"]) == ("open", None)


def test_incident_closed_by_hand_stays_closed_until_alerts_change(conn, tmp_path):
    scenario = get_scenario("s07")
    prepare_scenario(conn, scenario, tmp_path, build_models=False)
    set_status(conn, "resolved", "xả kho, doanh số thật")
    run_checks(conn, scenario.business_date)
    [incident] = incidents(conn)
    assert incident["status"] == "resolved"
    assert incident["resolution_note"] == "xả kho, doanh số thật"

    load_file(conn, tmp_path, "payments", scenario.business_date, force=True)
    run_checks(conn, scenario.business_date)
    [incident] = incidents(conn)
    assert (incident["status"], incident["resolution_note"]) == ("open", None)


def test_changed_alerts_do_not_interrupt_a_running_investigation(conn, tmp_path):
    scenario = get_scenario("s01")
    prepare_scenario(conn, scenario, tmp_path, build_models=False)
    set_status(conn, "investigating")
    load_file(conn, tmp_path, "orders", scenario.business_date, force=True)
    run_checks(conn, scenario.business_date)
    assert incidents(conn)[0]["status"] == "investigating"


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


def test_broken_correction_is_reported_even_though_old_data_is_fine(conn, tmp_path):
    """Bản sửa bị hỏng thì bản cũ vẫn ở raw, nên không luật nào khác thấy có chuyện."""
    load_history(conn, tmp_path, 5)
    day = START + timedelta(days=4)
    path = tmp_path / day.isoformat() / "orders.csv"
    good = path.read_bytes()
    assert run_checks(conn, day).failures == []

    path.write_bytes(b"a,b\n1\n")
    load_day(conn, tmp_path, day)
    [failure] = run_checks(conn, day).failures
    assert (failure.check_name, failure.table_name) == ("file_loaded", "raw.orders")
    assert "cần 2" in failure.details["reason"]
    assert failure.details["old_version_in_use"] is True

    # Gửi lại đúng file cũ nghĩa là bản cũ đúng: file được bỏ qua vì đã nạp, sự cố tự đóng.
    path.write_bytes(good)
    load_day(conn, tmp_path, day)
    assert run_checks(conn, day).failures == []
    assert [incident["status"] for incident in incidents(conn)] == ["resolved"]


def test_reason_tells_missing_and_resent_files_apart(conn, tmp_path):
    load_history(conn, tmp_path, 4)
    *_, fifth = generate_days(42, START, 5)
    folder = write_day(fifth, tmp_path)
    (folder / "products.csv").unlink()
    previous = tmp_path / (START + timedelta(days=3)).isoformat() / "customers.csv"
    (folder / "customers.csv").write_bytes(previous.read_bytes())
    load_day(conn, tmp_path, fifth.business_date)
    reasons = {
        o.table_name: o.details["reason"]
        for o in run_checks(conn, fifth.business_date).failures
        if o.check_name == "file_loaded"
    }
    assert reasons == {
        "raw.products": "không tìm thấy file",
        "raw.customers": "nội dung giống hệt file ngày 04/10/2026",
    }


def test_closed_incident_reopens_when_the_reason_changes(conn, tmp_path):
    load_history(conn, tmp_path, 1)
    path = tmp_path / START.isoformat() / "products.csv"
    path.unlink()
    load_day(conn, tmp_path, START)
    assert run_checks(conn, START).alerts_changed
    conn.execute("UPDATE ops.incident SET status = 'resolved', resolved_at = now()")
    assert not run_checks(conn, START).alerts_changed

    path.write_bytes(b"a,b\n1\n")
    load_day(conn, tmp_path, START)
    assert run_checks(conn, START).alerts_changed
    assert [incident["status"] for incident in incidents(conn)] == ["open"]


def test_day_that_was_never_loaded_has_a_reason(conn, tmp_path):
    outcomes = [o for o in run_checks(conn, START).failures if o.check_name == "file_loaded"]
    assert len(outcomes) == 5
    assert {o.details["reason"] for o in outcomes} == {"chưa nạp lần nào"}


def test_compare_schemas_ignores_empty_columns():
    assert not any(compare_schemas({"a": "integer"}, {"a": "empty"}).values())
    assert compare_schemas({"a": "integer", "b": "text"}, {"a": "text", "c": "text"}) == {
        "added": ["c"],
        "removed": ["b"],
        "type_changed": [{"column": "a", "from": "integer", "to": "text"}],
    }
