"""REST API. Mỗi handler mở kết nối riêng bằng `with connect()` nên biết rõ lúc nào commit."""

from collections.abc import AsyncIterator
from contextlib import asynccontextmanager
from datetime import date
from typing import Annotated, Any

from fastapi import BackgroundTasks, FastAPI, Query, Request
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse
from starlette.exceptions import HTTPException

from datasteward.agent.llm import LLMError, create_llm_client
from datasteward.agent.loop import (
    AlreadyRunningError,
    IncidentClosedError,
    IncidentNotFoundError,
    fail_investigation,
    run_investigation,
    start_investigation,
)
from datasteward.api import models
from datasteward.config import get_settings
from datasteward.db import DictConnection, connect


class ApiError(Exception):
    def __init__(self, status: int, code: str, message: str) -> None:
        self.status, self.code, self.message = status, code, message


@asynccontextmanager
async def lifespan(app: FastAPI) -> AsyncIterator[None]:
    fail_interrupted_investigations()
    yield


def fail_interrupted_investigations() -> None:
    """Điều tra chạy trong tiến trình API. API tắt giữa chừng thì bản ghi kẹt ở `running`
    và chặn mọi lần điều tra sau, nên lúc khởi động phải đóng chúng lại."""
    with connect() as conn:
        rows = conn.execute(
            "SELECT investigation_id FROM ops.investigation WHERE status = 'running'"
        ).fetchall()
        for row in rows:
            fail_investigation(conn, row["investigation_id"], "API khởi động lại giữa chừng")


ERRORS = {"4XX": {"model": models.ErrorResponse}, "5XX": {"model": models.ErrorResponse}}

app = FastAPI(title="DataSteward API", lifespan=lifespan, responses=ERRORS)


def _error(status: int, code: str, message: str) -> JSONResponse:
    return JSONResponse({"error": {"code": code, "message": message}}, status)


@app.exception_handler(ApiError)
def handle_api_error(request: Request, error: ApiError) -> JSONResponse:
    return _error(error.status, error.code, error.message)


@app.exception_handler(RequestValidationError)
def handle_validation_error(request: Request, error: RequestValidationError) -> JSONResponse:
    details = "; ".join(f"{'.'.join(map(str, e['loc']))}: {e['msg']}" for e in error.errors())
    return _error(422, "validation_error", details)


@app.exception_handler(HTTPException)
def handle_http_error(request: Request, error: HTTPException) -> JSONResponse:
    return _error(error.status_code, "http_error", str(error.detail))


@app.exception_handler(Exception)
def handle_unexpected_error(request: Request, error: Exception) -> JSONResponse:
    # Starlette vẫn ghi traceback ra log; client chỉ nhận thông báo chung.
    return _error(500, "internal_error", "Lỗi máy chủ, xem log của API")


@app.get("/api/health", response_model=models.Health)
def health() -> Any:
    return {"status": "ok"}


@app.get("/api/incidents", response_model=models.IncidentPage)
def list_incidents(
    status: models.IncidentStatus | None = None,
    business_date: Annotated[date | None, Query(alias="date")] = None,
    limit: Annotated[int, Query(ge=1, le=100)] = 20,
    offset: Annotated[int, Query(ge=0)] = 0,
) -> Any:
    where = "(%(status)s::text IS NULL OR status = %(status)s)"
    where += " AND (%(date)s::date IS NULL OR business_date = %(date)s)"
    params = {"status": status, "date": business_date, "limit": limit, "offset": offset}
    with connect() as conn:
        total = conn.execute(
            f"SELECT count(*) AS n FROM ops.incident WHERE {where}",  # noqa: S608
            params,
        ).fetchone()["n"]
        items = conn.execute(
            f"SELECT * FROM ops.incident WHERE {where}"  # noqa: S608
            " ORDER BY business_date DESC LIMIT %(limit)s OFFSET %(offset)s",
            params,
        ).fetchall()
    return {"items": items, "total": total}


@app.get("/api/incidents/{incident_id}", response_model=models.IncidentDetail)
def get_incident(incident_id: int) -> Any:
    with connect() as conn:
        incident = conn.execute(
            "SELECT * FROM ops.incident WHERE incident_id = %s", (incident_id,)
        ).fetchone()
        if incident is None:
            raise ApiError(404, "not_found", f"Không có sự cố #{incident_id}")
        checks = conn.execute(
            """SELECT c.* FROM ops.incident_check JOIN ops.check_result c USING (check_id)
               WHERE incident_id = %s ORDER BY check_id""",
            (incident_id,),
        ).fetchall()
        investigations = conn.execute(
            """SELECT i.*, r.verdict FROM ops.investigation i
               LEFT JOIN ops.review r USING (investigation_id)
               WHERE incident_id = %s ORDER BY investigation_id DESC""",
            (incident_id,),
        ).fetchall()
    return incident | {"checks": checks, "investigations": investigations}


@app.post(
    "/api/incidents/{incident_id}/investigations",
    response_model=models.InvestigationStarted,
    status_code=202,
)
def create_investigation(incident_id: int, background: BackgroundTasks) -> Any:
    try:
        llm = create_llm_client(get_settings())
        with connect() as conn:
            investigation_id = start_investigation(conn, incident_id, llm.model)
    except LLMError as error:
        raise ApiError(503, "llm_not_configured", str(error)) from error
    except IncidentNotFoundError as error:
        raise ApiError(404, "not_found", str(error)) from error
    except AlreadyRunningError as error:
        raise ApiError(409, "already_running", str(error)) from error
    except IncidentClosedError as error:
        raise ApiError(409, "incident_confirmed", str(error)) from error
    # Chạy trong thread pool sau khi đã trả 202.
    background.add_task(run_investigation, investigation_id, llm)
    return {"investigation_id": investigation_id}


@app.get("/api/investigations/{investigation_id}", response_model=models.InvestigationDetail)
def get_investigation(investigation_id: int) -> Any:
    with connect() as conn:
        investigation = _find_investigation(conn, investigation_id)
        steps = conn.execute(
            "SELECT * FROM ops.agent_step WHERE investigation_id = %s ORDER BY step_no",
            (investigation_id,),
        ).fetchall()
        review = conn.execute(
            "SELECT * FROM ops.review WHERE investigation_id = %s", (investigation_id,)
        ).fetchone()
    return investigation | {"steps": steps, "review": review}


@app.put("/api/investigations/{investigation_id}/review", response_model=models.Review)
def review_investigation(investigation_id: int, body: models.ReviewRequest) -> Any:
    """Ghi ý kiến của người duyệt. Không sửa dữ liệu nào trong raw, staging hay mart."""
    with connect() as conn:
        investigation = _find_investigation(conn, investigation_id)
        if investigation["status"] != "done":
            raise ApiError(409, "not_finished", "Chỉ duyệt được lần điều tra đã có kết luận")
        review = conn.execute(
            """INSERT INTO ops.review (investigation_id, verdict, note) VALUES (%s, %s, %s)
               ON CONFLICT (investigation_id) DO UPDATE
               SET verdict = excluded.verdict, note = excluded.note, reviewed_at = now()
               RETURNING *""",
            (investigation_id, body.verdict, body.note),
        ).fetchone()
        # Trạng thái sự cố đi theo lần điều tra mới nhất, duyệt lại lần cũ thì không đổi.
        conn.execute(
            """UPDATE ops.incident SET status = %s
               WHERE incident_id = %s AND NOT EXISTS (
                   SELECT 1 FROM ops.investigation
                   WHERE incident_id = %s AND investigation_id > %s)""",
            (
                body.verdict,
                investigation["incident_id"],
                investigation["incident_id"],
                investigation_id,
            ),
        )
    return review


def _find_investigation(conn: DictConnection, investigation_id: int) -> dict[str, Any]:
    row = conn.execute(
        "SELECT * FROM ops.investigation WHERE investigation_id = %s", (investigation_id,)
    ).fetchone()
    if row is None:
        raise ApiError(404, "not_found", f"Không có lần điều tra #{investigation_id}")
    return row
