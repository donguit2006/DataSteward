"""Agent chỉ được đọc đúng những gì tài liệu cho phép."""

import psycopg
import pytest
from psycopg import errors

from datasteward.config import get_settings
from datasteward.db import connect, connect_agent


@pytest.mark.parametrize(
    "table",
    ["raw.orders", "raw.customers", "ops.load_history", "ops.schema_snapshot", "ops.check_result"],
)
def test_agent_can_read(table):
    with connect_agent() as conn:
        conn.execute(f"SELECT * FROM {table} LIMIT 1")


@pytest.mark.parametrize(
    "table",
    ["eval.scenario", "eval.run", "eval.result", "ops.incident", "ops.investigation"]
    + ["ops.pipeline_run", "ops.pipeline_step"]
    + ["auth.account", "auth.session", "auth.email_code", "auth.attempt"],
)
def test_agent_cannot_read(table):
    with connect_agent() as conn, pytest.raises(errors.InsufficientPrivilege):
        conn.execute(f"SELECT * FROM {table} LIMIT 1")


INSERT = "INSERT INTO raw.orders VALUES (1, 1, '{}')"


def test_agent_cannot_write():
    with connect_agent() as conn, pytest.raises(errors.ReadOnlySqlTransaction):
        conn.execute(INSERT)


def test_agent_cannot_write_even_without_read_only_mode():
    """Tắt chế độ read only thì quyền của role vẫn chặn."""
    url = get_settings().agent_database_url
    with psycopg.connect(url, options="-c default_transaction_read_only=off") as conn:
        with pytest.raises(errors.InsufficientPrivilege):
            conn.execute(INSERT)


def test_agent_reads_tables_dbt_creates_later():
    """Quyền mặc định áp dụng cho bảng tạo sau, kể cả khi dbt xóa rồi tạo lại."""
    with connect() as conn:
        conn.execute("CREATE TABLE mart.tmp_permission AS SELECT 1 AS x")
    try:
        with connect_agent() as conn:
            assert conn.execute("SELECT x FROM mart.tmp_permission").fetchone() == {"x": 1}
    finally:
        with connect() as conn:
            conn.execute("DROP TABLE mart.tmp_permission")


def test_agent_statement_timeout():
    with connect_agent() as conn:
        assert conn.execute("SHOW statement_timeout").fetchone() == {"statement_timeout": "10s"}
