from fastapi.testclient import TestClient

from datasteward.api.main import app


def test_health():
    response = TestClient(app).get("/api/health")
    assert response.status_code == 200
    assert response.json() == {"status": "ok", "replay_mode": False}
