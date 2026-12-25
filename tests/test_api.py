import json
from datetime import date

import pytest
from fastapi.testclient import TestClient
from psycopg.types.json import Jsonb

from datasteward.api.main import app, fail_interrupted_investigations
from datasteward.cli import export_openapi
from datasteward.config import PROJECT_ROOT, get_settings
from datasteward.dbt_runner import build
from datasteward.faults.inject import prepare_scenario
from datasteward.faults.scenarios import get_scenario

# Điều tra, duyệt và đóng sự cố đều cần đăng nhập. Phần đăng nhập có test riêng ở test_auth.py.
pytestmark = pytest.mark.usefixtures("signed_in_as")


@pytest.fixture(scope="module")
def client(test_database):
    build()
    # TestClient chạy tác vụ nền xong rồi mới trả response, nên test không cần chờ.
    with TestClient(app, raise_server_exceptions=False) as test_client:
        yield test_client


@pytest.fixture
def incident_id(conn, tmp_path):
    return prepare_scenario(conn, get_scenario("s01"), tmp_path, build_models=False)


def test_health():
    response = TestClient(app).get("/api/health")
    assert response.status_code == 200
    assert response.json() == {"status": "ok", "replay_mode": False}


def add_incidents(conn, *rows):
    for day, status in rows:
        conn.execute(
            "INSERT INTO ops.incident (business_date, title, status) VALUES (%s, 'x', %s)",
            (date(2026, 10, day), status),
        )
    conn.commit()


def error_code(response):
    body = response.json()
    assert set(body) == {"error"} and set(body["error"]) == {"code", "message"}
    return body["error"]["code"]


def test_list_incidents_filters_and_paginates(client, conn):
    add_incidents(conn, (1, "open"), (2, "confirmed"), (3, "open"))
    body = client.get("/api/incidents").json()
    assert body["total"] == 3
    assert [i["business_date"] for i in body["items"]] == ["2026-10-03", "2026-10-02", "2026-10-01"]

    body = client.get("/api/incidents?status=open&limit=1&offset=1").json()
    assert body["total"] == 2 and body["items"][0]["business_date"] == "2026-10-01"
    assert client.get("/api/incidents?date=2026-10-02").json()["total"] == 1
    assert client.get("/api/incidents?date=2026-10-09").json() == {"items": [], "total": 0}


def test_errors_share_one_format(client, conn):
    assert error_code(client.get("/api/incidents?status=abc")) == "validation_error"
    assert error_code(client.get("/api/incidents/999")) == "not_found"
    assert error_code(client.get("/api/investigations/999")) == "not_found"
    assert error_code(client.get("/api/khong-co")) == "http_error"


def test_unexpected_error_hides_details(client, monkeypatch):
    def broken():
        raise RuntimeError("mật khẩu abc")

    monkeypatch.setattr("datasteward.api.main.connect", broken)
    response = client.get("/api/incidents")
    assert response.status_code == 500
    assert error_code(response) == "internal_error" and "abc" not in response.text


def test_investigate_then_review(client, conn, incident_id):
    detail = client.get(f"/api/incidents/{incident_id}").json()
    assert detail["status"] == "open" and detail["investigations"] == []
    assert {c["check_name"] for c in detail["checks"]} == {"unique_order_id", "row_count_daily"}

    response = client.post(f"/api/incidents/{incident_id}/investigations")
    assert response.status_code == 202
    investigation_id = response.json()["investigation_id"]

    body = client.get(f"/api/investigations/{investigation_id}").json()
    assert body["status"] == "done" and body["root_cause_type"] == "duplicate_load"
    assert body["model"] == "scripted-demo" and body["review"] is None
    assert [s["step_no"] for s in body["steps"]] == [1, 2, 3, 4]
    assert client.get(f"/api/incidents/{incident_id}").json()["status"] == "awaiting_review"

    url = f"/api/investigations/{investigation_id}/review"
    assert client.put(url, json={"verdict": "rejected", "note": "chưa đúng"}).status_code == 200
    assert client.get(f"/api/incidents/{incident_id}").json()["status"] == "rejected"
    assert client.put(url, json={"verdict": "confirmed"}).json()["verdict"] == "confirmed"
    detail = client.get(f"/api/incidents/{incident_id}").json()
    assert detail["status"] == "confirmed"
    assert detail["investigations"][0]["verdict"] == "confirmed"

    again = client.post(f"/api/incidents/{incident_id}/investigations")
    assert again.status_code == 409 and error_code(again) == "incident_confirmed"


def test_review_totals_count_each_model_apart(client, conn):
    assert client.get("/api/reviews/totals").json() == []
    add_incidents(conn, *[(number, "open") for number in range(1, 7)])
    # Lần đang chạy và lần thất bại chưa có kết luận nên không tính.
    runs = [("a", "done"), ("a", "done"), ("a", "done"), ("a", "running"), ("b", "done")]
    for number, (model, status) in enumerate(runs, start=1):
        conn.execute(
            "INSERT INTO ops.investigation"
            " (incident_id, status, model, prompt_version, root_cause_type, summary)"
            " VALUES (%s, %s, %s, 'v1', 'inconclusive', 'x')",
            (number, status, model),
        )
    for number, verdict in [(1, "confirmed"), (2, "rejected")]:
        conn.execute("INSERT INTO ops.review VALUES (%s, %s)", (number, verdict))
    conn.commit()
    b, a = client.get("/api/reviews/totals").json()
    assert (a["model"], a["concluded"], a["confirmed"], a["rejected"]) == ("a", 3, 1, 1)
    assert (b["model"], b["concluded"], b["confirmed"], b["rejected"]) == ("b", 1, 0, 0)


def test_similar_incidents_share_the_same_failed_checks(client, conn):
    add_incidents(conn, *[(day, "confirmed") for day in range(1, 7)])
    duplicate, missing = ("duplicate_load", "raw.orders"), ("missing_data", "raw.payments")
    unknown = ("inconclusive", None)
    # Mỗi dòng: luật không đạt, kết luận, người duyệt nói gì. Sự cố 1 là sự cố đang xem.
    rows = [
        (["a", "b"], duplicate, "rejected"),
        (["b", "a"], duplicate, "confirmed"),
        (["a", "b"], missing, "confirmed"),  # cùng cảnh báo, khác nguyên nhân
        (["a"], duplicate, "confirmed"),  # chỉ giống một phần
        (["a", "b"], duplicate, "rejected"),
        (["a", "b"], unknown, "confirmed"),  # biết là chưa kết luận được thì không giúp gì
    ]
    for number, (checks, (cause, table), verdict) in enumerate(rows, start=1):
        for name in checks:
            conn.execute(
                """WITH c AS (INSERT INTO ops.check_result
                       (run_id, business_date, check_name, table_name, passed)
                       VALUES (%s, '2026-10-01', %s, 'raw.orders', false) RETURNING check_id)
                   INSERT INTO ops.incident_check SELECT %s, check_id FROM c""",
                (f"r{number}", name, number),
            )
        conn.execute(
            """INSERT INTO ops.investigation
                   (incident_id, status, model, prompt_version, root_cause_type, root_cause_table)
               VALUES (%s, 'done', 'm', 'v1', %s, %s)""",
            (number, cause, table),
        )
        conn.execute("INSERT INTO ops.review VALUES (%s, %s)", (number, verdict))
    conn.commit()

    similar = client.get("/api/incidents/1").json()["similar"]
    assert [(row["incident_id"], row["root_cause_type"]) for row in similar] == [
        (3, "missing_data"),
        (2, "duplicate_load"),
    ]
    assert client.get("/api/incidents/4").json()["similar"] == []


def test_rejected_incident_can_be_investigated_again(client, incident_id):
    first = client.post(f"/api/incidents/{incident_id}/investigations").json()["investigation_id"]
    client.put(f"/api/investigations/{first}/review", json={"verdict": "rejected"})
    second = client.post(f"/api/incidents/{incident_id}/investigations")
    assert second.status_code == 202

    # Duyệt lại lần cũ không được ghi đè trạng thái của lần mới nhất.
    client.put(f"/api/investigations/{first}/review", json={"verdict": "confirmed"})
    assert client.get(f"/api/incidents/{incident_id}").json()["status"] == "awaiting_review"


def test_close_an_incident_by_hand(client, conn):
    add_incidents(conn, (1, "rejected"))
    url = "/api/incidents/1/resolution"
    for body in ({}, {"note": ""}, {"note": "   "}):
        assert client.put(url, json=body).status_code == 422
    assert client.get("/api/incidents/1").json()["status"] == "rejected"

    response = client.put(url, json={"note": "  xả kho, doanh số thật "})
    assert response.status_code == 200
    body = client.get("/api/incidents/1").json()
    assert (body["status"], body["resolution_note"]) == ("resolved", "xả kho, doanh số thật")
    assert body["resolved_at"] == response.json()["resolved_at"] is not None

    again = client.put(url, json={"note": "lần hai"})
    assert again.status_code == 409 and error_code(again) == "incident_resolved"
    start = client.post("/api/incidents/1/investigations")
    assert start.status_code == 409 and error_code(start) == "incident_resolved"
    assert error_code(client.put("/api/incidents/99/resolution", json={"note": "x"})) == "not_found"


@pytest.mark.parametrize("status", ["resolved", "open"])
def test_late_review_does_not_change_the_incident(client, conn, incident_id, status):
    """Dữ liệu đã sửa hoặc đã đổi: vẫn ghi được ý kiến, nhưng trạng thái sự cố giữ nguyên."""
    started = client.post(f"/api/incidents/{incident_id}/investigations").json()
    conn.execute(
        "UPDATE ops.incident SET status = %s,"
        " resolved_at = CASE WHEN %s = 'resolved' THEN now() END",
        (status, status),
    )
    conn.commit()
    url = f"/api/investigations/{started['investigation_id']}/review"
    assert client.put(url, json={"verdict": "confirmed"}).json()["verdict"] == "confirmed"
    assert client.get(f"/api/incidents/{incident_id}").json()["status"] == status


def running_investigation(conn, incident_id):
    row = conn.execute(
        "INSERT INTO ops.investigation (incident_id, status, model, prompt_version)"
        " VALUES (%s, 'running', 'm', 'v') RETURNING investigation_id",
        (incident_id,),
    ).fetchone()
    conn.execute("UPDATE ops.incident SET status = 'investigating'")
    conn.commit()
    return row["investigation_id"]


def test_conflicts_while_running(client, conn):
    add_incidents(conn, (1, "open"))
    investigation_id = running_investigation(conn, 1)
    response = client.post("/api/incidents/1/investigations")
    assert response.status_code == 409 and error_code(response) == "already_running"
    response = client.put(
        f"/api/investigations/{investigation_id}/review", json={"verdict": "confirmed"}
    )
    assert response.status_code == 409 and error_code(response) == "not_finished"
    response = client.put("/api/incidents/1/resolution", json={"note": "x"})
    assert response.status_code == 409 and error_code(response) == "already_running"


def test_restart_closes_interrupted_investigations(client, conn):
    add_incidents(conn, (1, "open"))
    investigation_id = running_investigation(conn, 1)
    fail_interrupted_investigations()
    assert client.get(f"/api/investigations/{investigation_id}").json()["status"] == "failed"
    assert client.get("/api/incidents/1").json()["status"] == "open"


def test_missing_key_is_reported_before_starting(client, conn, monkeypatch):
    add_incidents(conn, (1, "open"))
    monkeypatch.setattr(get_settings(), "llm_provider", "anthropic")
    response = client.post("/api/incidents/1/investigations")
    assert response.status_code == 503 and error_code(response) == "llm_not_configured"
    assert client.get("/api/incidents/1").json()["status"] == "open"


def test_review_rejects_bad_body(client, conn):
    add_incidents(conn, (1, "open"))
    response = client.put("/api/investigations/1/review", json={"verdict": "maybe"})
    assert response.status_code == 422


def test_missing_optional_details_are_accepted(client, conn):
    add_incidents(conn, (1, "open"))
    conn.execute(
        "INSERT INTO ops.check_result (run_id, business_date, check_name, table_name, passed,"
        " details) VALUES ('r', '2026-10-01', 'c', 't', false, %s)",
        (Jsonb({"a": [1]}),),
    )
    conn.execute("INSERT INTO ops.incident_check VALUES (1, 1)")
    conn.commit()
    check = client.get("/api/incidents/1").json()["checks"][0]
    assert check["observed_value"] is None and check["expected"] is None


def test_committed_openapi_is_up_to_date():
    """Type của web sinh từ file này. Nếu lỗi: chạy `npm --prefix web run api`."""
    committed = (PROJECT_ROOT / "web" / "openapi.json").read_text(encoding="utf-8")
    assert json.loads(committed) == json.loads(export_openapi())
