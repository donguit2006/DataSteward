"""Trang Chất lượng: gộp các lần kiểm tra của nhiều ngày thành một bảng luật và ngày."""

from datetime import date, timedelta

import pytest
from fastapi.testclient import TestClient

from datasteward.api.main import app
from datasteward.checks.rules import allowed_range
from datasteward.checks.runner import run_checks
from datasteward.dbt_runner import build
from datasteward.generator.sales import COLUMNS, generate_days, write_csv, write_day
from datasteward.ingestion.loader import load_day, load_file

START = date(2026, 10, 1)


@pytest.fixture(scope="module")
def client(test_database):
    build()
    with TestClient(app, raise_server_exceptions=False) as test_client:
        yield test_client


def replace(conn, folder, day, table, rows):
    """Nguồn gửi lại một file của ngày này, rồi pipeline nạp và kiểm tra lại."""
    write_csv(folder / day.isoformat() / f"{table}.csv", COLUMNS[table], rows)
    load_file(conn, folder, table, day)
    run_checks(conn, day)
    conn.commit()


@pytest.fixture
def five_days(conn, tmp_path):
    """Ngày 4 bị lặp đơn rồi được sửa. Ngày 5 thiếu nửa số thanh toán và vẫn để vậy."""
    days = list(generate_days(42, START, 5))
    for day in days:
        write_day(day, tmp_path)
        load_day(conn, tmp_path, day.business_date)
        if day.business_date.day < 4:
            run_checks(conn, day.business_date)
    conn.commit()
    orders, payments = days[3].tables["orders"], days[4].tables["payments"]
    replace(conn, tmp_path, days[3].business_date, "orders", [*orders, orders[-1]])
    replace(conn, tmp_path, days[3].business_date, "orders", orders)
    replace(conn, tmp_path, days[4].business_date, "payments", payments[: len(payments) // 2])
    return days


def rule(body, check_name, table_name):
    names = [(r["check_name"], r["table_name"]) for r in body["rules"]]
    return body["rules"][names.index((check_name, table_name))]


def states(found):
    return [cell and cell["state"] for cell in found["cells"]]


def test_each_rule_has_one_cell_a_day(client, conn, five_days):
    body = client.get("/api/quality").json()
    assert body["days"] == [str(START + timedelta(days=n)) for n in range(5)]
    assert len(body["rules"]) == 22 and all(len(r["cells"]) == 5 for r in body["rules"])
    assert body["passed_first_time"] == 3
    # Đã sửa rồi thì vẫn nhớ là từng hỏng.
    assert states(rule(body, "unique_order_id", "staging.stg_orders")) == [
        "passed",
        "passed",
        "passed",
        "fixed",
        "passed",
    ]
    assert states(rule(body, "row_count_daily", "raw.payments"))[4] == "failing"


def test_measured_value_comes_with_its_allowed_range(client, conn, five_days):
    counts = rule(client.get("/api/quality").json(), "row_count_daily", "raw.payments")
    first, last = counts["cells"][0], counts["cells"][-1]
    assert (first["low"], first["high"]) == (None, None)  # chưa đủ lịch sử để có khoảng
    assert last["observed_value"] == len(five_days[4].tables["payments"]) // 2 < last["low"]
    assert counts["expected"] == f"từ {last['low']} đến {last['high']} dòng"


def test_closing_by_hand_means_the_data_was_accepted(client, conn, five_days):
    conn.execute(
        """UPDATE ops.incident SET status = 'resolved', created_at = now() - interval '90 minutes',
                  resolved_at = now(), resolution_note = 'cửa hàng nghỉ nửa ngày'
           WHERE business_date = '2026-10-05'"""
    )
    conn.commit()
    body = client.get("/api/quality").json()
    assert states(rule(body, "row_count_daily", "raw.payments"))[4] == "accepted"
    fourth, fifth = body["incidents"]
    assert fourth["status"] == fifth["status"] == "resolved"
    assert (fourth["minutes_open"], fifth["minutes_open"]) == (0, 90)


def test_only_a_confirmed_cause_is_counted(client, conn, five_days):
    incident_id = client.get("/api/quality").json()["incidents"][1]["incident_id"]
    for cause, verdict in [("duplicate_load", "rejected"), ("missing_data", "confirmed")]:
        found = conn.execute(
            """INSERT INTO ops.investigation
                   (incident_id, status, model, prompt_version, root_cause_type, summary)
               VALUES (%s, 'done', 'a', 'v1', %s, 'x') RETURNING investigation_id""",
            (incident_id, cause),
        ).fetchone()
        conn.execute("INSERT INTO ops.review VALUES (%s, %s)", (found["investigation_id"], verdict))
    conn.commit()
    causes = [i["root_cause_type"] for i in client.get("/api/quality").json()["incidents"]]
    assert causes == [None, "missing_data"]


def test_a_shorter_period_drops_the_older_days(client, conn, five_days):
    body = client.get("/api/quality?days=2").json()
    assert body["days"] == ["2026-10-04", "2026-10-05"] and body["passed_first_time"] == 0
    assert client.get("/api/quality?days=0").status_code == 422


def test_quality_is_empty_before_any_check(client, conn):
    assert client.get("/api/quality").json() == {
        "days": [],
        "passed_first_time": 0,
        "rules": [],
        "incidents": [],
    }


@pytest.mark.parametrize(
    ("expected", "found"),
    [
        ("từ 135 đến 315 dòng", (135, 315)),
        ("từ 200000 đến 5000000 VND", (200000, 5000000)),
        ("0 order_id bị trùng", None),
        ("chưa đủ lịch sử để so sánh", None),
        (None, None),
    ],
)
def test_allowed_range_is_read_from_the_saved_sentence(expected, found):
    assert allowed_range(expected) == found
