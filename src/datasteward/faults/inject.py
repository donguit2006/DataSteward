"""Biến dữ liệu sạch của một ngày thành dữ liệu lỗi, rồi đưa qua pipeline như bình thường."""

import random
from pathlib import Path

from datasteward.checks.runner import run_checks
from datasteward.config import get_settings
from datasteward.db import DictConnection
from datasteward.dbt_runner import build
from datasteward.faults.events import apply_event
from datasteward.faults.hard import HardScenario
from datasteward.faults.scenarios import Scenario, save_scenario
from datasteward.generator.sales import (
    COLUMNS,
    HISTORY_DAYS,
    DayData,
    Row,
    generate_days,
    write_csv,
    write_day,
)
from datasteward.ingestion.loader import LoadResult, load_day


def prepare_scenario(
    conn: DictConnection,
    scenario: Scenario | HardScenario,
    incoming_dir: Path,
    *,
    build_models: bool = True,
) -> int | None:
    """Reset dữ liệu vận hành, nạp lịch sử, cấy lỗi, chạy kiểm tra. Trả về mã sự cố.

    Không log loại lỗi hay bảng gốc. `build_models=False` chỉ dành cho test cần chạy nhanh:
    staging là view nên các luật kiểm tra vẫn đúng.
    """
    reset_operational_data(conn)
    save_scenario(conn, scenario)

    days = list(generate_days(scenario.seed, scenario.start, HISTORY_DAYS + 1))
    for day in days:
        is_target = day.business_date == scenario.business_date
        if is_target and scenario.event:
            apply_event(day, *scenario.event, scenario.seed)
        load_faulty_day(conn, day, scenario.faults if is_target else [], incoming_dir)
    conn.commit()  # dbt dùng kết nối khác, chỉ thấy dữ liệu đã commit

    if build_models:
        build()
    incident_id = None
    for day in days:
        incident_id = run_checks(conn, day.business_date).incident_id
    conn.commit()
    return incident_id


def load_faulty_day(
    conn: DictConnection,
    day: DayData,
    faults: list[Scenario],
    incoming_dir: Path,
    *,
    run_id: str | None = None,
) -> list[LoadResult]:
    """Ghi file của một ngày, làm hỏng theo `faults` (có thể rỗng) rồi nạp.

    Nguồn giữ bản đúng, chỉ bản pipeline nhận được là hỏng, nên lấy lại file là sửa được.
    """
    write_day(day, get_settings().source_dir)
    folder = write_day(day, incoming_dir)
    for fault in faults:
        corrupt_files(fault, day.tables, folder)
    loads = load_day(conn, incoming_dir, day.business_date, run_id=run_id)
    for fault in faults:
        for _ in range(fault.params.get("extra_loads", 0)):
            loads += load_day(
                conn,
                incoming_dir,
                day.business_date,
                tables=[fault.table],
                force=True,
                run_id=run_id,
            )
    return loads


def reset_operational_data(conn: DictConnection) -> None:
    """Xóa raw và ops. CASCADE lan sang các bảng có khóa ngoại trỏ tới; eval không bị đụng."""
    conn.execute(
        "TRUNCATE ops.load_history, ops.incident, ops.check_result, ops.pipeline_run"
        " RESTART IDENTITY CASCADE"
    )


def corrupt_files(scenario: Scenario, tables: dict[str, list[Row]], folder: Path) -> None:
    """Ghi đè file của bảng gốc bằng bản lỗi. Tên file giữ nguyên."""
    table, params = scenario.table, scenario.params
    rows = [dict(row) for row in tables[table]]
    columns = list(COLUMNS[table])
    # Bộ ngẫu nhiên riêng để việc cấy lỗi không ảnh hưởng dữ liệu nền.
    rng = random.Random(f"{scenario.seed}-fault")

    if scenario.fault_type == "duplicate_load":
        return  # file không đổi, lỗi nằm ở việc nạp nhiều lần
    elif scenario.fault_type in ("missing_data", "orphan_key"):
        rows = _drop_rows(rng, rows, params["fraction"], params.get("where", "random"))
    elif scenario.fault_type == "schema_change":
        column = params["column"]
        if "rename_to" in params:
            columns[columns.index(column)] = params["rename_to"]
            for row in rows:
                row[params["rename_to"]] = row.pop(column)
        else:
            for row in rows:
                row[column] = f"{row[column]:,} VND"
    elif scenario.fault_type == "unit_error":
        for row in rng.sample(rows, round(len(rows) * params["fraction"])):
            row[params["column"]] //= 1000
    else:
        raise ValueError(f"Loại lỗi không hợp lệ: {scenario.fault_type}")
    write_csv(folder / f"{table}.csv", columns, rows)


def _drop_rows(rng: random.Random, rows: list[Row], fraction: float, where: str) -> list[Row]:
    # Luôn bỏ ít nhất một và giữ ít nhất một dòng.
    keep = min(max(round(len(rows) * (1 - fraction)), 1), len(rows) - 1)
    if where == "tail":  # giống file bị cắt cụt khi truyền
        return rows[:keep]
    return [rows[i] for i in sorted(rng.sample(range(len(rows)), keep))]
