"""REST API. Mỗi handler mở kết nối riêng bằng `with connect()` nên biết rõ lúc nào commit."""

import asyncio
from collections.abc import AsyncIterator
from contextlib import asynccontextmanager
from datetime import date
from typing import Annotated, Any
from urllib.parse import urlsplit

from fastapi import BackgroundTasks, Depends, FastAPI, Header, Query, Request
from fastapi.concurrency import run_in_threadpool
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse, StreamingResponse
from psycopg import sql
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
from datasteward.api import auth, catalog, models, quality, runs
from datasteward.api.auth import SignedIn
from datasteward.api.errors import ApiError
from datasteward.config import get_settings
from datasteward.db import DictConnection, connect
from datasteward.evaluation.report import list_results, list_runs, pair_totals, stability, totals_by
from datasteward.lineage import ManifestMissingError, load_lineage, upstream_of
from datasteward.pipeline import close_dead_runs


@asynccontextmanager
async def lifespan(app: FastAPI) -> AsyncIterator[None]:
    fail_interrupted_investigations()
    with connect() as conn:
        close_dead_runs(conn)
    yield


READ_ONLY_METHODS = ("GET", "HEAD", "OPTIONS")


def forbid_writes_in_replay(request: Request) -> None:
    """Bản demo online chỉ đọc: không gọi LLM, không ai sửa được dữ liệu."""
    if get_settings().replay_mode and request.method not in READ_ONLY_METHODS:
        raise ApiError(403, "replay_mode", "Đây là bản phát lại, chỉ xem được")


def forbid_writes_from_other_sites(request: Request) -> None:
    """Trang web khác không được mượn cookie đăng nhập của người đang mở nó để ghi vào đây.

    Cookie SameSite=Lax đã chặn phần lớn, nhưng với nó mọi cổng của localhost là cùng một trang.
    """
    if request.method in READ_ONLY_METHODS:
        return
    site = request.headers.get("sec-fetch-site")
    if site is None:  # trình duyệt cũ, hoặc không phải trình duyệt (khi đó cũng không có Origin)
        origin = request.headers.get("origin")
        allowed = origin is None or urlsplit(origin).netloc == request.headers.get("host")
    else:
        allowed = site in ("same-origin", "none")
    if not allowed:
        raise ApiError(403, "other_site", "Yêu cầu này tới từ một trang web khác")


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

app = FastAPI(
    title="DataSteward API",
    lifespan=lifespan,
    responses=ERRORS,
    dependencies=[Depends(forbid_writes_in_replay), Depends(forbid_writes_from_other_sites)],
)
app.include_router(auth.router)
app.include_router(runs.router)
app.include_router(quality.router)
app.include_router(catalog.router)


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
    return {"status": "ok", "replay_mode": get_settings().replay_mode}


@app.get("/api/overview", response_model=models.Overview)
def get_overview(days: Annotated[int, Query(ge=1, le=90)] = 30) -> Any:
    with connect() as conn:
        # Một ngày có thể kiểm tra nhiều lần, chỉ lấy lần mới nhất.
        rows = conn.execute(
            """WITH latest AS (
                   SELECT DISTINCT ON (business_date) business_date, run_id
                   FROM ops.check_result ORDER BY business_date DESC, check_id DESC LIMIT %s
               ), checks AS (
                   SELECT business_date, count(*) FILTER (WHERE passed) AS passed,
                          count(*) FILTER (WHERE NOT passed) AS failed
                   FROM ops.check_result JOIN latest USING (business_date, run_id)
                   GROUP BY business_date
               ), loads AS (
                   SELECT business_date, source_table AS "table", sum(row_count) AS rows
                   FROM ops.load_history WHERE status = 'success' GROUP BY 1, 2
               )
               SELECT c.*, coalesce(
                          (SELECT json_agg(json_build_object('table', l.table, 'rows', l.rows)
                                           ORDER BY l.table)
                           FROM loads l WHERE l.business_date = c.business_date), '[]') AS tables,
                      to_jsonb(i) AS incident
               FROM checks c LEFT JOIN ops.incident i USING (business_date)
               ORDER BY business_date""",
            (days,),
        ).fetchall()
        incidents = conn.execute(
            # `confirmed` mới chỉ là biết nguyên nhân, dữ liệu vẫn chưa sửa nên vẫn đang mở.
            """SELECT * FROM ops.incident WHERE status <> 'resolved'
               ORDER BY business_date DESC LIMIT 10"""
        ).fetchall()
    return {"days": rows, "open_incidents": incidents}


@app.get("/api/revenue", response_model=models.Revenue)
def get_revenue(days: Annotated[int, Query(ge=1, le=90)] = 30) -> Any:
    with connect() as conn:
        # Bảng do dbt tạo nên chưa có cho tới lần build đầu tiên.
        if not _exists(conn, "mart.agg_daily_revenue"):
            return {"days": [], "by_city": [], "by_category": []}
        rows = conn.execute(
            # Xét theo sự cố, không theo luật: số liệu lạ mà người phụ trách đã đóng với lý do
            # "không phải lỗi" thì luật vẫn không đạt, nhưng số đó tin được.
            # FULL JOIN vì bảng doanh thu chỉ có tới ngày của đơn cuối cùng: file đơn hàng mới nhất
            # không tới thì ngày đó chỉ còn dấu vết là sự cố, và vẫn phải hiện ra.
            """SELECT * FROM (
                   SELECT coalesce(r.order_date, i.business_date) AS order_date,
                          coalesce(r.completed_orders, 0) AS completed_orders,
                          round(coalesce(r.revenue, 0)) AS revenue,
                          round(coalesce(r.paid_amount, 0)) AS paid_amount, to_jsonb(i) AS incident,
                          CASE WHEN i.status <> 'resolved' THEN 'suspect'
                               WHEN i.status IS NULL AND NOT EXISTS (
                                   SELECT FROM ops.check_result c
                                   WHERE c.business_date = r.order_date) THEN 'unchecked'
                               ELSE 'ok' END AS trust
                   FROM mart.agg_daily_revenue r
                   FULL JOIN ops.incident i ON i.business_date = r.order_date
                   ORDER BY 1 DESC LIMIT %s
               ) AS latest ORDER BY order_date""",
            (days,),
        ).fetchall()
        trusted = [row["order_date"] for row in rows if row["trust"] == "ok"]
        shares = {"city": [], "category": []}
        if _exists(conn, "mart.agg_daily_sales"):
            for column in shares:
                shares[column] = conn.execute(
                    sql.SQL(
                        """SELECT {} AS name, round(sum(revenue)) AS revenue
                           FROM mart.agg_daily_sales WHERE order_date = ANY(%s)
                           GROUP BY 1 ORDER BY 2 DESC, 1"""
                    ).format(sql.Identifier(column)),
                    (trusted,),
                ).fetchall()
    return {
        "days": rows,
        "by_city": _largest(shares["city"], "Các nơi khác"),
        "by_category": _largest(shares["category"], "Các nhóm khác"),
    }


def _largest(shares: list[dict[str, Any]], rest_name: str, limit: int = 8) -> list[dict[str, Any]]:
    """Giữ các mục lớn nhất, gộp phần còn lại: dữ liệu thật có thể có hàng nghìn thành phố."""
    if len(shares) <= limit:
        return shares
    rest = sum(share["revenue"] for share in shares[limit - 1 :])
    return [*shares[: limit - 1], {"name": rest_name, "revenue": rest}]


@app.get("/api/changes", response_model=models.Changes)
def list_changes(limit: Annotated[int, Query(ge=1, le=200)] = 30) -> Any:
    """So mỗi phiên bản với phiên bản ngay trước nó. Phiên bản đầu tiên không phải là thay đổi."""
    with connect() as conn:
        if not _exists(conn, "mart.dim_customer_history"):
            return {"prices": [], "cities": []}
        prices = conn.execute(
            """SELECT * FROM (
                   SELECT valid_from AS changed_on, product_id, product_name,
                          round(lag(unit_price) OVER versions) AS old_price,
                          round(unit_price) AS new_price
                   FROM mart.dim_product_history
                   WINDOW versions AS (PARTITION BY product_id ORDER BY valid_from)
               ) AS versions WHERE old_price <> new_price
               ORDER BY changed_on DESC, product_id LIMIT %s""",
            (limit,),
        ).fetchall()
        cities = conn.execute(
            """SELECT * FROM (
                   SELECT valid_from AS changed_on, customer_id, full_name,
                          lag(city) OVER versions AS old_city, city AS new_city
                   FROM mart.dim_customer_history
                   WINDOW versions AS (PARTITION BY customer_id ORDER BY valid_from)
               ) AS versions WHERE old_city <> new_city
               ORDER BY changed_on DESC, customer_id LIMIT %s""",
            (limit,),
        ).fetchall()
    return {"prices": prices, "cities": cities}


def _exists(conn: DictConnection, table: str) -> bool:
    return conn.execute("SELECT to_regclass(%s) AS found", (table,)).fetchone()["found"] is not None


@app.get("/api/reviews/totals", response_model=list[models.ReviewTotals])
def get_review_totals() -> Any:
    """Người duyệt đồng ý với agent bao nhiêu lần, tính riêng từng model và phiên bản prompt."""
    with connect() as conn:
        return conn.execute(
            """SELECT model, prompt_version, count(*) AS concluded,
                      count(*) FILTER (WHERE verdict = 'confirmed') AS confirmed,
                      count(*) FILTER (WHERE verdict = 'rejected') AS rejected
               FROM ops.investigation LEFT JOIN ops.review USING (investigation_id)
               WHERE status = 'done'
               GROUP BY model, prompt_version ORDER BY max(investigation_id) DESC"""
        ).fetchall()


@app.get("/api/eval/runs", response_model=list[models.EvalRun])
def list_eval_runs() -> Any:
    with connect() as conn:
        return list_runs(conn)


@app.get("/api/eval/runs/{run_id}", response_model=models.EvalRunDetail)
def get_eval_run(run_id: int) -> Any:
    with connect() as conn:
        run = next((run for run in list_runs(conn) if run["run_id"] == run_id), None)
        if run is None:
            raise ApiError(404, "not_found", f"Không có lượt đánh giá #{run_id}")
        results = list_results(conn, run_id)
        by_fault_type = totals_by(conn, run_id, "fault_type")
        pairs = pair_totals(conn, run_id)
        stable = stability(conn, run_id)
    return run | stable | {"results": results, "by_fault_type": by_fault_type, "pairs": pairs}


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
        incident = _find_incident(conn, incident_id)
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
        similar = _similar_incidents(conn, incident_id)
        resolved_by = _name_of(conn, incident["resolved_by"])
    return incident | {
        "resolved_by": resolved_by,
        "checks": checks,
        "similar": similar,
        "affected_tables": _mart_tables_after({check["table_name"] for check in checks}),
        "investigations": investigations,
    }


def _similar_incidents(conn: DictConnection, incident_id: int) -> list[dict[str, Any]]:
    """Sự cố khác có đúng bộ luật không đạt này, kèm kết luận người duyệt đã xác nhận."""
    return conn.execute(
        """WITH pattern AS (
               SELECT incident_id, array_agg(DISTINCT rule ORDER BY rule) AS failed
               FROM ops.incident_check JOIN ops.check_result USING (check_id),
                    concat(check_name, ' ', table_name) AS rule
               GROUP BY incident_id
           )
           SELECT DISTINCT ON (business_date)
                  incident_id, business_date, root_cause_type, root_cause_table
           FROM pattern
           JOIN ops.incident USING (incident_id)
           JOIN ops.investigation USING (incident_id)
           JOIN ops.review USING (investigation_id)
           WHERE verdict = 'confirmed' AND root_cause_type <> 'inconclusive'
             AND incident_id <> %(id)s
             AND failed = (SELECT failed FROM pattern WHERE incident_id = %(id)s)
           ORDER BY business_date DESC, investigation_id DESC
           LIMIT 3""",
        {"id": incident_id},
    ).fetchall()


def _mart_tables_after(tables: set[str]) -> list[str]:
    try:
        lineage = load_lineage()
    except ManifestMissingError:
        return []  # dbt chưa chạy: vẫn xem được sự cố, chỉ thiếu phần này
    return [
        node.name
        for node in lineage.values()
        if node.schema == "mart"
        and (node.name in tables or tables & {p.name for p in upstream_of(lineage, node.name)})
    ]


@app.post(
    "/api/incidents/{incident_id}/investigations",
    response_model=models.InvestigationStarted,
    status_code=202,
)
def create_investigation(incident_id: int, background: BackgroundTasks, account: SignedIn) -> Any:
    try:
        llm = create_llm_client(get_settings())
        with connect() as conn:
            investigation_id = start_investigation(
                conn, incident_id, llm.model, started_by=account["account_id"]
            )
    except LLMError as error:
        raise ApiError(503, "llm_not_configured", str(error)) from error
    except IncidentNotFoundError as error:
        raise ApiError(404, "not_found", str(error)) from error
    except AlreadyRunningError as error:
        raise ApiError(409, "already_running", str(error)) from error
    except IncidentClosedError as error:
        raise ApiError(409, f"incident_{error.status}", str(error)) from error
    # Chạy trong thread pool sau khi đã trả 202.
    background.add_task(run_investigation, investigation_id, llm)
    return {"investigation_id": investigation_id}


@app.put("/api/incidents/{incident_id}/resolution", response_model=models.IncidentSummary)
def resolve_incident(incident_id: int, body: models.ResolutionRequest, account: SignedIn) -> Any:
    """Người dùng tự đóng một sự cố không cần sửa dữ liệu, ví dụ doanh số giảm thật.

    Sự cố do dữ liệu hỏng thì không cần gọi: sửa dữ liệu xong, bước kiểm tra tự đóng nó.
    """
    with connect() as conn:
        incident = conn.execute(
            """UPDATE ops.incident
               SET status = 'resolved', resolved_at = now(), resolution_note = %s, resolved_by = %s
               WHERE incident_id = %s AND status NOT IN ('investigating', 'resolved')
               RETURNING *""",
            (body.note, account["account_id"], incident_id),
        ).fetchone()
        if incident is None:
            if _find_incident(conn, incident_id)["status"] == "investigating":
                raise ApiError(409, "already_running", "Sự cố đang được điều tra")
            raise ApiError(409, "incident_resolved", f"Sự cố #{incident_id} đã được xử lý xong")
    return incident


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
        if review:
            review["reviewed_by"] = _name_of(conn, review["reviewed_by"])
        started_by = _name_of(conn, investigation["started_by"])
    return investigation | {"steps": steps, "review": review, "started_by": started_by}


@app.put("/api/investigations/{investigation_id}/review", response_model=models.Review)
def review_investigation(
    investigation_id: int, body: models.ReviewRequest, account: SignedIn
) -> Any:
    """Ghi ý kiến của người duyệt. Không sửa dữ liệu nào trong raw, staging hay mart."""
    with connect() as conn:
        investigation = _find_investigation(conn, investigation_id)
        if investigation["status"] != "done":
            raise ApiError(409, "not_finished", "Chỉ duyệt được lần điều tra đã có kết luận")
        review = conn.execute(
            """INSERT INTO ops.review (investigation_id, verdict, note, reviewed_by)
               VALUES (%s, %s, %s, %s)
               ON CONFLICT (investigation_id) DO UPDATE
               SET verdict = excluded.verdict, note = excluded.note, reviewed_at = now(),
                   reviewed_by = excluded.reviewed_by
               RETURNING *""",
            (investigation_id, body.verdict, body.note, account["account_id"]),
        ).fetchone()
        # Trạng thái sự cố đi theo lần điều tra mới nhất, duyệt lại lần cũ thì không đổi.
        # Sự cố đã xử lý, hoặc đã mở lại vì dữ liệu đổi, cũng không đổi theo ý kiến về kết luận cũ.
        conn.execute(
            """UPDATE ops.incident SET status = %s
               WHERE incident_id = %s AND status IN ('awaiting_review', 'confirmed', 'rejected')
                 AND NOT EXISTS (
                   SELECT 1 FROM ops.investigation
                   WHERE incident_id = %s AND investigation_id > %s)""",
            (
                body.verdict,
                investigation["incident_id"],
                investigation["incident_id"],
                investigation_id,
            ),
        )
    return review | {"reviewed_by": account["full_name"]}


POLL_SECONDS = 0.5
PING_SECONDS = 15


@app.get(
    "/api/investigations/{investigation_id}/events",
    response_class=StreamingResponse,
    responses={200: {"content": {"text/event-stream": {}}, "description": "step, done, failed"}},
)
def investigation_events(
    investigation_id: int, last_event_id: Annotated[int, Header()] = 0
) -> StreamingResponse:
    """Phát các bước ngay khi chúng được ghi vào database.

    Trình duyệt tự kết nối lại và gửi `Last-Event-ID`, nên không mất và không lặp bước nào.
    """
    with connect() as conn:
        _find_investigation(conn, investigation_id)
    return StreamingResponse(
        _event_stream(investigation_id, last_event_id),
        media_type="text/event-stream",
        headers={"Cache-Control": "no-cache"},
    )


async def _event_stream(investigation_id: int, last_step: int) -> AsyncIterator[str]:
    # Hỏi database định kỳ thay vì truyền tin trong bộ nhớ: đơn giản, và thấy được cả
    # lần điều tra chạy bằng CLI ở tiến trình khác.
    waited = 0.0
    while True:
        status, steps = await run_in_threadpool(_new_steps, investigation_id, last_step)
        for step in steps:
            last_step = step.step_no
            yield f"id: {last_step}\nevent: step\ndata: {step.model_dump_json()}\n\n"
        if status != "running":
            yield f"event: {status}\ndata: {{}}\n\n"
            return
        await asyncio.sleep(POLL_SECONDS)
        waited += POLL_SECONDS
        if waited >= PING_SECONDS:
            waited = 0.0
            yield ": ping\n\n"  # giữ kết nối khi LLM suy nghĩ lâu


def _new_steps(investigation_id: int, last_step: int) -> tuple[str, list[models.Step]]:
    with connect() as conn:
        # Đọc trạng thái trước: nếu đã xong thì chắc chắn mọi bước đều đã được ghi.
        row = conn.execute(
            "SELECT status FROM ops.investigation WHERE investigation_id = %s",
            (investigation_id,),
        ).fetchone()
        steps = conn.execute(
            "SELECT * FROM ops.agent_step WHERE investigation_id = %s AND step_no > %s"
            " ORDER BY step_no",
            (investigation_id, last_step),
        ).fetchall()
    status = row["status"] if row else "failed"  # bản ghi bị xóa do reset dữ liệu
    return status, [models.Step.model_validate(step) for step in steps]


@app.get("/api/lineage", response_model=models.Lineage)
def get_lineage() -> Any:
    try:
        lineage = load_lineage()
    except ManifestMissingError as error:
        raise ApiError(503, "manifest_missing", str(error)) from error
    with connect() as conn:
        latest = latest_check_run(conn)
        failing = conn.execute(
            """SELECT check_name, table_name, incident_id FROM ops.check_result
               LEFT JOIN ops.incident_check USING (check_id)
               WHERE run_id = %s AND NOT passed ORDER BY check_id""",
            (latest["run_id"] if latest else None,),
        ).fetchall()
    failing_tables = {check["table_name"] for check in failing}
    nodes = [
        {
            "name": node.name,
            "layer": node.schema,
            "description": node.description,
            "sql": node.sql,
            "depends_on": node.depends_on,
            "failing_checks": [check for check in failing if check["table_name"] == node.name],
            "affected_by": [
                parent.name
                for parent in upstream_of(lineage, node.name)
                if parent.name in failing_tables
            ],
        }
        for node in lineage.values()
    ]
    edges = [
        {"source": parent, "target": node.name}
        for node in lineage.values()
        for parent in node.depends_on
    ]
    return {"business_date": latest and latest["business_date"], "nodes": nodes, "edges": edges}


def latest_check_run(conn: DictConnection) -> dict[str, Any] | None:
    """Lần kiểm tra mới nhất của ngày dữ liệu mới nhất."""
    return conn.execute(
        """SELECT run_id, business_date FROM ops.check_result
           ORDER BY business_date DESC, check_id DESC LIMIT 1"""
    ).fetchone()


def _name_of(conn: DictConnection, account_id: int | None) -> str | None:
    if account_id is None:
        return None
    return conn.execute(
        "SELECT full_name FROM auth.account WHERE account_id = %s", (account_id,)
    ).fetchone()["full_name"]


def _find_incident(conn: DictConnection, incident_id: int) -> dict[str, Any]:
    row = conn.execute(
        "SELECT * FROM ops.incident WHERE incident_id = %s", (incident_id,)
    ).fetchone()
    if row is None:
        raise ApiError(404, "not_found", f"Không có sự cố #{incident_id}")
    return row


def _find_investigation(conn: DictConnection, investigation_id: int) -> dict[str, Any]:
    row = conn.execute(
        "SELECT * FROM ops.investigation WHERE investigation_id = %s", (investigation_id,)
    ).fetchone()
    if row is None:
        raise ApiError(404, "not_found", f"Không có lần điều tra #{investigation_id}")
    return row
