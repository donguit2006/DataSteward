"""Nạp CSV vào schema `raw` và ghi nhật ký vào `ops.load_history`.

Mỗi bảng, mỗi ngày chỉ có một file, nên cũng chỉ có một lần nạp còn hiệu lực. File đã sửa được nạp
lại thì thay hẳn lần nạp cũ: xóa dòng cũ và chèn dòng mới trong cùng một transaction.
"""

import csv
import hashlib
import io
import re
from dataclasses import dataclass
from datetime import date, datetime
from pathlib import Path

from psycopg import sql
from psycopg.types.json import Jsonb

from datasteward.db import DictConnection
from datasteward.generator.sales import TABLES


class BrokenFileError(Exception):
    """File không đọc được thành bảng. Thiếu cột hay thừa cột không phải file hỏng."""


@dataclass
class LoadResult:
    load_id: int
    source_table: str
    status: str  # success | skipped | failed
    row_count: int
    error: str | None = None
    replaced: int = 0  # số lần nạp cũ của ngày này đã bị thay


def load_day(
    conn: DictConnection,
    incoming_dir: Path,
    business_date: date,
    *,
    tables: list[str] | None = None,
    force: bool = False,
    run_id: str | None = None,
) -> list[LoadResult]:
    """Nạp các file của một ngày. Một file hỏng không cản các file còn lại."""
    return [
        load_file(conn, incoming_dir, table, business_date, force=force, run_id=run_id)
        for table in tables or TABLES
    ]


def load_file(
    conn: DictConnection,
    incoming_dir: Path,
    table: str,
    business_date: date,
    *,
    force: bool = False,
    run_id: str | None = None,
) -> LoadResult:
    """Nạp một file. `force` cố ý chèn thêm một bản nữa, để mô phỏng loader lỗi nạp trùng."""
    if table not in TABLES:
        raise ValueError(f"Bảng không hợp lệ: {table}")
    file_name = f"{business_date.isoformat()}/{table}.csv"

    def record(status: str, checksum: str, row_count: int = 0, error: str | None = None) -> int:
        return conn.execute(
            """INSERT INTO ops.load_history
                   (source_table, file_name, checksum, business_date, row_count, status, error,
                    dagster_run_id)
               VALUES (%s, %s, %s, %s, %s, %s, %s, %s) RETURNING load_id""",
            (table, file_name, checksum, business_date, row_count, status, error, run_id),
        ).fetchone()["load_id"]

    def not_loaded(status: str, checksum: str, error: str | None = None) -> LoadResult:
        """Ghi nhật ký cho một file không đưa dòng nào vào raw."""
        return LoadResult(record(status, checksum, error=error), table, status, 0, error)

    try:
        content = (incoming_dir / file_name).read_bytes()
    except FileNotFoundError:
        with conn.transaction():
            return not_loaded("failed", "", "không tìm thấy file")
    checksum = hashlib.sha256(content).hexdigest()

    # Một transaction cho mỗi file: hoặc có đủ dòng và nhật ký, hoặc không có gì.
    with conn.transaction():
        # Khóa theo bảng để hai tiến trình không cùng thấy "chưa nạp" rồi cùng nạp.
        conn.execute("SELECT pg_advisory_xact_lock(hashtext(%s))", (f"load:{table}",))
        # Hai file chỉ có dòng tiêu đề thì luôn giống nhau, đó không phải gửi nhầm file ngày khác.
        active = conn.execute(
            """SELECT load_id, business_date, checksum FROM ops.load_history
               WHERE source_table = %s AND status = 'success'
                 AND (business_date = %s OR (checksum = %s AND row_count > 0))""",
            (table, business_date, checksum),
        ).fetchall()
        same_day = [load for load in active if load["business_date"] == business_date]
        other_days = [load["business_date"] for load in active if load not in same_day]
        # Ngày này đã có đúng một bản và chính là file này thì bỏ qua. Nếu file bị nạp trùng
        # (hai bản) thì không bỏ qua, để lần nạp này thay cả hai.
        if not force and [load["checksum"] for load in same_day] == [checksum]:
            return not_loaded("skipped", checksum)
        if not force and other_days:
            reason = f"nội dung giống hệt file ngày {min(other_days):%d/%m/%Y}"
            return not_loaded("skipped", checksum, reason)

        try:
            columns, rows = parse_csv(content)
        except BrokenFileError as error:
            return not_loaded("failed", checksum, str(error))

        # Chỉ xóa sau khi đã đọc được file mới: file hỏng không làm mất dữ liệu đang có.
        replaced = [] if force else [load["load_id"] for load in same_day]
        if replaced:
            delete = sql.SQL("DELETE FROM raw.{} WHERE load_id = ANY(%s)")
            conn.execute(delete.format(sql.Identifier(table)), (replaced,))
            conn.execute(
                "UPDATE ops.load_history SET status = 'replaced' WHERE load_id = ANY(%s)",
                (replaced,),
            )

        load_id = record("success", checksum, len(rows))
        copy = sql.SQL("COPY raw.{} (load_id, row_num, data) FROM STDIN")
        with conn.cursor().copy(copy.format(sql.Identifier(table))) as stream:
            for row_num, row in enumerate(rows, start=1):
                stream.write_row((load_id, row_num, Jsonb(dict(zip(columns, row, strict=True)))))
        with conn.cursor() as cursor:
            cursor.executemany(
                "INSERT INTO ops.schema_snapshot VALUES (%s, %s, %s, %s)",
                [
                    (load_id, column, infer_type([row[i] for row in rows]), i + 1)
                    for i, column in enumerate(columns)
                ],
            )
    return LoadResult(load_id, table, "success", len(rows), replaced=len(replaced))


def parse_csv(content: bytes) -> tuple[list[str], list[list[str]]]:
    try:
        text = content.decode("utf-8-sig")
    except UnicodeDecodeError as error:
        raise BrokenFileError("file không phải UTF-8") from error
    if "\x00" in text:
        raise BrokenFileError("file chứa byte NUL")
    try:
        lines = [line for line in csv.reader(io.StringIO(text, newline=""), strict=True) if line]
    except csv.Error as error:
        raise BrokenFileError(f"CSV sai định dạng: {error}") from error
    if not lines:
        raise BrokenFileError("file rỗng, không có dòng tiêu đề")

    columns, rows = [name.strip() for name in lines[0]], lines[1:]
    if "" in columns or len(set(columns)) != len(columns):
        raise BrokenFileError("tên cột bị trống hoặc trùng")
    for number, row in enumerate(rows, start=1):
        if len(row) != len(columns):
            raise BrokenFileError(f"dòng dữ liệu {number} có {len(row)} ô, cần {len(columns)}")
    return columns, rows


def infer_type(values: list[str]) -> str:
    """Kiểu hẹp nhất đúng với mọi giá trị khác rỗng. Tên kiểu khớp CHECK ở schema_snapshot."""
    values = [value for value in values if value != ""]
    if not values:
        return "empty"
    # Số có số 0 ở đầu (007) là mã, không phải số.
    if all(re.fullmatch(r"-?(0|[1-9][0-9]*)", value) for value in values):
        return "integer"
    if all(re.fullmatch(r"-?(0|[1-9][0-9]*)(\.[0-9]+)?", value) for value in values):
        return "numeric"
    if all(_parses(value, "%Y-%m-%d") for value in values):
        return "date"
    if all(_parses(value, "%Y-%m-%d %H:%M:%S") for value in values):
        return "timestamp"
    return "text"


def _parses(value: str, pattern: str) -> bool:
    try:
        datetime.strptime(value, pattern)
    except ValueError:
        return False
    return True
