import threading
import time

import pytest
from fastapi.testclient import TestClient
from psycopg.types.json import Jsonb

from datasteward.api import main
from datasteward.api.main import app
from datasteward.config import get_settings
from datasteward.db import connect
from datasteward.dbt_runner import build
from datasteward.faults.inject import prepare_scenario
from datasteward.faults.scenarios import get_scenario


@pytest.fixture(scope="module")
def client(test_database):
    build()
    return TestClient(app)


@pytest.fixture
def investigation_id(conn):
    conn.execute("INSERT INTO ops.incident (business_date, title) VALUES ('2026-10-01', 'x')")
    row = conn.execute(
        "INSERT INTO ops.investigation (incident_id, status, model, prompt_version)"
        " VALUES (1, 'running', 'm', 'v') RETURNING investigation_id"
    ).fetchone()
    conn.commit()
    return row["investigation_id"]


def add_step(investigation_id, step_no):
    with connect() as conn:
        conn.execute(
            "INSERT INTO ops.agent_step (investigation_id, step_no, tool_name, tool_result)"
            " VALUES (%s, %s, 'run_sql', %s)",
            (investigation_id, step_no, Jsonb({"text": "xuống\ndòng"})),
        )


def set_status(investigation_id, status):
    with connect() as conn:
        conn.execute(
            "UPDATE ops.investigation SET status = %s WHERE investigation_id = %s",
            (status, investigation_id),
        )


def parse_events(text):
    events = []
    for block in text.strip().split("\n\n"):
        fields = dict(line.split(": ", 1) for line in block.split("\n") if not line.startswith(":"))
        if fields:
            events.append((fields["event"], fields.get("id")))
    return events


def test_steps_are_streamed_while_running(client, investigation_id, monkeypatch):
    monkeypatch.setattr(main, "POLL_SECONDS", 0.05)
    monkeypatch.setattr(main, "PING_SECONDS", 0.1)
    add_step(investigation_id, 1)

    def agent():
        time.sleep(0.5)
        add_step(investigation_id, 2)
        set_status(investigation_id, "done")

    worker = threading.Thread(target=agent)
    worker.start()
    response = client.get(f"/api/investigations/{investigation_id}/events")
    worker.join()
    assert response.headers["content-type"].startswith("text/event-stream")
    assert ": ping" in response.text
    assert parse_events(response.text) == [("step", "1"), ("step", "2"), ("done", None)]


def test_reconnect_continues_after_last_event(client, investigation_id):
    for step_no in (1, 2, 3):
        add_step(investigation_id, step_no)
    set_status(investigation_id, "failed")
    url = f"/api/investigations/{investigation_id}/events"
    response = client.get(url, headers={"Last-Event-ID": "2"})
    assert parse_events(response.text) == [("step", "3"), ("failed", None)]


def test_events_of_unknown_investigation(client, conn):
    assert client.get("/api/investigations/999/events").status_code == 404


def test_lineage_marks_failing_tables(client, conn, tmp_path):
    body = client.get("/api/lineage").json()
    assert body["business_date"] is None
    assert len(body["nodes"]) == 19
    assert all(node["failing_checks"] == [] for node in body["nodes"])
    assert {"source": "raw.orders", "target": "staging.stg_orders"} in body["edges"]

    incident_id = prepare_scenario(conn, get_scenario("s01"), tmp_path, build_models=False)
    body = client.get("/api/lineage").json()
    assert body["business_date"] == "2026-10-16"
    failing = {n["name"]: n["failing_checks"] for n in body["nodes"] if n["failing_checks"]}
    assert set(failing) == {"raw.orders", "staging.stg_orders"}
    assert failing["raw.orders"][0]["incident_id"] == incident_id

    # Lỗi ở đơn hàng kéo theo doanh thu, nhưng không đụng tới thanh toán và danh mục khách.
    affected = {n["name"]: n["affected_by"] for n in body["nodes"] if n["affected_by"]}
    assert affected == {
        "staging.stg_orders": ["raw.orders"],
        "mart.dim_date": ["staging.stg_orders", "raw.orders"],
        "mart.fct_order_line": ["staging.stg_orders", "raw.orders"],
        "mart.agg_daily_revenue": ["staging.stg_orders", "raw.orders"],
        "mart.agg_daily_sales": ["staging.stg_orders", "raw.orders"],
    }
    detail = client.get(f"/api/incidents/{incident_id}").json()
    assert detail["affected_tables"] == [n for n in affected if n.startswith("mart.")]


def test_lineage_without_manifest(client, conn, tmp_path, monkeypatch):
    incident_id = prepare_scenario(conn, get_scenario("s01"), tmp_path, build_models=False)
    monkeypatch.setattr(get_settings(), "dbt_dir", tmp_path)
    assert client.get(f"/api/incidents/{incident_id}").json()["affected_tables"] == []
    response = client.get("/api/lineage")
    assert response.status_code == 503
    assert response.json()["error"]["code"] == "manifest_missing"
