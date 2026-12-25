"""Các lần chạy trên web: xem lại, thay file rồi chạy lại một ngày để sự cố tự đóng."""

from datetime import date, timedelta

import pytest
from fastapi.testclient import TestClient

from datasteward.api.main import app
from datasteward.api.runs import MAX_FILE_BYTES
from datasteward.checks.runner import run_checks
from datasteward.config import get_settings
from datasteward.dbt_runner import BuildResult, build
from datasteward.generator.sales import TABLES, generate_days, write_day
from datasteward.ingestion.loader import load_day
from datasteward.ingestion.source import fetch_day, file_path
from datasteward.pipeline import record_step, start_run

START = date(2026, 10, 1)
DAY = {"start_date": "2026-10-01", "end_date": "2026-10-01"}
CSV = {"content-type": "text/csv"}


@pytest.fixture(scope="module")
def client(test_database):
    build()
    with TestClient(app, raise_server_exceptions=False) as test_client:
        yield test_client


@pytest.fixture(autouse=True)
def quick_build(monkeypatch):
    monkeypatch.setattr("datasteward.pipeline.build", lambda *days: BuildResult("", 14, 0))


@pytest.fixture
def broken_day(conn, signed_in_as):
    """Nguồn có file đúng, nhưng file đơn hàng pipeline nhận được thì đơn cuối bị lặp hai lần."""
    settings = get_settings()
    write_day(next(generate_days(42, START, 1)), settings.source_dir)
    fetch_day(START)
    path = file_path(settings.incoming_dir, START, "orders")
    lines = path.read_bytes().splitlines(keepends=True)
    path.write_bytes(b"".join([*lines, lines[-1]]))
    load_day(conn, settings.incoming_dir, START)
    incident_id = run_checks(conn, START).incident_id
    conn.commit()
    return incident_id


def error_code(response):
    return response.status_code, response.json()["error"]["code"]


def test_fetching_the_file_again_closes_the_incident(client, broken_day):
    files = {file["table"]: file for file in client.get("/api/files/2026-10-01").json()}
    assert list(files) == TABLES
    assert files["orders"]["received_rows"] == files["orders"]["source_rows"] + 1
    assert [name for name in TABLES if not files[name]["same_as_source"]] == ["orders"]

    response = client.post("/api/runs", json=DAY | {"refetch": True})
    assert response.status_code == 202
    run = client.get(f"/api/runs/{response.json()['run_id']}").json()
    assert (run["source"], run["status"], run["started_by"]) == ("web", "done", "Lê Thu An")
    assert run["planned_steps"] == ["ingest", "transform", "check"]
    assert [(step["step"], step["status"]) for step in run["steps"]] == [
        ("ingest", "done"),
        ("transform", "done"),
        ("check", "done"),
    ]
    assert run["steps"][2]["details"]["resolved_incidents"] == [
        {"incident_id": broken_day, "business_date": "2026-10-01"}
    ]
    assert [(load["source_table"], load["status"]) for load in run["loads"]] == [
        (table, "success" if table == "orders" else "skipped") for table in TABLES
    ]
    assert client.get(f"/api/incidents/{broken_day}").json()["status"] == "resolved"
    assert all(file["same_as_source"] for file in client.get("/api/files/2026-10-01").json())


def test_uploaded_file_is_loaded_by_the_next_run(client, broken_day):
    right = file_path(get_settings().source_dir, START, "orders").read_bytes()
    url = "/api/files/2026-10-01/orders"
    saved = client.put(url, content=right, headers=CSV).json()
    assert saved == {"table": "orders", "rows": right.count(b"\n") - 1, "changed": True}
    assert client.put(url, content=right, headers=CSV).json()["changed"] is False
    waiting = next(f for f in client.get("/api/files/2026-10-01").json() if f["table"] == "orders")
    assert waiting["same_as_source"] and not waiting["is_loaded"]

    client.post("/api/runs", json=DAY)
    assert client.get(f"/api/incidents/{broken_day}").json()["status"] == "resolved"


@pytest.mark.parametrize(
    ("table", "content", "problem"),
    [
        ("orders", b"a,b\n1\n", (422, "broken_file")),
        ("orders", b"", (422, "broken_file")),
        ("orders", b"order_id,customer_id\n1,2\n", (422, "missing_columns")),
        ("orders", b"x" * (MAX_FILE_BYTES + 1), (413, "file_too_large")),
        ("khac", b"a\n1\n", (422, "validation_error")),
        ("..%2F..%2F.env", b"a\n1\n", (404, "http_error")),
    ],
)
def test_bad_uploads_change_nothing(client, broken_day, table, content, problem):
    before = file_path(get_settings().incoming_dir, START, "orders").read_bytes()
    response = client.put(f"/api/files/2026-10-01/{table}", content=content, headers=CSV)
    assert error_code(response) == problem
    assert file_path(get_settings().incoming_dir, START, "orders").read_bytes() == before


def test_run_must_have_files_and_a_short_range(client, broken_day):
    def start(first, last):
        body = {"start_date": first, "end_date": last}
        return error_code(client.post("/api/runs", json=body))

    assert start("2026-10-01", "2026-10-02") == (404, "no_files")
    assert start("2026-10-02", "2026-10-01") == (422, "too_many_days")
    assert start("2026-10-01", "2026-11-01") == (422, "too_many_days")
    assert start("0001-01-01", "9999-12-31") == (422, "too_many_days")
    assert client.get("/api/runs").json() == {"items": [], "total": 0}


def test_only_one_run_at_a_time(client, broken_day, conn):
    run_id = start_run(conn, "dagster", START, START)
    conn.commit()
    with record_step(run_id, "ingest"):
        assert error_code(client.post("/api/runs", json=DAY)) == (409, "pipeline_busy")
        [run] = client.get("/api/runs").json()["items"]
        assert run["status"] == "running" and run["steps"][0]["finished_at"] is None

    # Tiến trình kia chết giữa bước sau: khóa tự mở, nên lần xem tới đã thấy nó hỏng.
    conn.execute("INSERT INTO ops.pipeline_step (run_id, step) VALUES (%s, 'check')", (run_id,))
    conn.commit()
    assert client.get(f"/api/runs/{run_id}").json()["status"] == "failed"
    assert client.post("/api/runs", json=DAY).status_code == 202


def test_runs_are_listed_newest_first(client, conn):
    for offset in range(3):
        day = START + timedelta(days=offset)
        start_run(conn, "command", day, day)
        conn.commit()  # now() là giờ bắt đầu transaction
    body = client.get("/api/runs?limit=2").json()
    assert body["total"] == 3
    assert [run["start_date"] for run in body["items"]] == ["2026-10-03", "2026-10-02"]
    assert error_code(client.get("/api/runs/khong-co")) == (404, "not_found")


def test_writing_needs_an_account(client, conn, monkeypatch):
    assert error_code(client.post("/api/runs", json=DAY)) == (401, "sign_in_required")
    upload = client.put("/api/files/2026-10-01/orders", content=b"x", headers=CSV)
    assert error_code(upload) == (401, "sign_in_required")
    monkeypatch.setattr(get_settings(), "replay_mode", True)
    assert error_code(client.post("/api/runs", json=DAY)) == (403, "replay_mode")
