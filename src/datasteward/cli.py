"""Lệnh `datasteward`: mọi thao tác của pipeline đều chạy được từ đây."""

import sys
from datetime import date, datetime, timedelta
from typing import Annotated

import typer

from datasteward.agent.llm import LLMError, create_llm_client
from datasteward.agent.loop import (
    AlreadyRunningError,
    IncidentClosedError,
    IncidentNotFoundError,
    run_investigation,
    start_investigation,
)
from datasteward.checks.runner import run_checks
from datasteward.config import get_settings
from datasteward.db import connect
from datasteward.dbt_runner import build
from datasteward.faults.inject import prepare_scenario
from datasteward.faults.scenarios import get_scenario
from datasteward.generator.sales import DEFAULT_START, HISTORY_DAYS, generate_days, write_day
from datasteward.ingestion.loader import load_day

# Console Windows mặc định không phải UTF-8, in tiếng Việt sẽ lỗi.
sys.stdout.reconfigure(encoding="utf-8")
sys.stderr.reconfigure(encoding="utf-8")

app = typer.Typer(no_args_is_help=True, add_completion=False, pretty_exceptions_enable=False)


def parse_date(value: str | date) -> date:
    # Typer cũng đưa giá trị mặc định (đã là date) qua hàm này.
    if isinstance(value, date):
        return value
    return datetime.strptime(value, "%Y-%m-%d").date()


DateOption = Annotated[date, typer.Option(parser=parse_date, metavar="YYYY-MM-DD")]
DaysOption = Annotated[int, typer.Option(min=1, help="Số ngày liên tiếp tính từ --start")]


@app.command()
def generate(
    start: DateOption = DEFAULT_START, days: DaysOption = HISTORY_DAYS, seed: int = 42
) -> None:
    """Sinh file CSV sạch vào data/incoming."""
    incoming = get_settings().incoming_dir
    for day in generate_days(seed, start, days):
        counts = ", ".join(f"{table}={len(rows)}" for table, rows in day.tables.items())
        typer.echo(f"{write_day(day, incoming).name}: {counts}")


@app.command()
def ingest(
    start: DateOption = DEFAULT_START,
    days: DaysOption = HISTORY_DAYS,
    table: Annotated[list[str] | None, typer.Option(help="Chỉ nạp các bảng này")] = None,
    force: Annotated[bool, typer.Option(help="Nạp cả khi file đã được nạp trước đó")] = False,
) -> None:
    """Nạp CSV vào schema raw."""
    failed = False
    with connect() as conn:
        for offset in range(days):
            day = start + timedelta(days=offset)
            results = load_day(conn, get_settings().incoming_dir, day, tables=table, force=force)
            for result in results:
                detail = f" ({result.error})" if result.error else ""
                typer.echo(
                    f"{day} {result.source_table}: {result.status}, {result.row_count} dòng{detail}"
                )
                failed |= result.status == "failed"
    if failed:
        raise typer.Exit(1)


@app.command()
def transform() -> None:
    """Chạy dbt build: staging, mart và dbt test."""
    typer.echo(build())


@app.command()
def check(start: DateOption = DEFAULT_START, days: DaysOption = HISTORY_DAYS) -> None:
    """Chạy luật kiểm tra cho từng ngày, tạo sự cố nếu có luật không đạt."""
    with connect() as conn:
        for offset in range(days):
            check_run = run_checks(conn, start + timedelta(days=offset))
            total, failed = len(check_run.outcomes), check_run.failures
            typer.echo(f"{check_run.business_date}: {total - len(failed)}/{total} luật đạt")
            for outcome in failed:
                typer.echo(
                    f"  KHÔNG ĐẠT {outcome.check_name} {outcome.table_name}:"
                    f" đo được {outcome.observed_value}, cần {outcome.expected}"
                )


@app.command()
def inject(
    scenario_id: Annotated[str, typer.Argument(help="Mã kịch bản, ví dụ s01")],
    yes: Annotated[bool, typer.Option("--yes", help="Không hỏi lại trước khi xóa")] = False,
) -> None:
    """Thay dữ liệu vận hành hiện tại bằng một kịch bản có lỗi, sẵn sàng để điều tra."""
    scenario = get_scenario(scenario_id)
    if not yes:
        typer.confirm("Lệnh này XÓA toàn bộ dữ liệu trong raw và ops. Tiếp tục?", abort=True)
    with connect() as conn:
        incident_id = prepare_scenario(conn, scenario, get_settings().incoming_dir)
    typer.echo(f"Đã nạp {scenario_id}, ngày {scenario.business_date}, sự cố #{incident_id}")


@app.command()
def investigate(
    incident_id: Annotated[int, typer.Argument(help="Mã sự cố, xem ở lệnh inject hoặc trên web")],
) -> None:
    """Cho agent điều tra một sự cố và in các bước."""
    try:
        llm = create_llm_client(get_settings())
        with connect() as conn:
            investigation_id = start_investigation(conn, incident_id, llm.model)
    except (LLMError, AlreadyRunningError, IncidentNotFoundError, IncidentClosedError) as error:
        typer.echo(f"Lỗi: {error}", err=True)
        raise typer.Exit(1) from error

    conclusion = run_investigation(investigation_id, llm)
    with connect() as conn:
        steps = conn.execute(
            "SELECT * FROM ops.agent_step WHERE investigation_id = %s ORDER BY step_no",
            (investigation_id,),
        ).fetchall()
        record = conn.execute(
            "SELECT * FROM ops.investigation WHERE investigation_id = %s", (investigation_id,)
        ).fetchone()
    for step in steps:
        typer.echo(f"{step['step_no']}. {step['tool_name']}: {step['hypothesis'] or ''}")
        if step["error"]:
            typer.echo(f"   Lỗi: {step['error']}")
    if conclusion is None:
        typer.echo(f"Điều tra #{investigation_id} thất bại: {record['error']}", err=True)
        raise typer.Exit(1)
    typer.echo(f"\nKết luận ({llm.model}): {conclusion.model_dump_json(indent=2)}")
    typer.echo(f"Token: {record['input_tokens']} vào, {record['output_tokens']} ra")


if __name__ == "__main__":
    app()
