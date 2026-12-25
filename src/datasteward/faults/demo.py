"""Dữ liệu cho bản demo: một tháng bán hàng có bốn sự cố khác loại, ở bốn ngày khác nhau."""

from datetime import timedelta
from pathlib import Path

from datasteward.checks.runner import run_checks
from datasteward.db import DictConnection
from datasteward.dbt_runner import build
from datasteward.faults.inject import load_faulty_day, reset_operational_data
from datasteward.faults.scenarios import RENAME_AMOUNT, Scenario
from datasteward.generator.sales import DEFAULT_START, HISTORY_DAYS, generate_days
from datasteward.pipeline import (
    record_step,
    start_run,
    summarize_build,
    summarize_checks,
    summarize_loads,
)

DEMO_SEED = 42
DEMO_DAYS = 30


def _fault(day_offset: int, fault_type: str, table: str, params: dict) -> Scenario:
    start = DEFAULT_START + timedelta(days=day_offset - HISTORY_DAYS)
    return Scenario("demo", fault_type, table, params, DEMO_SEED, start, is_holdout=False)


# Đổi cấu trúc phải ở ngày cuối: nếu ngày sau cấu trúc trở lại như cũ thì đó cũng là một lần đổi.
# Không có khóa mồ côi: khách bị thiếu sẽ không bao giờ được gửi lại, nên các ngày sau cũng lỗi.
DEMO_FAULTS = [
    _fault(15, "duplicate_load", "orders", {"extra_loads": 1}),
    _fault(20, "missing_data", "order_items", {"fraction": 0.6, "where": "tail"}),
    _fault(25, "unit_error", "orders", {"column": "total_amount", "fraction": 1.0}),
    _fault(29, "schema_change", "payments", RENAME_AMOUNT),
]


def prepare_demo(conn: DictConnection, incoming_dir: Path) -> list[int]:
    """Xóa dữ liệu vận hành, nạp dữ liệu demo, trả về mã các sự cố. Không ghi gì vào `eval`."""
    reset_operational_data(conn)
    days = list(generate_days(DEMO_SEED, DEFAULT_START, DEMO_DAYS))
    run_id = start_run(conn, "command", days[0].business_date, days[-1].business_date)
    conn.commit()  # các bước ghi nhật ký bằng kết nối khác, chỉ thấy dữ liệu đã commit
    with record_step(run_id, "ingest") as details:
        loads = []
        for day in days:
            faults = [fault for fault in DEMO_FAULTS if fault.business_date == day.business_date]
            loads += load_faulty_day(conn, day, faults, incoming_dir, run_id=run_id)
        conn.commit()
        details |= summarize_loads([], loads)
    with record_step(run_id, "transform") as details:
        details |= summarize_build(build())
    with record_step(run_id, "check") as details:
        check_runs = [run_checks(conn, day.business_date) for day in days]
        conn.commit()
        details |= summarize_checks(check_runs)
    return [run.incident_id for run in check_runs if run.incident_id is not None]
