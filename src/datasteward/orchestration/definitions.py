"""Điểm vào của Dagster. Asset chỉ gọi lại các hàm mà CLI và web cũng dùng."""

from collections.abc import Iterator
from contextlib import contextmanager
from datetime import date
from typing import Any

from dagster import (
    AssetExecutionContext,
    AssetKey,
    BackfillPolicy,
    Config,
    DailyPartitionsDefinition,
    Definitions,
    MaterializeResult,
    asset,
    build_schedule_from_partitioned_job,
    define_asset_job,
)

from datasteward.checks.alert import AlertError, send_alerts
from datasteward.checks.runner import run_checks
from datasteward.config import get_settings
from datasteward.db import connect
from datasteward.dbt_runner import build
from datasteward.generator.sales import DEFAULT_START
from datasteward.ingestion.loader import load_day
from datasteward.ingestion.source import fetch_day
from datasteward.pipeline import (
    StepName,
    record_step,
    start_run,
    summarize_build,
    summarize_checks,
    summarize_loads,
)

daily = DailyPartitionsDefinition(start_date=DEFAULT_START.isoformat())
# Backfill nhiều ngày thì gộp vào một lần chạy, để dbt chỉ phải khởi động và build một lần.
one_run = BackfillPolicy.single_run()

ASSET_STEPS: dict[str, StepName] = {
    "raw_tables": "ingest",
    "dbt_models": "transform",
    "quality_checks": "check",
}


class IngestConfig(Config):
    force: bool = False


def partition_days(context: AssetExecutionContext) -> list[date]:
    """Các ngày của lần chạy này, cũ trước mới sau. Chạy bình thường thì chỉ có một ngày."""
    return sorted(date.fromisoformat(key) for key in context.partition_keys)


@contextmanager
def recorded(context: AssetExecutionContext) -> Iterator[dict[str, Any]]:
    """Ghi bước này vào nhật ký lần chạy, để trang web thấy cả những gì chạy từ Dagster."""
    run = context.run
    days = partition_days(context)
    # Người dùng có thể chỉ chọn vài asset, hoặc chạy lại từ bước hỏng. None nghĩa là chạy cả ba.
    chosen, resumed = run.asset_selection, run.step_keys_to_execute
    steps = [
        step
        for name, step in ASSET_STEPS.items()
        if (not chosen or AssetKey(name) in chosen) and (not resumed or name in resumed)
    ]
    source = "schedule" if "dagster/schedule_name" in run.tags else "dagster"
    with connect() as conn:
        start_run(conn, source, days[0], days[-1], steps=steps, run_id=run.run_id)
    with record_step(run.run_id, ASSET_STEPS[context.asset_key.to_user_string()]) as details:
        yield details


@asset(partitions_def=daily, group_name="pipeline", backfill_policy=one_run)
def raw_tables(context: AssetExecutionContext, config: IngestConfig) -> MaterializeResult:
    """Lấy file mới hơn ở nguồn về, rồi nạp 5 file CSV của mỗi ngày vào schema raw."""
    fetched, loads = [], []
    with recorded(context) as details:
        for day in partition_days(context):
            fetched += fetch_day(day)
            with connect() as conn:
                loaded = load_day(
                    conn,
                    get_settings().incoming_dir,
                    day,
                    force=config.force,
                    run_id=context.run.run_id,
                )
            loads += loaded
            for load in loaded:
                # File lỗi không làm hỏng run: bước kiểm tra phía sau sẽ ghi nhận và tạo sự cố.
                if load.status == "failed":
                    context.log.warning("%s %s thất bại: %s", day, load.source_table, load.error)
        details |= summarize_loads(fetched, loads)
    return MaterializeResult(metadata=details)


@asset(partitions_def=daily, group_name="pipeline", deps=[raw_tables], backfill_policy=one_run)
def dbt_models(context: AssetExecutionContext) -> MaterializeResult:
    """Build staging và mart, bảng fact chỉ tính lại các ngày của lần chạy này."""
    days = partition_days(context)
    with recorded(context) as details:
        result = build(days[0], days[-1])
        details |= summarize_build(result)
    context.log.info(result.output)
    return MaterializeResult(metadata=details)


@asset(partitions_def=daily, group_name="pipeline", deps=[dbt_models], backfill_policy=one_run)
def quality_checks(context: AssetExecutionContext) -> MaterializeResult:
    """Chạy luật kiểm tra, mở hoặc đóng sự cố. Dữ liệu lỗi không làm run thất bại."""
    with recorded(context) as details:
        with connect() as conn:
            check_runs = [run_checks(conn, day) for day in partition_days(context)]
        details |= summarize_checks(check_runs)
    for run in check_runs:
        for outcome in run.failures:
            context.log.warning(
                "%s %s %s không đạt", run.business_date, outcome.check_name, outcome.table_name
            )
    alerted = 0
    try:
        alerted = send_alerts(check_runs)
    except AlertError as error:
        # Sự cố đã nằm trong database và trên web, nên không làm hỏng run vì chuyện gửi tin.
        context.log.warning("Không gửi được cảnh báo: %s", error)
    return MaterializeResult(metadata=details | {"alerted_incidents": alerted})


daily_pipeline = define_asset_job(
    "daily_pipeline", selection=[raw_tables, dbt_models, quality_checks], partitions_def=daily
)

# Mỗi sáng chạy partition của ngày hôm trước. Mặc định tắt vì dữ liệu nguồn do lệnh
# `datasteward generate` tạo ra; bật trong giao diện Dagster khi có file hằng ngày.
daily_schedule = build_schedule_from_partitioned_job(daily_pipeline, hour_of_day=1)

defs = Definitions(
    assets=[raw_tables, dbt_models, quality_checks],
    jobs=[daily_pipeline],
    schedules=[daily_schedule],
)
