"""Hai loại kết nối database: của ứng dụng và của agent (chỉ đọc)."""

from typing import Any

import psycopg
from psycopg.rows import dict_row

from datasteward.config import get_settings

DictConnection = psycopg.Connection[dict[str, Any]]


def connect() -> DictConnection:
    """Kết nối của pipeline và API. Dùng `with connect() as conn:` để tự commit và đóng."""
    return psycopg.connect(get_settings().database_url, row_factory=dict_row)


def connect_agent() -> DictConnection:
    """Kết nối chỉ đọc cho công cụ của agent.

    Giới hạn đã đặt cho user trong docker/002_agent_user.sh; đặt lại ở đây để vẫn đúng
    khi ai đó tạo user bằng cách khác.
    """
    return psycopg.connect(
        get_settings().agent_database_url,
        row_factory=dict_row,
        options="-c default_transaction_read_only=on -c statement_timeout=10s",
    )
