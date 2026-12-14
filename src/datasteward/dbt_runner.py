"""Gọi dbt bằng tiến trình con, dùng cùng database với ứng dụng."""

import os
import subprocess
import sys

from psycopg.conninfo import conninfo_to_dict

from datasteward.config import get_settings


class DbtError(Exception):
    pass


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
    result = subprocess.run(
        [sys.executable, "-m", "dbt.cli.main", *args]
        + ["--project-dir", folder, "--profiles-dir", folder],
        cwd=folder,
        env=env,
        capture_output=True,
        encoding="utf-8",
    )
    if result.returncode != 0:
        raise DbtError(f"dbt {args[0]} thất bại:\n{result.stdout}\n{result.stderr}")
    return result.stdout


def build() -> str:
    """Build staging, mart và chạy dbt test. Test không đạt chỉ là cảnh báo."""
    return run_dbt("build")
