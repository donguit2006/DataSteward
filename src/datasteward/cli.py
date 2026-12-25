"""Lệnh `datasteward`: mọi thao tác của pipeline đều chạy được từ đây."""

import json
import sys
from datetime import date, datetime, timedelta
from pathlib import Path
from typing import Annotated, Literal

import typer

from datasteward.agent.llm import LLMError, create_llm_client
from datasteward.agent.loop import (
    AlreadyRunningError,
    IncidentClosedError,
    IncidentNotFoundError,
    run_investigation,
    start_investigation,
)
from datasteward.agent.scripted import SCRIPTED_MODEL
from datasteward.api.main import app as api
from datasteward.auth import mail
from datasteward.checks.alert import AlertError, post_message, send_alerts
from datasteward.checks.runner import CheckRun, run_checks
from datasteward.config import PROJECT_ROOT, get_settings
from datasteward.db import DictConnection, connect
from datasteward.dbt_runner import build
from datasteward.evaluation.report import pair_totals, stability, suites_in_run, totals_by
from datasteward.evaluation.runner import (
    METHODS_WITHOUT_LLM,
    Method,
    ScenarioResult,
    create_run,
    current_prompt_version,
    run_evaluation,
)
from datasteward.faults.demo import prepare_demo
from datasteward.faults.hard import HARD_SCENARIOS
from datasteward.faults.inject import prepare_scenario
from datasteward.faults.scenarios import SCENARIOS
from datasteward.generator.olist import VND_PER_BRL, olist_days
from datasteward.generator.sales import (
    DEFAULT_START,
    HISTORY_DAYS,
    DayData,
    generate_days,
    write_day,
)
from datasteward.ingestion.loader import LoadResult, load_day
from datasteward.ingestion.source import fetch_day
from datasteward.pipeline import (
    days_between,
    record_step,
    start_run,
    summarize_build,
    summarize_checks,
    summarize_loads,
)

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
    """Đóng vai hệ thống bán hàng: sinh file CSV sạch vào data/source."""
    for day in generate_days(seed, start, days):
        _publish(day)


def _publish(day: DayData) -> None:
    counts = ", ".join(f"{table}={len(rows)}" for table, rows in day.tables.items())
    typer.echo(f"{write_day(day, get_settings().source_dir).name}: {counts}")


@app.command("import-olist")
def import_olist(
    folder: Annotated[Path, typer.Argument(help="Thư mục chứa các file CSV của Olist")],
    start: DateOption = date(2018, 1, 1),
    days: DaysOption = 60,
    rate: Annotated[int, typer.Option(min=1, help="Số VND cho một real Brazil")] = VND_PER_BRL,
) -> None:
    """Chia dữ liệu bán hàng thật của Olist thành file mỗi ngày trong data/source."""
    try:
        for day in olist_days(folder, start, days, rate):
            _publish(day)
    except FileNotFoundError as error:
        typer.echo(f"Không tìm thấy {error.filename}. Xem docs/du-lieu-that.md để tải bộ dữ liệu.")
        raise typer.Exit(1) from error


@app.command()
def ingest(
    start: DateOption = DEFAULT_START,
    days: DaysOption = HISTORY_DAYS,
    table: Annotated[list[str] | None, typer.Option(help="Chỉ nạp các bảng này")] = None,
    force: Annotated[
        bool, typer.Option(help="Cố ý nạp thêm một bản nữa, để mô phỏng lỗi nạp trùng")
    ] = False,
) -> None:
    """Lấy file mới hơn ở nguồn về rồi nạp vào schema raw. File đã sửa thay cho lần nạp cũ."""
    _, loads = _ingest(_days_from(start, days), table, force)
    if any(load.status == "failed" for load in loads):
        raise typer.Exit(1)


def _days_from(start: date, days: int) -> list[date]:
    return days_between(start, start + timedelta(days=days - 1))


def _ingest(
    days: list[date],
    tables: list[str] | None = None,
    force: bool = False,
    run_id: str | None = None,
) -> tuple[list[str], list[LoadResult]]:
    """Trả về các file vừa lấy ở nguồn về, và kết quả nạp từng file."""
    fetched, loads = [], []
    with connect() as conn:
        for day in days:
            new_files = fetch_day(day)
            fetched += new_files
            for name in new_files:
                typer.echo(f"{name}: lấy bản mới ở nguồn")
            for load in load_day(
                conn, get_settings().incoming_dir, day, tables=tables, force=force, run_id=run_id
            ):
                loads.append(load)
                detail = f" ({load.error})" if load.error else ""
                if load.replaced:
                    detail = f", thay {load.replaced} lần nạp cũ"
                typer.echo(
                    f"{day} {load.source_table}: {load.status}, {load.row_count} dòng{detail}"
                )
    return fetched, loads


@app.command()
def transform(
    start: Annotated[
        str | None,
        typer.Option(metavar="YYYY-MM-DD", help="Chỉ build từ ngày này; bỏ trống thì build hết"),
    ] = None,
    days: DaysOption = 1,
) -> None:
    """Chạy dbt build: staging, mart và dbt test. Mặc định tính lại toàn bộ."""
    if start is None:
        typer.echo(build().output)
    else:
        first = parse_date(start)
        typer.echo(build(first, first + timedelta(days=days - 1)).output)


@app.command()
def backfill(start: DateOption, days: DaysOption = 1) -> None:
    """Chạy lại cả pipeline cho một khoảng ngày: nạp, build đúng các ngày đó, rồi kiểm tra."""
    dates = _days_from(start, days)
    end = dates[-1]
    with connect() as conn:
        run_id = start_run(conn, "command", start, end)
    with record_step(run_id, "ingest") as details:
        fetched, loads = _ingest(dates, run_id=run_id)
        details |= summarize_loads(fetched, loads)
    typer.echo(f"Đang build dbt từ {start} đến {end}")
    with record_step(run_id, "transform") as details:
        details |= summarize_build(build(start, end))
    with record_step(run_id, "check") as details:
        check_runs = _check(dates)
        details |= summarize_checks(check_runs)
    _report_incidents(check_runs)
    if any(load.status == "failed" for load in loads):
        raise typer.Exit(1)


@app.command()
def check(start: DateOption = DEFAULT_START, days: DaysOption = HISTORY_DAYS) -> None:
    """Chạy luật kiểm tra cho từng ngày, mở sự cố nếu có luật không đạt, đóng nếu đã đạt lại."""
    _report_incidents(_check(_days_from(start, days)))


def _check(days: list[date]) -> list[CheckRun]:
    check_runs = []
    with connect() as conn:
        for day in days:
            check_run = run_checks(conn, day)
            check_runs.append(check_run)
            total, failed = len(check_run.outcomes), check_run.failures
            typer.echo(f"{check_run.business_date}: {total - len(failed)}/{total} luật đạt")
            if check_run.resolved_incident_id:
                typer.echo(f"  Sự cố #{check_run.resolved_incident_id} đã xử lý xong")
            for outcome in failed:
                typer.echo(
                    f"  KHÔNG ĐẠT {outcome.check_name} {outcome.table_name}:"
                    f" đo được {outcome.observed_value}, cần {outcome.expected}"
                )
    return check_runs


def _report_incidents(check_runs: list[CheckRun]) -> None:
    try:
        if sent := send_alerts(check_runs):
            typer.echo(f"Đã gửi cảnh báo cho {sent} sự cố mới")
    except AlertError as error:
        typer.echo(f"Không gửi được cảnh báo: {error}", err=True)


@app.command("test-alert")
def send_test_alert() -> None:
    """Gửi một tin thử tới ALERT_WEBHOOK_URL để biết đã khai báo đúng."""
    if not get_settings().alert_webhook_url:
        typer.echo("Lỗi: chưa khai báo ALERT_WEBHOOK_URL trong .env", err=True)
        raise typer.Exit(1)
    try:
        post_message("Tin thử từ DataSteward. Khi có sự cố mới, cảnh báo sẽ hiện ở đây.")
    except AlertError as error:
        typer.echo(f"Lỗi: không gửi được, {error}", err=True)
        raise typer.Exit(1) from None
    typer.echo("Đã gửi tin thử")


@app.command("test-mail")
def send_test_mail(to: Annotated[str, typer.Argument(help="Địa chỉ nhận thư thử")]) -> None:
    """Gửi một thư thử để biết các dòng SMTP trong .env đã khai báo đúng."""
    if not mail.is_configured():
        typer.echo("Lỗi: chưa điền SMTP_HOST và SMTP_USER trong .env", err=True)
        raise typer.Exit(1)
    try:
        mail.send_letter(to, mail.TEST_LETTER)
    except mail.MailError as error:
        typer.echo(f"Lỗi: không gửi được, {error}", err=True)
        raise typer.Exit(1) from None
    typer.echo(f"Đã gửi thư thử tới {to}")


@app.command()
def inject(
    scenario_id: Annotated[str, typer.Argument(help="Mã kịch bản, ví dụ s01 hoặc h01")],
    yes: Annotated[bool, typer.Option("--yes", help="Không hỏi lại trước khi xóa")] = False,
) -> None:
    """Thay dữ liệu vận hành hiện tại bằng một kịch bản có lỗi, sẵn sàng để điều tra."""
    by_id = {s.scenario_id: s for s in [*SCENARIOS, *HARD_SCENARIOS]}
    if scenario_id not in by_id:
        typer.echo(f"Lỗi: không có kịch bản {scenario_id}", err=True)
        raise typer.Exit(1)
    scenario = by_id[scenario_id]
    if not yes:
        typer.confirm("Lệnh này XÓA toàn bộ dữ liệu trong raw và ops. Tiếp tục?", abort=True)
    with connect() as conn:
        incident_id = prepare_scenario(conn, scenario, get_settings().incoming_dir)
    typer.echo(f"Đã nạp {scenario_id}, ngày {scenario.business_date}, sự cố #{incident_id}")


@app.command()
def demo(
    investigate_all: Annotated[
        bool, typer.Option("--investigate", help="Cho agent điều tra luôn mọi sự cố")
    ] = False,
    yes: Annotated[bool, typer.Option("--yes", help="Không hỏi lại trước khi xóa")] = False,
) -> None:
    """Thay dữ liệu vận hành bằng một tháng bán hàng có bốn sự cố, để trình diễn."""
    if not yes:
        typer.confirm("Lệnh này XÓA toàn bộ dữ liệu trong raw và ops. Tiếp tục?", abort=True)
    with connect() as conn:
        incident_ids = prepare_demo(conn, get_settings().incoming_dir)
    typer.echo(f"Đã nạp dữ liệu demo, các sự cố: {incident_ids}")
    if investigate_all:
        for incident_id in incident_ids:
            typer.echo(f"\n== Sự cố #{incident_id} ==")
            investigate(incident_id)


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
    typer.echo(
        f"Token: {record['input_tokens']} vào (trong đó {record['cache_read_tokens']} đọc từ"
        f" cache), {record['output_tokens']} ra"
    )


@app.command()
def openapi() -> None:
    """Ghi mô tả API ra web/openapi.json để sinh type TypeScript."""
    path = PROJECT_ROOT / "web" / "openapi.json"
    path.write_text(export_openapi(), encoding="utf-8", newline="\n")
    typer.echo(f"Đã ghi {path}")


def export_openapi() -> str:
    return json.dumps(api.openapi(), ensure_ascii=False, indent=2) + "\n"


eval_app = typer.Typer(no_args_is_help=True, help="Đánh giá các phương pháp trên bộ kịch bản")
app.add_typer(eval_app, name="eval")


@eval_app.command("run")
def eval_run(
    method: Annotated[Method, typer.Option(help="Phương pháp cần chấm")],
    suite: Annotated[
        Literal["main", "hard"],
        typer.Option(help="main: 30 kịch bản cơ bản; hard: cùng cảnh báo, khác nguyên nhân"),
    ] = "main",
    split: Annotated[
        Literal["dev", "holdout", "all"],
        typer.Option(
            help="dev: dùng khi chỉnh prompt; holdout: chỉ chạy ở lần đánh giá cuối; all: cả hai"
        ),
    ] = "dev",
    repeat: Annotated[
        int, typer.Option(min=1, help="Số lần chạy mỗi kịch bản; LLM không cho kết quả cố định")
    ] = 1,
    resume: Annotated[int | None, typer.Option(help="Chạy tiếp lượt có mã này")] = None,
    yes: Annotated[bool, typer.Option("--yes", help="Không hỏi lại trước khi xóa")] = False,
) -> None:
    """Chạy bộ kịch bản. Dữ liệu trong raw và ops bị xóa trước mỗi kịch bản."""
    if method in METHODS_WITHOUT_LLM and repeat > 1:
        typer.echo(f"Lỗi: {method} luôn cho cùng kết quả, chạy lặp không có ích", err=True)
        raise typer.Exit(1)
    if not yes:
        typer.confirm("Lệnh này XÓA toàn bộ dữ liệu trong raw và ops. Tiếp tục?", abort=True)
    scenarios = [
        s
        for s in (SCENARIOS if suite == "main" else HARD_SCENARIOS)
        if split == "all" or s.is_holdout == (split == "holdout")
    ]
    try:
        llm = None if method in METHODS_WITHOUT_LLM else create_llm_client(get_settings())
        if llm and llm.model == SCRIPTED_MODEL:
            raise LLMError("LLM_PROVIDER=scripted không phải LLM, không dùng để đánh giá")
        with connect() as conn:
            run_id = resume or create_run(conn, method, llm)
            run = conn.execute("SELECT * FROM eval.run WHERE run_id = %s", (run_id,)).fetchone()
            if run is None or (run["method"], run["model"]) != (method, llm and llm.model):
                raise LLMError(f"Lượt #{run_id} không tồn tại hoặc khác phương pháp, khác model")
            if run["prompt_version"] != current_prompt_version(method):
                raise LLMError(f"Lượt #{run_id} dùng prompt {run['prompt_version']}, đã đổi")
            if suites_in_run(conn, run_id) - {suite}:
                raise LLMError(f"Lượt #{run_id} thuộc bộ kịch bản khác, không chạy tiếp được")
            typer.echo(
                f"Lượt đánh giá #{run_id}, {method}, bộ {suite},"
                f" {len(scenarios)} kịch bản, mỗi kịch bản {repeat} lần"
            )
            run_evaluation(conn, run_id, scenarios, llm, _print_result, repeat)
            conn.commit()
            _print_report(conn, run_id)
    except LLMError as error:
        typer.echo(f"Lỗi: {error}", err=True)
        raise typer.Exit(1) from error


@eval_app.command("report")
def eval_report(run_id: int) -> None:
    """In lại kết quả của một lượt đánh giá."""
    with connect() as conn:
        _print_report(conn, run_id)


def _print_result(result: ScenarioResult) -> None:
    mark = "đúng" if result.type_correct and result.table_correct else "SAI"
    guess = result.prediction
    typer.echo(
        f"  {result.scenario_id} lần {result.attempt}: {mark}"
        f" ({guess.root_cause_type}, {guess.root_cause_table})"
    )


def _print_report(conn: DictConnection, run_id: int) -> None:
    for column in ("fault_type", "is_holdout"):
        typer.echo(f"\nTheo {column}:")
        for row in totals_by(conn, run_id, column):
            typer.echo(
                f"  {row[column]!s:<16} đúng loại {row['type_correct']}/{row['attempts']},"
                f" đúng bảng {row['table_correct']}/{row['attempts']},"
                f" {row['avg_steps']} bước, {row['avg_tokens']} token"
                f" ({row['avg_cache_read_tokens']} từ cache),"
                f" {row['avg_duration_ms']} ms"
            )
    if pairs := pair_totals(conn, run_id):
        typer.echo("\nTheo cặp (cùng cảnh báo, một ca lỗi thật và một ca không phải lỗi):")
        for label, group in (("dev", False), ("holdout", True)):
            rows = [row for row in pairs if row["is_holdout"] == group]
            if rows:
                count = {key: sum(row[key] for row in rows) for key in rows[0] if key != "family"}
                typer.echo(
                    f"  {label:<8} đúng cả hai {count['both_correct']}/{count['pairs']},"
                    f" chỉ đúng ca lỗi {count['only_fault_correct']},"
                    f" chỉ đúng ca không phải lỗi {count['only_normal_correct']},"
                    f" sai cả hai {count['none_correct']}"
                )
    stable = stability(conn, run_id)
    typer.echo(
        f"\nKịch bản đúng ở mọi lần chạy: {stable['always_correct']},"
        f" lúc đúng lúc sai: {stable['sometimes_correct']}"
    )


if __name__ == "__main__":
    app()
