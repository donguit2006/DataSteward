"""Điểm vào của Dagster. Asset chỉ gọi lại các hàm mà CLI cũng dùng."""

from collections import Counter
from datetime import date

from dagster import (
    AssetExecutionContext,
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

daily = DailyPartitionsDefinition(start_date=DEFAULT_START.isoformat())
# Backfill nhiều ngày thì gộp vào một lần chạy, để dbt chỉ phải khởi động và build một lần.
one_run = BackfillPolicy.single_run()


class IngestConfig(Config):
    force: bool = False


def partition_days(context: AssetExecutionContext) -> list[date]:
    """Các ngày của lần chạy này, cũ trước mới sau. Chạy bình thường thì chỉ có một ngày."""
    return sorted(date.fromisoformat(key) for key in context.partition_keys)


@asset(partitions_def=daily, group_name="pipeline", backfill_policy=one_run)
def raw_tables(context: AssetExecutionContext, config: IngestConfig) -> MaterializeResult:
    """Nạp 5 file CSV của mỗi ngày vào schema raw."""
    results = []
    for day in partition_days(context):
        with connect() as conn:
            loaded = load_day(
                conn,
                get_settings().incoming_dir,
                day,
                force=config.force,
                run_id=context.run.run_id,
            )
        results += loaded
        for result in loaded:
            # File lỗi không làm hỏng run: bước kiểm tra phía sau sẽ ghi nhận và tạo sự cố.
            if result.status == "failed":
                context.log.warning("%s %s thất bại: %s", day, result.source_table, result.error)
    return MaterializeResult(
        metadata={
            "rows": sum(r.row_count for r in results),
            "replaced_loads": sum(r.replaced for r in results),
            **{f"{status}_files": n for status, n in Counter(r.status for r in results).items()},
        }
    )


@asset(partitions_def=daily, group_name="pipeline", deps=[raw_tables], backfill_policy=one_run)
def dbt_models(context: AssetExecutionContext) -> None:
    """Build staging và mart, bảng fact chỉ tính lại các ngày của lần chạy này."""
    days = partition_days(context)
    context.log.info(build(days[0], days[-1]))


@asset(partitions_def=daily, group_name="pipeline", deps=[dbt_models], backfill_policy=one_run)
def quality_checks(context: AssetExecutionContext) -> MaterializeResult:
    """Chạy luật kiểm tra, mở hoặc đóng sự cố. Dữ liệu lỗi không làm run thất bại."""
    with connect() as conn:
        check_runs = [run_checks(conn, day) for day in partition_days(context)]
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
    failed = sum(len(run.failures) for run in check_runs)
    return MaterializeResult(
        metadata={
            "passed": sum(len(run.outcomes) for run in check_runs) - failed,
            "failed": failed,
            "alerted_incidents": alerted,
            "open_incidents": [run.incident_id for run in check_runs if run.incident_id],
            "resolved_incidents": [
                run.resolved_incident_id for run in check_runs if run.resolved_incident_id
            ],
        }
    )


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
