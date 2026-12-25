"""Test chạy trên database riêng `<tên>_test`, không đụng dữ liệu đang dùng."""

import hashlib
import json
import os
import shutil
import tempfile
import threading
from http.server import BaseHTTPRequestHandler, HTTPServer
from pathlib import Path
from urllib.parse import parse_qsl, urlsplit, urlunsplit

import psycopg
import pytest
from psycopg import sql

from datasteward.config import PROJECT_ROOT, Settings, get_settings


def _with_database(url: str, database: str) -> str:
    return urlunsplit(urlsplit(url)._replace(path=f"/{database}"))


# Chạy khi pytest nạp conftest, trước khi bất kỳ test nào gọi get_settings().
_base = Settings()
# TEST_DB_SUFFIX cho phép chạy nhiều phần của bộ test cùng lúc, mỗi phần một database.
_test_db = (
    urlsplit(_base.database_url).path.lstrip("/") + "_test" + os.environ.get("TEST_DB_SUFFIX", "")
)
_admin_url = _base.database_url
os.environ["DATABASE_URL"] = _with_database(_base.database_url, _test_db)
os.environ["AGENT_DATABASE_URL"] = _with_database(_base.agent_database_url, _test_db)
# Không để .env của máy làm test gọi LLM thật.
os.environ["LLM_PROVIDER"] = "scripted"
os.environ["LLM_MODEL"] = ""
os.environ["LLM_API_KEY"] = ""
os.environ["LLM_BASE_URL"] = ""
os.environ["LLM_REASONING_EFFORT"] = ""
os.environ["SCRIPTED_DELAY_SECONDS"] = "0"
os.environ["REPLAY_MODE"] = "false"
# Cũng không để test gửi tin tới webhook thật.
os.environ["ALERT_WEBHOOK_URL"] = ""
os.environ["WEB_URL"] = "http://localhost:18080"
# Và không gửi thư thật hay gọi Google thật.
for name in ("SMTP_HOST", "SMTP_USER", "SMTP_PASSWORD", "MAIL_FROM"):
    os.environ[name] = ""
os.environ["GOOGLE_CLIENT_ID"] = os.environ["GOOGLE_CLIENT_SECRET"] = ""
# Mọi file test ghi ra đều nằm ở thư mục tạm, không lẫn với data/ của máy.
_folder = tempfile.TemporaryDirectory(prefix="datasteward-test-")
for name in ("source", "incoming", "archive"):
    os.environ[f"{name.upper()}_DIR"] = str(Path(_folder.name) / name)
os.environ["AGENT_MAX_STEPS"] = "10"
os.environ["AGENT_MAX_TOKENS"] = "100000"
get_settings.cache_clear()


@pytest.fixture(scope="session", autouse=True)
def test_database():
    """Tạo lại database test từ đúng file SQL dùng cho môi trường thật."""
    name = sql.Identifier(_test_db)
    with psycopg.connect(_admin_url, autocommit=True) as conn:
        conn.execute(sql.SQL("DROP DATABASE IF EXISTS {} WITH (FORCE)").format(name))
        conn.execute(sql.SQL("CREATE DATABASE {}").format(name))
    with psycopg.connect(get_settings().database_url, autocommit=True) as conn:
        for file_name in ("001_init.sql", "002_auth.sql", "003_pipeline.sql"):
            conn.execute((PROJECT_ROOT / "sql" / file_name).read_text(encoding="utf-8"))
    yield


@pytest.fixture
def conn():
    """Kết nối tới database test đã được dọn sạch, cùng ba thư mục file cũng trống."""
    from datasteward.db import connect

    for folder in Path(_folder.name).iterdir():
        shutil.rmtree(folder)
    with connect() as connection:
        connection.execute(
            "TRUNCATE ops.load_history, ops.incident, ops.check_result, ops.pipeline_run,"
            " eval.scenario, eval.run, auth.account, auth.email_code, auth.attempt"
            " RESTART IDENTITY CASCADE"
        )
        # Build theo khoảng ngày giữ nguyên các ngày khác, nên dòng của test trước cũng phải dọn.
        for table in ("mart.fct_order_line", "mart.fct_payment", "mart.agg_daily_sales"):
            found = connection.execute("SELECT to_regclass(%s) AS name", (table,)).fetchone()
            if found["name"]:
                connection.execute(f"TRUNCATE {table}")
        connection.commit()
        yield connection


@pytest.fixture
def signed_in_as(conn, client):
    """`client` của file test đang chạy đã đăng nhập sẵn bằng tài khoản này."""
    account = conn.execute(
        """INSERT INTO auth.account (email, full_name, password_hash)
           VALUES ('an@mail.test', 'Lê Thu An', 'x') RETURNING *"""
    ).fetchone()
    conn.execute(
        """INSERT INTO auth.session (account_id, token_hash, expires_at)
           VALUES (%s, %s, now() + interval '1 day')""",
        (account["account_id"], hashlib.sha256(b"token").hexdigest()),
    )
    conn.commit()
    client.cookies.set("datasteward_session", "token")
    yield account
    client.cookies.clear()


@pytest.fixture
def server():
    """Máy chủ trả lần lượt các JSON trong `replies` và giữ lại request nhận được."""

    class Handler(BaseHTTPRequestHandler):
        def do_POST(self):
            body = self.rfile.read(int(self.headers["Content-Length"]))
            is_form = self.headers["Content-Type"] == "application/x-www-form-urlencoded"
            httpd.requests.append(dict(parse_qsl(body.decode())) if is_form else json.loads(body))
            status, reply = httpd.replies.pop(0)
            content = json.dumps(reply).encode()
            self.send_response(status)
            self.send_header("Content-Type", "application/json")
            self.send_header("Content-Length", str(len(content)))
            self.end_headers()
            self.wfile.write(content)

        def log_message(self, *args):
            pass

    httpd = HTTPServer(("127.0.0.1", 0), Handler)
    httpd.requests, httpd.replies = [], []
    httpd.url = f"http://127.0.0.1:{httpd.server_port}"
    threading.Thread(target=httpd.serve_forever, daemon=True).start()
    yield httpd
    httpd.shutdown()
