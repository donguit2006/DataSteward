from datetime import date

import pytest
from fastapi.testclient import TestClient
from psycopg.types.json import Jsonb

from datasteward.api.main import _largest, app
from datasteward.checks.runner import run_checks
from datasteward.config import get_settings
from datasteward.dbt_runner import build
from datasteward.evaluation.runner import create_run
from datasteward.faults.demo import DEMO_FAULTS, prepare_demo
from datasteward.faults.inject import prepare_scenario
from datasteward.faults.scenarios import get_scenario, save_scenario
from datasteward.generator.sales import HISTORY_DAYS, generate_days
from datasteward.ingestion.loader import load_file


@pytest.fixture(scope="module")
def client(test_database):
    build()
    return TestClient(app)


def test_overview_is_empty_before_any_run(client, conn):
    assert client.get("/api/overview").json() == {"days": [], "open_incidents": []}


def test_overview_uses_latest_run_of_each_day(client, conn, tmp_path):
    incident_id = prepare_scenario(conn, get_scenario("s01"), tmp_path, build_models=False)
    run_checks(conn, date(2026, 10, 16))  # kiểm tra lại không được làm số luật tăng gấp đôi
    conn.commit()

    body = client.get("/api/overview", params={"days": 3}).json()
    assert [day["business_date"] for day in body["days"]] == [
        "2026-10-14",
        "2026-10-15",
        "2026-10-16",
    ]
    before, last = body["days"][1:]
    assert (before["passed"], before["failed"]) == (22, 0)
    assert last["passed"] + last["failed"] == 22 and last["failed"] > 0
    rows = {item["table"]: item["rows"] for item in last["tables"]}
    assert set(rows) == {"customers", "products", "orders", "order_items", "payments"}
    loaded = conn.execute(
        "SELECT count(*) AS n FROM raw.orders JOIN ops.load_history USING (load_id)"
        " WHERE business_date = '2026-10-16'"
    ).fetchone()["n"]
    assert rows["orders"] == loaded  # gồm cả lần nạp trùng
    assert [incident["incident_id"] for incident in body["open_incidents"]] == [incident_id]


@pytest.mark.parametrize("status", ["open", "awaiting_review", "confirmed", "rejected"])
def test_overview_lists_incidents_until_they_are_resolved(client, conn, status):
    """Đã xác nhận chỉ là biết nguyên nhân. Dữ liệu chưa sửa thì sự cố vẫn phải hiện ra."""
    conn.execute(
        "INSERT INTO ops.incident (business_date, title, status) VALUES ('2026-10-01', 'x', %s)",
        (status,),
    )
    conn.commit()
    [incident] = client.get("/api/overview").json()["open_incidents"]
    assert incident["status"] == status
    conn.execute("UPDATE ops.incident SET status = 'resolved', resolved_at = now()")
    conn.commit()
    assert client.get("/api/overview").json()["open_incidents"] == []


def test_revenue_marks_days_with_unresolved_incidents(client, conn, tmp_path, signed_in_as):
    scenario = get_scenario("s01")  # đơn hàng bị nạp hai lần
    incident_id = prepare_scenario(conn, scenario, tmp_path)
    conn.commit()

    body = client.get("/api/revenue", params={"days": 3}).json()
    days = body["days"]
    assert [day["order_date"] for day in days] == ["2026-10-14", "2026-10-15", "2026-10-16"]
    assert [day["trust"] for day in days] == ["ok", "ok", "suspect"]
    # Nạp trùng làm doanh thu gấp đôi tiền đã thu; đây là lý do phải đánh dấu.
    assert days[1]["revenue"] == days[1]["paid_amount"] > 0
    assert days[2]["revenue"] == 2 * days[2]["paid_amount"]
    assert days[1]["incident"] is None
    # Phân tích theo thành phố và nhóm hàng không được cộng ngày đang nghi ngờ.
    for shares in (body["by_city"], body["by_category"]):
        assert sum(share["revenue"] for share in shares) == days[0]["revenue"] + days[1]["revenue"]
        assert shares == sorted(shares, key=lambda share: -share["revenue"])
    assert days[2]["incident"]["incident_id"] == incident_id

    # Người phụ trách tự đóng thì số liệu tin được, dù luật vẫn không đạt.
    closed = client.put(f"/api/incidents/{incident_id}/resolution", json={"note": "đã đối chiếu"})
    assert closed.status_code == 200
    body = client.get("/api/revenue", params={"days": 1}).json()
    [day] = body["days"]
    assert day["trust"] == "ok"
    assert day["incident"]["resolution_note"] == "đã đối chiếu"
    assert sum(share["revenue"] for share in body["by_city"]) == day["revenue"]


def test_changes_compare_each_version_with_the_one_before(client, conn, tmp_path):
    scenario = get_scenario("s01")
    prepare_scenario(conn, scenario, tmp_path)
    days = list(generate_days(scenario.seed, scenario.start, HISTORY_DAYS + 1))
    known, expected = {}, []
    for day in days:
        for row in day.tables["products"]:
            if old := known.get(row["product_id"]):
                expected.append((str(day.business_date), old["unit_price"], row["unit_price"]))
            known[row["product_id"]] = row
    body = client.get("/api/changes", params={"limit": 200}).json()
    found = [(c["changed_on"], c["old_price"], c["new_price"]) for c in body["prices"]]
    assert sorted(found) == sorted(expected) and found
    assert found[0][0] == max(day for day, *_ in expected)  # mới trước cũ sau
    assert all(c["old_city"] != c["new_city"] for c in body["cities"])
    assert len(client.get("/api/changes", params={"limit": 1}).json()["cities"]) == 1


def test_revenue_tells_unchecked_days_apart(client, conn, tmp_path):
    prepare_scenario(conn, get_scenario("s01"), tmp_path)
    conn.execute("DELETE FROM ops.incident")
    conn.execute("DELETE FROM ops.check_result WHERE business_date = '2026-10-15'")
    conn.commit()
    days = client.get("/api/revenue", params={"days": 2}).json()["days"]
    assert [day["trust"] for day in days] == ["unchecked", "ok"]


def test_revenue_shows_the_latest_day_even_without_orders(client, conn, tmp_path):
    """File không tới thì ngày đó không có đơn nào. Bỏ qua nó là báo ngày hôm trước là mới nhất."""
    prepare_scenario(conn, get_scenario("s01"), tmp_path)
    run_checks(conn, date(2026, 10, 17))
    conn.commit()
    [day] = client.get("/api/revenue", params={"days": 1}).json()["days"]
    assert (day["order_date"], day["trust"], day["revenue"]) == ("2026-10-17", "suspect", 0)


def test_revenue_is_empty_before_the_first_build(client, conn):
    conn.execute("ALTER TABLE mart.agg_daily_revenue RENAME TO agg_tam")
    conn.commit()
    try:
        empty = {"days": [], "by_city": [], "by_category": []}
        assert client.get("/api/revenue").json() == empty
    finally:
        conn.execute("ALTER TABLE mart.agg_tam RENAME TO agg_daily_revenue")
        conn.commit()


def test_overview_counts_only_rows_still_in_raw(client, conn, tmp_path):
    scenario = get_scenario("s01")
    prepare_scenario(conn, scenario, tmp_path, build_models=False)
    load_file(conn, tmp_path, "orders", scenario.business_date)
    run_checks(conn, scenario.business_date)
    conn.commit()
    body = client.get("/api/overview", params={"days": 1}).json()
    in_raw = conn.execute(
        "SELECT count(*) AS n FROM raw.orders JOIN ops.load_history USING (load_id)"
        " WHERE business_date = %s",
        (scenario.business_date,),
    ).fetchone()["n"]
    [day] = body["days"]
    assert {item["table"]: item["rows"] for item in day["tables"]}["orders"] == in_raw
    assert day["failed"] == 0 and body["open_incidents"] == []


def test_replay_mode_blocks_writes(client, conn, monkeypatch):
    conn.execute("INSERT INTO ops.incident (business_date, title) VALUES ('2026-10-01', 'x')")
    conn.commit()
    monkeypatch.setattr(get_settings(), "replay_mode", True)
    for response in (
        client.post("/api/incidents/1/investigations"),
        client.put("/api/investigations/1/review", json={"verdict": "confirmed"}),
        client.put("/api/incidents/1/resolution", json={"note": "x"}),
    ):
        assert response.status_code == 403
        assert response.json()["error"]["code"] == "replay_mode"
    assert conn.execute("SELECT count(*) AS n FROM ops.investigation").fetchone()["n"] == 0
    assert client.get("/api/incidents").json()["total"] == 1
    assert client.get("/api/health").json()["replay_mode"] is True


def add_result(conn, run_id, scenario_id, predicted_type, predicted_table, trace):
    scenario = get_scenario(scenario_id)
    save_scenario(conn, scenario)
    conn.execute(
        """INSERT INTO eval.result (run_id, scenario_id, predicted_type, predicted_table,
               type_correct, table_correct, steps, tokens, duration_ms, trace)
           VALUES (%s, %s, %s, %s, %s, %s, 4, 1000, 2000, %s)""",
        (
            run_id,
            scenario_id,
            predicted_type,
            predicted_table,
            predicted_type == scenario.fault_type,
            predicted_table == scenario.root_cause_table,
            Jsonb(trace),
        ),
    )


def test_eval_runs(client, conn):
    assert client.get("/api/eval/runs").json() == []
    run_id = create_run(conn, "rules", None)
    sure = {"steps": [], "conclusion": {"confidence": "high"}}
    add_result(conn, run_id, "s01", "duplicate_load", "raw.orders", sure)
    add_result(conn, run_id, "s02", "missing_data", "raw.order_items", {"steps": []})
    conn.commit()

    [run] = client.get("/api/eval/runs").json()
    assert (run["run_id"], run["method"], run["model"]) == (run_id, "rules", None)
    assert (run["scenarios"], run["type_correct"], run["both_correct"]) == (2, 1, 1)

    detail = client.get(f"/api/eval/runs/{run_id}").json()
    assert [row["fault_type"] for row in detail["by_fault_type"]] == ["duplicate_load"]
    right, wrong = detail["results"]
    assert (right["attempt"], detail["attempts"], detail["pairs"]) == (1, 2, [])
    assert (detail["always_correct"], detail["sometimes_correct"]) == (1, 0)
    # Ca đúng không kèm các bước, nhưng vẫn phải có độ tin cậy để đếm được.
    assert right["trace"] is None and wrong["trace"] == {"steps": []}
    assert (right["confidence"], wrong["confidence"]) == ("high", None)
    assert wrong["fault_type"] == "duplicate_load" and wrong["predicted_type"] == "missing_data"
    assert (right["story"], wrong["story"]) == (
        "File đơn hàng bị nạp hai lần.",
        "File món hàng bị nạp hai lần.",
    )


def test_unknown_eval_run(client, conn):
    assert client.get("/api/eval/runs/99").status_code == 404


def test_demo_has_exactly_the_planned_incidents(conn, tmp_path):
    incident_ids = prepare_demo(conn, tmp_path)
    days = conn.execute("SELECT business_date FROM ops.incident ORDER BY 1").fetchall()
    assert [row["business_date"] for row in days] == [fault.business_date for fault in DEMO_FAULTS]
    assert len(incident_ids) == len(DEMO_FAULTS)
    assert conn.execute("SELECT count(*) AS n FROM eval.scenario").fetchone()["n"] == 0


def test_small_shares_are_grouped_without_losing_revenue():
    shares = [{"name": str(n), "revenue": 100 - n} for n in range(12)]
    grouped = _largest(shares, "Các nơi khác")
    assert len(grouped) == 8 and grouped[-1] == {"name": "Các nơi khác", "revenue": 455}
    assert sum(s["revenue"] for s in grouped) == sum(s["revenue"] for s in shares)
    assert _largest(shares[:8], "Các nơi khác") == shares[:8]
