"""Gọi dbt bằng tiến trình con, dùng cùng database với ứng dụng."""

import json
import os
import re
import subprocess
import sys
from dataclasses import dataclass
from datetime import date

from psycopg.conninfo import conninfo_to_dict

from datasteward.config import get_settings


class DbtError(Exception):
    pass


@dataclass
class BuildResult:
    output: str
    models: int  # số bảng và view đã dựng
    warnings: int  # số dbt test không đạt


def run_dbt(*args: str) -> str:
    """Chạy `dbt <args>` và trả về output. Ném DbtError nếu dbt thất bại."""
    settings = get_settings()
    db = conninfo_to_dict(settings.database_url)
    env = os.environ | {
        "DBT_HOST": str(db["host"]),
        "DBT_PORT": str(db.get("port", 5432)),
        "DBT_USER": str(db["user"]),
        "DBT_PASSWORD": str(db.get("password", "")),
        "DBT_DBNAME": str(db["dbname"]),
        "PYTHONUTF8": "1",
    }
    folder = str(settings.dbt_dir)
    # Bỏ qua lời nhắc của Python về cách gọi `-m`, nó không nói gì về dbt.
    python = [sys.executable, "-W", "ignore::RuntimeWarning:runpy", "-m"]
    result = subprocess.run(
        [*python, "dbt.cli.main", "--no-use-colors", *args]
        + ["--project-dir", folder, "--profiles-dir", folder],
        cwd=folder,
        env=env,
        capture_output=True,
        encoding="utf-8",
    )
    if result.returncode != 0:
        raise DbtError(f"dbt {args[0]} thất bại\n{_find_errors(result.stdout + result.stderr)}")
    return result.stdout


def _find_errors(output: str) -> str:
    """Chỉ giữ phần dbt nói về lỗi, vì phần này được đọc trên web và trong thư báo.

    dbt in một dòng cho mỗi bảng đã chạy, rồi mới kể các lỗi sau chữ "Completed with". Hỏng từ trước
    đó, ví dụ không vào được database, thì không có chữ này và output vốn đã ngắn.
    """
    text = re.sub(r"^\d\d:\d\d:\d\d +", "", output, flags=re.MULTILINE)
    return text[max(text.find("Completed with"), 0) :].strip()


def build(start: date | None = None, end: date | None = None) -> BuildResult:
    """Build staging, mart và chạy dbt test. Test không đạt chỉ là cảnh báo.

    Không truyền ngày: tính lại toàn bộ, luôn đúng. Có khoảng ngày: bảng fact chỉ tính lại các ngày
    đó, nên người gọi phải truyền đủ những ngày vừa nạp.
    """
    if start is None or end is None:
        output = run_dbt("build", "--full-refresh")
    else:
        days = {"start_date": start.isoformat(), "end_date": end.isoformat()}
        output = run_dbt("build", "--vars", json.dumps(days))
    report = get_settings().dbt_dir / "target" / "run_results.json"
    results = json.loads(report.read_text(encoding="utf-8"))["results"]
    return BuildResult(
        output,
        models=sum(result["unique_id"].startswith("model.") for result in results),
        warnings=sum(result["status"] == "warn" for result in results),
    )
