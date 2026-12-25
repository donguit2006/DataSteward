"""Các luật kiểm tra chất lượng.

Mỗi luật chỉ xét dữ liệu thuộc `business_date` đang kiểm tra. Nhờ vậy lỗi của hôm qua
không làm hôm nay bị báo lại, và chạy lại một ngày cũ cho đúng kết quả của ngày đó.

Một dòng thuộc ngày nào được xác định bằng ngày của lần nạp (`ops.load_history`), không phải
bằng cột ngày trong dữ liệu, vì chính cột đó có thể bị lỗi.
"""

import re
import tomllib
from dataclasses import dataclass, field
from datetime import date
from functools import lru_cache
from pathlib import Path
from statistics import median
from typing import Any

from psycopg import sql

from datasteward.db import DictConnection
from datasteward.generator.sales import TABLES


@dataclass
class CheckOutcome:
    check_name: str
    table_name: str
    passed: bool
    observed_value: float | None
    expected: str
    details: dict[str, Any] = field(default_factory=dict)


@lru_cache
def rules_config() -> dict[str, Any]:
    return tomllib.loads((Path(__file__).parent / "rules.toml").read_text(encoding="utf-8"))


def file_loaded(conn: DictConnection, day: date) -> list[CheckOutcome]:
    """Lần nạp gần nhất của mỗi file phải thành công, hoặc là file đã nạp rồi.

    Chỉ hỏi "ngày này có dữ liệu chưa" thì bỏ sót bản sửa bị hỏng: bản cũ vẫn nằm trong raw nên các
    luật khác đều đạt, trong khi nguồn gửi bản mới chính vì bản cũ sai.
    """
    rows = conn.execute(
        """SELECT DISTINCT ON (source_table) source_table, status, error,
                  bool_or(status = 'success') OVER (PARTITION BY source_table) AS has_data
           FROM ops.load_history WHERE business_date = %s
           ORDER BY source_table, load_id DESC""",
        (day,),
    ).fetchall()
    latest = {row["source_table"]: row for row in rows}
    outcomes = []
    for table in TABLES:
        load = latest.get(table)
        details = {}
        if load is None:
            details = {"reason": "chưa nạp lần nào", "old_version_in_use": False}
        elif load["status"] == "failed" or load["error"]:
            details = {
                "reason": load["error"] or "không rõ lý do",
                "old_version_in_use": load["has_data"],
            }
        outcomes.append(
            CheckOutcome(
                "file_loaded",
                f"raw.{table}",
                not details,
                0 if details else 1,
                "file gửi gần nhất nạp được",
                details,
            )
        )
    return outcomes


def unique_order_id(conn: DictConnection, day: date) -> list[CheckOutcome]:
    # Đếm trong toàn bảng: đơn của hôm nay trùng với đơn cũ cũng là lỗi.
    duplicates = conn.execute(
        """SELECT order_id, count(*) AS copies
           FROM staging.stg_orders
           WHERE order_id IN (
               SELECT order_id FROM staging.stg_orders
               JOIN ops.load_history USING (load_id) WHERE business_date = %s)
           GROUP BY order_id HAVING count(*) > 1 ORDER BY order_id""",
        (day,),
    ).fetchall()
    return [
        CheckOutcome(
            "unique_order_id",
            "staging.stg_orders",
            not duplicates,
            len(duplicates),
            "0 order_id bị trùng",
            {"sample": duplicates[:5]} if duplicates else {},
        )
    ]


def not_null_keys(conn: DictConnection, day: date) -> list[CheckOutcome]:
    outcomes = []
    for table, columns in rules_config()["not_null_keys"].items():
        counts = sql.SQL(", ").join(
            sql.SQL("count(*) FILTER (WHERE {0} IS NULL) AS {0}").format(sql.Identifier(column))
            for column in columns
        )
        query = sql.SQL(
            "SELECT {} FROM staging.{} JOIN ops.load_history USING (load_id)"
            " WHERE business_date = %s"
        ).format(counts, sql.Identifier(table))
        nulls = {c: n for c, n in conn.execute(query, (day,)).fetchone().items() if n}
        outcomes.append(
            CheckOutcome(
                "not_null_keys",
                f"staging.{table}",
                not nulls,
                sum(nulls.values()),
                f"0 giá trị NULL ở {', '.join(columns)}",
                {"null_counts": nulls} if nulls else {},
            )
        )
    return outcomes


def fk_order_customer(conn: DictConnection, day: date) -> list[CheckOutcome]:
    orphans = conn.execute(
        """SELECT o.order_id, o.customer_id
           FROM staging.stg_orders o JOIN ops.load_history h USING (load_id)
           WHERE h.business_date = %s AND o.customer_id IS NOT NULL
             AND NOT EXISTS (SELECT 1 FROM staging.stg_customers c
                             WHERE c.customer_id = o.customer_id)
           ORDER BY o.order_id""",
        (day,),
    ).fetchall()
    return [
        CheckOutcome(
            "fk_order_customer",
            "staging.stg_orders",
            not orphans,
            len(orphans),
            "0 đơn có customer_id không tồn tại",
            {"sample": orphans[:5]} if orphans else {},
        )
    ]


# Các ngày gần nhất có dữ liệu, tính cả ngày đang xét. Hỏi nhật ký nạp trước thì PostgreSQL chỉ đọc
# dòng của vài ngày đó, không phải đọc cả lịch sử trong raw.
RECENT_DAYS = """
    SELECT DISTINCT business_date FROM ops.load_history
    WHERE source_table = %s AND status = 'success' AND row_count > 0 AND business_date <= %s
    ORDER BY business_date DESC LIMIT %s
"""


def row_count_daily(conn: DictConnection, day: date) -> list[CheckOutcome]:
    config = rules_config()["row_count_daily"]
    limit = config["max_deviation"]
    outcomes = []
    for table in config["tables"]:
        query = sql.SQL(
            """SELECT h.business_date, count(*) AS value
               FROM raw.{} JOIN ops.load_history h USING (load_id)
               WHERE h.business_date IN ({}) GROUP BY 1 ORDER BY 1 DESC"""
        ).format(sql.Identifier(table), sql.SQL(RECENT_DAYS))
        rows = conn.execute(query, (table, day, config["window_days"] + 1)).fetchall()
        today, history = _split_history(rows, day, config["window_days"])
        today = today or 0
        if len(history) < config["min_history_days"]:
            expected, passed, details = "chưa đủ lịch sử để so sánh", True, {}
        else:
            middle = median(history)
            low, high = middle * (1 - limit), middle * (1 + limit)
            expected = f"từ {low:.0f} đến {high:.0f} dòng"
            passed = low <= today <= high
            details = {"median": float(middle), "previous_days": [int(v) for v in history]}
        outcomes.append(
            CheckOutcome("row_count_daily", f"raw.{table}", passed, today, expected, details)
        )
    return outcomes


def avg_amount_daily(conn: DictConnection, day: date) -> list[CheckOutcome]:
    config = rules_config()["avg_amount_daily"]
    outcomes = []
    for table, column in config["columns"].items():
        query = sql.SQL(
            """SELECT h.business_date, avg({}) AS value
               FROM staging.{} JOIN ops.load_history h USING (load_id)
               WHERE h.business_date IN ({}) GROUP BY 1 ORDER BY 1 DESC"""
        ).format(sql.Identifier(column), sql.Identifier(table), sql.SQL(RECENT_DAYS))
        source_table = table.removeprefix("stg_")
        rows = conn.execute(query, (source_table, day, config["window_days"] + 1)).fetchall()
        today, history = _split_history(rows, day, config["window_days"])
        if len(history) < config["min_history_days"]:
            expected, passed, details = "chưa đủ lịch sử để so sánh", True, {}
        else:
            middle = float(median(history))
            low, high = middle * config["min_ratio"], middle * config["max_ratio"]
            expected = f"từ {low:.0f} đến {high:.0f} VND"
            # Không tính được trung bình (mọi giá trị NULL) thì không thể coi là đạt.
            passed = today is not None and low <= today <= high
            details = {"median": round(middle), "column": column}
        observed = None if today is None else round(float(today), 2)
        outcomes.append(
            CheckOutcome(
                "avg_amount_daily", f"staging.{table}", passed, observed, expected, details
            )
        )
    return outcomes


def schema_match(conn: DictConnection, day: date) -> list[CheckOutcome]:
    outcomes = []
    for table in TABLES:
        current = schema_of_latest_load(conn, table, "=", day)
        previous = schema_of_latest_load(conn, table, "<", day)
        observed, details = 0, {}
        if current is None:
            observed, details = None, {"reason": "không có lần nạp thành công trong ngày"}
        elif previous is not None:
            changes = compare_schemas(previous, current)
            observed = sum(len(columns) for columns in changes.values())
            details = changes if observed else {}
        outcomes.append(
            CheckOutcome(
                "schema_match",
                f"raw.{table}",
                observed == 0,
                observed,
                "cột và kiểu giống lần nạp trước",
                details,
            )
        )
    return outcomes


def compare_schemas(previous: dict[str, str], current: dict[str, str]) -> dict[str, list]:
    type_changed = []
    for column in current:
        before, after = previous.get(column), current[column]
        # "empty" nghĩa là chưa biết kiểu, không phải kiểu khác.
        if before is not None and before != after and "empty" not in (before, after):
            type_changed.append({"column": column, "from": before, "to": after})
    return {
        "added": [column for column in current if column not in previous],
        "removed": [column for column in previous if column not in current],
        "type_changed": type_changed,
    }


def schema_of_latest_load(
    conn: DictConnection, table: str, operator: str, day: date
) -> dict[str, str] | None:
    """Cột và kiểu ở lần nạp thành công mới nhất có business_date `=` hoặc `<` ngày đã cho."""
    query = sql.SQL(
        """SELECT load_id FROM ops.load_history
           WHERE source_table = %s AND status = 'success' AND business_date {} %s
           ORDER BY business_date DESC, load_id DESC LIMIT 1"""
    ).format(sql.SQL(operator))
    load = conn.execute(query, (table, day)).fetchone()
    if load is None:
        return None
    rows = conn.execute(
        "SELECT column_name, data_type FROM ops.schema_snapshot WHERE load_id = %s"
        " ORDER BY position",
        (load["load_id"],),
    )
    return {row["column_name"]: row["data_type"] for row in rows}


def allowed_range(expected: str | None) -> tuple[int, int] | None:
    """Khoảng cho phép ghi trong câu "từ 135 đến 315 dòng". None: luật này không so với khoảng.

    Đọc từ câu đã lưu chứ không tính lại từ rules.toml, vì ngưỡng có thể đã đổi sau lần kiểm tra đó.
    """
    found = re.match(r"từ (\d+) đến (\d+) ", expected or "")
    return (int(found[1]), int(found[2])) if found else None


def _split_history(rows: list[dict], day: date, window: int) -> tuple[Any, list]:
    """Tách giá trị của ngày đang xét khỏi các ngày trước, bỏ ngày không đo được."""
    today = next((row["value"] for row in rows if row["business_date"] == day), None)
    history = [r["value"] for r in rows if r["business_date"] < day and r["value"] is not None]
    return today, history[:window]


ALL_RULES = [
    file_loaded,
    schema_match,
    not_null_keys,
    unique_order_id,
    fk_order_customer,
    row_count_daily,
    avg_amount_daily,
]
