"""Lệnh `datasteward`: mọi thao tác của pipeline đều chạy được từ đây."""

import sys
from datetime import date, datetime, timedelta
from typing import Annotated

import typer

from datasteward.config import get_settings
from datasteward.db import connect
from datasteward.dbt_runner import build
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


if __name__ == "__main__":
    app()
