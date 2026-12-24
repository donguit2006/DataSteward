"""Đo thời gian build toàn bộ so với build theo khoảng ngày, trên một database tạm.

    uv run python benchmarks/run.py --days 365 --orders 2740

Script tạo database `<tên trong DATABASE_URL>_bench`, sinh dữ liệu, đo rồi xóa database đó.
Dữ liệu đang dùng không bị đụng tới.
"""

import argparse
import json
import time
from collections import defaultdict
from datetime import date, timedelta
from pathlib import Path
from statistics import median
from urllib.parse import urlsplit, urlunsplit

import psycopg
from psycopg import sql

from datasteward.checks.runner import run_checks
from datasteward.config import PROJECT_ROOT, get_settings
from datasteward.db import connect
from datasteward.dbt_runner import build

FIRST_DAY = date(2025, 1, 1)
TABLES = ("customers", "products", "orders", "order_items", "payments")


def seed(url: str, days: int, orders: int) -> int:
    """Tạo schema và dữ liệu. Trả về tổng số dòng trong raw."""
    total = 0
    with psycopg.connect(url, cursor_factory=psycopg.ClientCursor) as conn:
        conn.execute((PROJECT_ROOT / "sql/001_init.sql").read_text(encoding="utf-8"))
        conn.execute("SET work_mem = '256MB'")
        script = (Path(__file__).parent / "seed.sql").read_text(encoding="utf-8")
        conn.execute(script, {"days": days, "orders": orders})
        for table in TABLES:
            total += conn.execute(
                sql.SQL(
                    """INSERT INTO raw.{}
                       SELECT load_id, row_number() OVER (PARTITION BY load_id ORDER BY sort_key),
                              data
                       FROM rows_to_load r JOIN ops.load_history h
                         ON h.source_table = r.source_table AND h.business_date = r.day
                       WHERE r.source_table = %s ORDER BY load_id"""
                ).format(sql.Identifier(table)),
                (table,),
            ).rowcount
    with psycopg.connect(url, autocommit=True) as conn:
        conn.execute("VACUUM ANALYZE")
    return total


def time_build(dbt_dir: Path, *days: date) -> tuple[float, float]:
    """Giây chờ của cả lệnh, và phần dbt thực sự chạy model cùng test (không kể khởi động)."""
    get_settings().dbt_dir = dbt_dir
    start = time.perf_counter()
    build(*days)
    waited = time.perf_counter() - start
    results = json.loads((dbt_dir / "target/run_results.json").read_text(encoding="utf-8"))
    return waited, results["elapsed_time"]


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("--days", type=int, default=365)
    parser.add_argument("--orders", type=int, default=2740, help="số đơn mỗi ngày")
    parser.add_argument("--repeat", type=int, default=3, help="số vòng đo, kết quả lấy trung vị")
    parser.add_argument("--old-dbt", type=Path, help="thư mục dbt của bản cũ để so sánh")
    args = parser.parse_args()
    if args.days < 30 or not 1 <= args.orders <= 9999:
        parser.error("cần ít nhất 30 ngày, và từ 1 đến 9999 đơn mỗi ngày")

    settings = get_settings()
    admin_url = settings.database_url
    parts = urlsplit(admin_url)
    name = parts.path.lstrip("/") + "_bench"
    settings.database_url = urlunsplit(parts._replace(path=f"/{name}"))
    drop = sql.SQL("DROP DATABASE IF EXISTS {} WITH (FORCE)").format(sql.Identifier(name))
    with psycopg.connect(admin_url, autocommit=True) as conn:
        conn.execute(drop)
        conn.execute(sql.SQL("CREATE DATABASE {}").format(sql.Identifier(name)))
    try:
        rows = seed(settings.database_url, args.days, args.orders)
        print(f"{rows:,} dòng raw, {args.days} ngày", flush=True)

        last = FIRST_DAY + timedelta(days=args.days - 1)
        new_dbt = settings.dbt_dir
        cases = {
            "build toàn bộ": (new_dbt,),
            "build 1 ngày": (new_dbt, last, last),
            "build 30 ngày": (new_dbt, last - timedelta(days=29), last),
        }
        if args.old_dbt:
            # Đứng trước "build toàn bộ" của bản mới, vì bảng của bản cũ chưa có business_date.
            cases = {"bản cũ, build toàn bộ": (args.old_dbt,)} | cases
        times = defaultdict(list)
        # Đo xen kẽ từng vòng, để lúc máy bận không dồn hết vào một trường hợp.
        for _ in range(args.repeat):
            for label, case in cases.items():
                times[label].append(time_build(*case))
            with connect() as conn:
                start = time.perf_counter()
                run_checks(conn, last)
                elapsed = time.perf_counter() - start
            times["kiểm tra 1 ngày"].append((elapsed, elapsed))

        print("| Việc | Cả lệnh | Model và test | Các lần đo cả lệnh |")
        print("|---|---|---|---|")
        for label, runs in times.items():
            waited, worked = (median(column) for column in zip(*runs, strict=True))
            each = " / ".join(f"{run[0]:.1f}" for run in runs)
            print(f"| {label} | {waited:.1f} s | {worked:.1f} s | {each} |")
    finally:
        with psycopg.connect(admin_url, autocommit=True) as conn:
            conn.execute(drop)


if __name__ == "__main__":
    main()
