"""Danh mục dữ liệu: bảng, cột, kiểu, nghĩa và số dòng đều khớp với database thật."""

from datetime import date

import pytest
from fastapi.testclient import TestClient

from datasteward.api.main import app
from datasteward.checks.runner import run_checks
from datasteward.config import get_settings
from datasteward.dbt_runner import build
from datasteward.generator.sales import COLUMNS, generate_days, write_day
from datasteward.ingestion.loader import load_day

START = date(2026, 10, 1)


@pytest.fixture(scope="module")
def client(test_database):
    build()
    with TestClient(app, raise_server_exceptions=False) as test_client:
        yield test_client


@pytest.fixture
def tables(client, conn, tmp_path):
    day = next(generate_days(42, START, 1))
    write_day(day, tmp_path)
    load_day(conn, tmp_path, START)
    conn.commit()
    build()
    run_checks(conn, START)
    conn.commit()
    return {table["name"]: table for table in client.get("/api/tables").json()}


def test_every_column_exists_and_says_what_it_means(tables):
    """Thêm cột mà quên viết mô tả, hoặc bỏ cột mà quên xóa mô tả, thì test này báo."""
    assert len(tables) == 19
    for table in tables.values():
        assert table["description"], table["name"]
        for column in table["columns"]:
            assert column["type"] and column["description"], (table["name"], column)


def test_row_counts_and_types(conn, tables):
    payments = conn.execute("SELECT count(*) AS n FROM mart.fct_payment").fetchone()["n"]
    assert payments > 0
    for name in ("raw.payments", "staging.stg_payments", "mart.fct_payment"):
        assert tables[name]["rows"] == payments
    raw, staging = tables["raw.payments"], tables["staging.stg_payments"]
    assert [c["name"] for c in raw["columns"]] == COLUMNS["payments"]
    assert [c["name"] for c in staging["columns"]][:3] == ["load_id", "row_num", "payment_id"]
    assert {c["name"]: c["type"] for c in raw["columns"]}["amount"] == "integer"
    assert {c["name"]: c["type"] for c in staging["columns"]}["amount"] == "numeric"


def test_guards_of_a_table(tables):
    orders = tables["staging.stg_orders"]
    assert [check["check_name"] for check in orders["checks"]] == [
        "not_null_keys",
        "unique_order_id",
        "fk_order_customer",
        "avg_amount_daily",
    ]
    assert all(check["passed"] for check in orders["checks"])
    tests = {column["name"]: column["tests"] for column in orders["columns"]}
    assert sorted(tests["order_id"]) == ["not_null", "unique"] and tests["status"] == []


def test_table_that_was_never_built(client, conn):
    conn.execute("DROP TABLE mart.dim_date CASCADE")
    conn.commit()
    try:
        table = next(t for t in client.get("/api/tables").json() if t["name"] == "mart.dim_date")
        assert table["rows"] is None
        assert [c["type"] for c in table["columns"]] == [None] * 5
    finally:
        build()


def test_catalog_needs_dbt_to_have_run(client, monkeypatch, tmp_path):
    monkeypatch.setattr(get_settings(), "dbt_dir", tmp_path)
    response = client.get("/api/tables")
    assert response.status_code == 503
    assert response.json()["error"]["code"] == "manifest_missing"
