"""Lấy file từ nơi hệ thống bán hàng để file (`source_dir`) về thư mục chờ nạp (`incoming_dir`).

Hai thư mục tách nhau vì chúng trả lời hai câu hỏi khác nhau: nguồn đang có gì, và pipeline đã nhận
được gì. File hỏng trên đường đi thì hai bên lệch nhau, lấy lại là xong.
"""

import hashlib
from datetime import date
from pathlib import Path
from typing import Any

from datasteward.config import get_settings
from datasteward.db import DictConnection
from datasteward.generator.sales import TABLES
from datasteward.ingestion.loader import BrokenFileError, parse_csv


def file_path(root: Path, day: date, table: str) -> Path:
    if table not in TABLES:
        raise ValueError(f"Bảng không hợp lệ: {table}")
    return root / day.isoformat() / f"{table}.csv"


def has_files(day: date) -> bool:
    """Ngày này có ít nhất một file, ở nguồn hoặc đã nhận về."""
    settings = get_settings()
    return any(
        file_path(root, day, table).exists()
        for root in (settings.source_dir, settings.incoming_dir)
        for table in TABLES
    )


def fetch_day(day: date, *, replace: bool = False) -> list[str]:
    """Chép về các file mà nguồn có bản mới hơn. Trả về tên các file đã thay.

    So theo giờ ghi file, nên file người dùng tự tải lên không bị bản cũ hơn ở nguồn đè mất.
    `replace`: cứ khác bản ở nguồn là lấy lại, dùng khi file đã nhận bị hỏng trên đường đi.
    """
    settings = get_settings()
    changed = []
    for table in TABLES:
        source = file_path(settings.source_dir, day, table)
        received = file_path(settings.incoming_dir, day, table)
        if not source.exists():
            continue
        is_newer = not received.exists() or source.stat().st_mtime > received.stat().st_mtime
        if (is_newer or replace) and save_file(day, table, source.read_bytes()):
            changed.append(f"{day.isoformat()}/{table}.csv")
    return changed


def save_file(day: date, table: str, content: bytes) -> bool:
    """Đặt file vào thư mục chờ nạp, bản cũ được cất đi chứ không mất. False nếu giống hệt."""
    settings = get_settings()
    received = file_path(settings.incoming_dir, day, table)
    if received.exists():
        old = received.read_bytes()
        if old == content:
            return False
        # Tên có kèm mã của nội dung, cùng cách tính với ops.load_history.checksum.
        version = hashlib.sha256(old).hexdigest()[:12]
        archived = file_path(settings.archive_dir, day, table).with_suffix(f".{version}.csv")
        archived.parent.mkdir(parents=True, exist_ok=True)
        archived.write_bytes(old)
    received.parent.mkdir(parents=True, exist_ok=True)
    # Ghi ra file tạm rồi đổi tên, để pipeline không đọc phải file mới ghi được một nửa.
    partial = received.with_suffix(".part")
    partial.write_bytes(content)
    partial.replace(received)
    return True


def compare_day(conn: DictConnection, day: date) -> list[dict[str, Any]]:
    """Năm file của một ngày: nguồn có gì, pipeline đã nhận gì, và đang nằm trong raw mấy bản."""
    rows = conn.execute(
        """SELECT source_table, checksum, status, error FROM ops.load_history
           WHERE business_date = %s ORDER BY load_id""",
        (day,),
    ).fetchall()
    files = []
    for table in TABLES:
        source = _read(file_path(get_settings().source_dir, day, table))
        received = _read(file_path(get_settings().incoming_dir, day, table))
        checksum = None if received is None else hashlib.sha256(received).hexdigest()
        history = [row for row in rows if row["source_table"] == table]
        loaded = [row["checksum"] for row in history if row["status"] == "success"]
        is_loaded = checksum in loaded
        # Chạy lại một file đã bị từ chối thì vẫn bị từ chối, nên phải nói ra lý do lần trước.
        errors = [row["error"] for row in history if row["checksum"] == checksum and row["error"]]
        files.append(
            {
                "table": table,
                "source_rows": _count_rows(source),
                "received_rows": _count_rows(received),
                "in_source": source is not None,
                "received": received is not None,
                "same_as_source": received is not None and received == source,
                "loads": len(loaded),
                "is_loaded": is_loaded,
                "load_error": errors[-1] if errors and not is_loaded else None,
            }
        )
    return files


def _read(path: Path) -> bytes | None:
    return path.read_bytes() if path.exists() else None


def _count_rows(content: bytes | None) -> int | None:
    """None: không có file, hoặc file không đọc được thành bảng."""
    if content is None:
        return None
    try:
        return len(parse_csv(content)[1])
    except BrokenFileError:
        return None
