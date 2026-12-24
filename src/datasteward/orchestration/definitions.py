"""Điểm vào của Dagster. Asset chỉ gọi lại các hàm mà CLI cũng dùng."""

from datetime import date

from dagster import (
    AssetExecutionContext,
    Config,
    DailyPartitionsDefinition,
    Definitions,
    MaterializeResult,
    asset,
    build_schedule_from_partitioned_job,
    define_asset_job,
)

from datasteward.checks.runner import run_checks
from datasteward.config import get_settings
from datasteward.db import connect
from datasteward.dbt_runner import build
from datasteward.generator.sales import DEFAULT_START
from datasteward.ingestion.loader import load_day

daily = DailyPartitionsDefinition(start_date=DEFAULT_START.isoformat())


class IngestConfig(Config):
    force: bool = False


@asset(partitions_def=daily, group_name="pipeline")
def raw_tables(context: AssetExecutionContext, config: IngestConfig) -> MaterializeResult:
    """Nạp 5 file CSV của một ngày vào schema raw."""
    with connect() as conn:
        results = load_day(
            conn,
            get_settings().incoming_dir,
            date.fromisoformat(context.partition_key),
            force=config.force,
            run_id=context.run.run_id,
        )
    for result in results:
        # File lỗi không làm hỏng run: bước kiểm tra phía sau sẽ ghi nhận và tạo sự cố.
        if result.status == "failed":
            context.log.warning("%s nạp thất bại: %s", result.source_table, result.error)
    return MaterializeResult(
        metadata={
            r.source_table: f"{r.status}, {r.row_count} dòng, thay {r.replaced} lần nạp cũ"
            for r in results
        }
    )


@asset(partitions_def=daily, group_name="pipeline", deps=[raw_tables])
def dbt_models(context: AssetExecutionContext) -> None:
    """Build lại staging và mart. dbt đọc toàn bộ raw nên partition chỉ để giữ thứ tự chạy."""
    context.log.info(build())


@asset(partitions_def=daily, group_name="pipeline", deps=[dbt_models])
def quality_checks(context: AssetExecutionContext) -> MaterializeResult:
    """Chạy luật kiểm tra, mở hoặc đóng sự cố. Dữ liệu lỗi không làm run thất bại."""
    with connect() as conn:
        check_run = run_checks(conn, date.fromisoformat(context.partition_key))
    for outcome in check_run.failures:
        context.log.warning("%s %s không đạt", outcome.check_name, outcome.table_name)
    return MaterializeResult(
        metadata={
            "passed": len(check_run.outcomes) - len(check_run.failures),
            "failed": len(check_run.failures),
            "incident_id": check_run.incident_id or "không có",
            "resolved_incident_id": check_run.resolved_incident_id or "không có",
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
