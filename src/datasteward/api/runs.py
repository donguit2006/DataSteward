"""Xem các lần chạy pipeline, và sửa dữ liệu của một ngày: thay file rồi chạy lại ngày đó."""

from datetime import date
from typing import Annotated, Any

from fastapi import APIRouter, BackgroundTasks, Depends, Query, Request

from datasteward.api import models
from datasteward.api.auth import SignedIn
from datasteward.api.errors import ApiError
from datasteward.db import connect
from datasteward.generator.sales import COLUMNS
from datasteward.ingestion.loader import BrokenFileError, parse_csv
from datasteward.ingestion.source import compare_day, has_files, save_file
from datasteward.pipeline import close_dead_runs, days_between, run_pipeline, start_run

MAX_DAYS = 31  # nhiều hơn thì chạy backfill trong Dagster, web chỉ để sửa vài ngày
MAX_FILE_BYTES = 10 * 1024 * 1024  # đổi thì sửa cả mức ở docker/nginx.conf

router = APIRouter()

RUNS = """
    SELECT r.run_id, r.source, r.start_date, r.end_date, r.steps AS planned_steps, r.status,
           a.full_name AS started_by, r.started_at, r.finished_at,
           coalesce((SELECT json_agg(to_jsonb(s) ORDER BY s.started_at)
                     FROM ops.pipeline_step s WHERE s.run_id = r.run_id), '[]') AS steps
    FROM ops.pipeline_run r LEFT JOIN auth.account a ON a.account_id = r.started_by
"""


@router.get("/api/runs", response_model=models.RunPage)
def list_runs(
    limit: Annotated[int, Query(ge=1, le=100)] = 20, offset: Annotated[int, Query(ge=0)] = 0
) -> Any:
    with connect() as conn:
        close_dead_runs(conn)
        total = conn.execute("SELECT count(*) AS n FROM ops.pipeline_run").fetchone()["n"]
        items = conn.execute(
            f"{RUNS} ORDER BY r.started_at DESC, r.run_id LIMIT %s OFFSET %s", (limit, offset)
        ).fetchall()
    return {"items": items, "total": total}


@router.get("/api/runs/{run_id}", response_model=models.RunDetail)
def get_run(run_id: str) -> Any:
    with connect() as conn:
        close_dead_runs(conn)
        run = conn.execute(f"{RUNS} WHERE r.run_id = %s", (run_id,)).fetchone()
        if run is None:
            raise ApiError(404, "not_found", "Không có lần chạy này")
        loads = conn.execute(
            """SELECT * FROM ops.load_history WHERE dagster_run_id = %s
               ORDER BY business_date, load_id""",
            (run_id,),
        ).fetchall()
    return run | {"loads": loads}


@router.post("/api/runs", response_model=models.RunStarted, status_code=202)
def create_run(body: models.RunRequest, background: BackgroundTasks, account: SignedIn) -> Any:
    if not 1 <= (body.end_date - body.start_date).days + 1 <= MAX_DAYS:
        raise ApiError(422, "too_many_days", f"Mỗi lần chạy được từ 1 đến {MAX_DAYS} ngày")
    # Gõ nhầm ngày thì cả năm file đều thiếu, và pipeline sẽ mở một sự cố không có thật.
    for day in days_between(body.start_date, body.end_date):
        if not has_files(day):
            raise ApiError(404, "no_files", f"Không có file nào của ngày {day:%d/%m/%Y}")
    with connect() as conn:
        close_dead_runs(conn)
        if conn.execute("SELECT run_id FROM ops.pipeline_run WHERE status = 'running'").fetchone():
            raise ApiError(409, "pipeline_busy", "Pipeline đang chạy. Đợi xong rồi bấm lại.")
        run_id = start_run(
            conn, "web", body.start_date, body.end_date, started_by=account["account_id"]
        )
    background.add_task(run_pipeline, run_id, body.start_date, body.end_date, refetch=body.refetch)
    return {"run_id": run_id}


@router.get("/api/files/{business_date}", response_model=list[models.DayFile])
def list_files(business_date: date) -> Any:
    """So file ở nguồn với file pipeline đã nhận, để biết sửa ngày này bằng cách nào."""
    with connect() as conn:
        return compare_day(conn, business_date)


async def read_upload(request: Request) -> bytes:
    """Đọc cả file vào bộ nhớ, dừng ngay khi quá lớn."""
    content = bytearray()
    async for chunk in request.stream():
        content += chunk
        if len(content) > MAX_FILE_BYTES:
            raise ApiError(413, "file_too_large", "File lớn hơn 10 MB")
    return bytes(content)


@router.put(
    "/api/files/{business_date}/{table}",
    response_model=models.FileSaved,
    openapi_extra={
        "requestBody": {
            "required": True,
            "content": {"text/csv": {"schema": {"type": "string", "format": "binary"}}},
        }
    },
)
def replace_file(
    business_date: date,
    table: models.TableName,
    account: SignedIn,  # đứng trước nội dung file: chưa đăng nhập thì khỏi đọc
    content: Annotated[bytes, Depends(read_upload)],
) -> Any:
    """Thay file pipeline đã nhận bằng file người dùng tải lên. Chưa nạp gì, phải gọi chạy lại."""
    try:
        columns, rows = parse_csv(content)
    except BrokenFileError as error:
        raise ApiError(422, "broken_file", f"Không dùng được file này: {error}") from error
    if missing := [column for column in COLUMNS[table] if column not in columns]:
        raise ApiError(422, "missing_columns", f"File {table} thiếu cột {', '.join(missing)}")
    return {"table": table, "rows": len(rows), "changed": save_file(business_date, table, content)}
