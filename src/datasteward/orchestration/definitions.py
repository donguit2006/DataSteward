"""Điểm vào của Dagster. Asset chỉ gọi lại các hàm mà CLI cũng dùng."""

from datetime import date

from dagster import (
    AssetExecutionContext,
    Config,
    DailyPartitionsDefinition,
    Definitions,
    MaterializeResult,
    asset,
)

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
            run_id=context.run_id,
        )
    for result in results:
        # File lỗi không làm hỏng run: bước kiểm tra phía sau sẽ ghi nhận và tạo sự cố.
        if result.status == "failed":
            context.log.warning("%s nạp thất bại: %s", result.source_table, result.error)
    return MaterializeResult(
        metadata={r.source_table: f"{r.status}, {r.row_count} dòng" for r in results}
    )


@asset(partitions_def=daily, group_name="pipeline", deps=[raw_tables])
def dbt_models(context: AssetExecutionContext) -> None:
    """Build lại staging và mart. dbt đọc toàn bộ raw nên partition chỉ để giữ thứ tự chạy."""
    context.log.info(build())


defs = Definitions(assets=[raw_tables, dbt_models])
