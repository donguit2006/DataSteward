"""Ghi lại từng lần chạy pipeline, và chạy trọn một lần khi được bấm từ web.

Dagster chạy mỗi bước trong một tiến trình riêng, lệnh `backfill` và web thì chạy liền một mạch. Cả
ba đều bọc từng bước trong `record_step`, nên trang Lần chạy thấy chúng như nhau.
"""

import logging
from collections import Counter
from collections.abc import Iterator, Sequence
from contextlib import contextmanager
from datetime import date, timedelta
from typing import Any, Literal, get_args
from uuid import uuid4

import psycopg
from psycopg.types.json import Jsonb

from datasteward.checks.alert import AlertError, broadcast, send_alerts, web_link
from datasteward.checks.runner import CheckRun, run_checks
from datasteward.config import get_settings
from datasteward.db import DictConnection, connect
from datasteward.dbt_runner import BuildResult, build
from datasteward.ingestion.loader import LoadResult, load_day
from datasteward.ingestion.source import fetch_day

logger = logging.getLogger(__name__)

RunSource = Literal["schedule", "dagster", "command", "web"]
StepName = Literal["ingest", "transform", "check"]
STEPS: tuple[StepName, ...] = get_args(StepName)
STEP_LABELS = {"ingest": "nạp file", "transform": "dựng bảng", "check": "kiểm tra"}

LOCK = "hashtext('pipeline')"
IDLE_MINUTES = 10


def days_between(start: date, end: date) -> list[date]:
    return [start + timedelta(days=offset) for offset in range((end - start).days + 1)]


# --- Ghi nhật ký ---


def start_run(
    conn: DictConnection,
    source: RunSource,
    start: date,
    end: date,
    *,
    steps: Sequence[StepName] = STEPS,
    run_id: str | None = None,
    started_by: int | None = None,
) -> str:
    """Trả về mã lần chạy. Mã đã có thì giữ nguyên, vì cả ba bước của Dagster đều gọi hàm này."""
    run_id = run_id or uuid4().hex
    conn.execute(
        """INSERT INTO ops.pipeline_run (run_id, source, start_date, end_date, steps, started_by)
           VALUES (%s, %s, %s, %s, %s, %s) ON CONFLICT (run_id) DO NOTHING""",
        (run_id, source, start, end, list(steps), started_by),
    )
    return run_id


@contextmanager
def record_step(run_id: str, step: StepName) -> Iterator[dict[str, Any]]:
    """Phần nằm trong `with` là một bước. Trả về một dict để điền số liệu của bước đó.

    Bước nào ném lỗi thì cả lần chạy thành `failed`, và lỗi đi tiếp như không có hàm này.
    """
    try:
        with psycopg.connect(get_settings().database_url, autocommit=True) as conn:
            # Hai lần build cùng lúc sẽ giẫm lên bảng của nhau, nên bước sau đợi bước trước xong.
            # Khóa gắn với kết nối: tiến trình chết giữa chừng thì PostgreSQL tự mở, không bao giờ
            # kẹt.
            conn.execute(f"SELECT pg_advisory_lock({LOCK})")
            conn.execute(
                "INSERT INTO ops.pipeline_step (run_id, step) VALUES (%s, %s)", (run_id, step)
            )
            details: dict[str, Any] = {}
            try:
                yield details
            except BaseException as error:  # kể cả Ctrl+C
                _finish_step(conn, run_id, step, details, _reason(error))
                raise
            _finish_step(conn, run_id, step, details)
    except Exception as error:
        _report_broken_run(run_id, step, _reason(error))
        raise


def _finish_step(
    conn: psycopg.Connection,
    run_id: str,
    step: StepName,
    details: dict[str, Any],
    error: str | None = None,
) -> None:
    status = "failed" if error else "done"
    with conn.transaction():
        conn.execute(
            """UPDATE ops.pipeline_step
               SET status = %s, finished_at = now(), details = %s, error = %s
               WHERE run_id = %s AND step = %s""",
            (status, Jsonb(details), error, run_id, step),
        )
        # Xong bước cuối, hoặc có bước hỏng, thì cả lần chạy kết thúc.
        conn.execute(
            """UPDATE ops.pipeline_run SET status = %(status)s, finished_at = now()
               WHERE run_id = %(run_id)s
                 AND (%(status)s = 'failed' OR steps[cardinality(steps)] = %(step)s)""",
            {"status": status, "run_id": run_id, "step": step},
        )


def _report_broken_run(run_id: str, step: StepName, reason: str) -> None:
    """Chạy theo lịch hay từ Dagster thì có thể không ai đang nhìn, nên phải báo ra ngoài.

    Chạy bằng lệnh hay trên web thì người bấm đã thấy lỗi ngay trước mắt.
    """
    try:
        with connect() as conn:
            run = conn.execute(
                "SELECT * FROM ops.pipeline_run WHERE run_id = %s", (run_id,)
            ).fetchone()
        if run["source"] not in ("schedule", "dagster"):
            return
        days = f"ngày {run['start_date']:%d/%m/%Y}"
        if run["end_date"] > run["start_date"]:
            days = f"các ngày {run['start_date']:%d/%m/%Y} đến {run['end_date']:%d/%m/%Y}"
        subject = f"Pipeline hỏng ở bước {STEP_LABELS[step]}, {days}"
        broadcast(subject, f"{subject}\n{reason[:500]}\n{web_link(f'/runs/{run_id}')}")
    except Exception as error:  # báo không được thì thôi, lỗi gốc mới là thứ cần đi tiếp
        logger.warning("Không báo được là pipeline hỏng: %s", error)


def _reason(error: BaseException) -> str:
    if isinstance(error, KeyboardInterrupt):
        return "Người chạy đã dừng giữa chừng"
    return str(error).strip()[:4000] or type(error).__name__


def close_dead_runs(conn: DictConnection) -> None:
    """Đóng các lần chạy có tiến trình đã chết, nếu không web sẽ báo "đang chạy" mãi mãi.

    Bước đang chạy luôn giữ khóa, nên khóa trống mà còn bước ghi `running` nghĩa là tiến trình của
    nó đã chết. Giữa hai bước thì không ai giữ khóa, nên phải đợi im lặng đủ lâu mới coi là chết.
    """
    free = conn.execute(f"SELECT pg_try_advisory_lock({LOCK}) AS free").fetchone()["free"]
    if not free:
        return
    conn.execute(
        """UPDATE ops.pipeline_step
           SET status = 'failed', finished_at = now(), error = 'Bị ngắt giữa chừng'
           WHERE status = 'running'"""
    )
    conn.execute(
        """WITH seen AS (
               SELECT run_id, bool_or(s.status = 'failed') AS broken,
                      greatest(r.started_at, max(s.finished_at)) AS last_sign
               FROM ops.pipeline_run r LEFT JOIN ops.pipeline_step s USING (run_id)
               WHERE r.status = 'running' GROUP BY run_id
           )
           UPDATE ops.pipeline_run r SET status = 'failed', finished_at = now()
           FROM seen WHERE r.run_id = seen.run_id
             AND (broken OR last_sign < now() - %s * interval '1 minute')""",
        (IDLE_MINUTES,),
    )
    conn.execute(f"SELECT pg_advisory_unlock({LOCK})")


# --- Số liệu của từng bước ---


def summarize_loads(fetched: list[str], loads: list[LoadResult]) -> dict[str, Any]:
    files = Counter(load.status for load in loads)
    return {
        "fetched_files": len(fetched),
        "loaded_files": files["success"],
        "unchanged_files": files["skipped"],
        "failed_files": files["failed"],
        "rows": sum(load.row_count for load in loads),
        "replaced_loads": sum(load.replaced for load in loads),
    }


def summarize_build(result: BuildResult) -> dict[str, Any]:
    return {"models": result.models, "warnings": result.warnings}


def summarize_checks(check_runs: list[CheckRun]) -> dict[str, Any]:
    failed = sum(len(run.failures) for run in check_runs)
    return {
        "passed": sum(len(run.outcomes) for run in check_runs) - failed,
        "failed": failed,
        "open_incidents": [
            {"incident_id": run.incident_id, "business_date": run.business_date.isoformat()}
            for run in check_runs
            if run.incident_id
        ],
        "resolved_incidents": [
            {
                "incident_id": run.resolved_incident_id,
                "business_date": run.business_date.isoformat(),
            }
            for run in check_runs
            if run.resolved_incident_id
        ],
    }


# --- Chạy trọn một lần ---


def run_pipeline(run_id: str, start: date, end: date, *, refetch: bool = False) -> None:
    """Chạy từ web, trong một luồng nền. Lỗi đã nằm trong nhật ký nên không ném tiếp cho ai."""
    days = days_between(start, end)
    try:
        with record_step(run_id, "ingest") as details, connect() as conn:
            fetched = [name for day in days for name in fetch_day(day, replace=refetch)]
            loads = [
                load
                for day in days
                for load in load_day(conn, get_settings().incoming_dir, day, run_id=run_id)
            ]
            details |= summarize_loads(fetched, loads)
        with record_step(run_id, "transform") as details:
            details |= summarize_build(build(start, end))
        with record_step(run_id, "check") as details, connect() as conn:
            check_runs = [run_checks(conn, day) for day in days]
            details |= summarize_checks(check_runs)
        send_alerts(check_runs)
    except AlertError as error:
        logger.warning("Không gửi được cảnh báo: %s", error)
    except Exception:
        logger.exception("Lần chạy %s bị hỏng", run_id)
