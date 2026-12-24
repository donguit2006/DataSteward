"""Công cụ của agent. Mọi truy vấn đều đi qua kết nối chỉ đọc."""

import math
from collections.abc import Callable
from dataclasses import dataclass
from datetime import date
from typing import Any

import psycopg
from psycopg.rows import tuple_row
from pydantic import BaseModel, ValidationError

from datasteward.agent.schemas import (
    Conclusion,
    DiffSchemaArgs,
    GetLineageArgs,
    GetLoadHistoryArgs,
    GetModelSqlArgs,
    RunSqlArgs,
)
from datasteward.agent.sql_guard import UnsafeQueryError, check_query
from datasteward.checks.rules import compare_schemas, schema_of_latest_load
from datasteward.db import connect_agent
from datasteward.generator.sales import TABLES
from datasteward.lineage import load_lineage, upstream_of

MAX_ROWS = 100
MAX_CELL_LENGTH = 500

SUBMIT_TOOL = "submit_conclusion"


class ToolError(Exception):
    """Lỗi LLM có thể tự sửa: sai tham số, SQL sai, bảng không tồn tại."""


def run_sql(args: RunSqlArgs, incident_date: date) -> dict[str, Any]:
    try:
        check_query(args.query)
    except UnsafeQueryError as error:
        raise ToolError(str(error)) from error
    try:
        # Cursor phía server: PostgreSQL chỉ gửi số dòng được lấy, không phải cả bảng.
        with (
            connect_agent() as conn,
            conn.cursor(name="agent_query", row_factory=tuple_row) as cursor,
        ):
            cursor.execute(args.query)
            rows = cursor.fetchmany(MAX_ROWS + 1)
            columns = [column.name for column in cursor.description or []]
    except psycopg.Error as error:
        raise ToolError(f"PostgreSQL báo lỗi: {error}") from error
    return {
        "columns": columns,
        "rows": [[_to_json(value) for value in row] for row in rows[:MAX_ROWS]],
        "truncated": len(rows) > MAX_ROWS,
    }


def get_lineage(args: GetLineageArgs, incident_date: date) -> dict[str, Any]:
    lineage = load_lineage()
    if args.table not in lineage:
        raise ToolError(f"Không có bảng {args.table}. Các bảng: {', '.join(lineage)}")
    return {
        "table": args.table,
        "depends_on": lineage[args.table].depends_on,
        "upstream": [
            {"table": node.name, "depends_on": node.depends_on}
            for node in upstream_of(lineage, args.table)
        ],
    }


def get_load_history(args: GetLoadHistoryArgs, incident_date: date) -> dict[str, Any]:
    tables = list(TABLES) if args.table is None else [raw_table(args.table)]
    with connect_agent() as conn:
        rows = conn.execute(
            """SELECT load_id, 'raw.' || source_table AS table, business_date, status, row_count,
                      left(checksum, 12) AS checksum, file_name, error, loaded_at
               FROM ops.load_history
               WHERE source_table = ANY(%s)
                 AND business_date <= %s AND business_date > %s::date - %s
               ORDER BY load_id""",
            (tables, incident_date, incident_date, args.days),
        ).fetchall()
    return {"loads": [{key: _to_json(value) for key, value in row.items()} for row in rows]}


def diff_schema(args: DiffSchemaArgs, incident_date: date) -> dict[str, Any]:
    table = raw_table(args.table)
    with connect_agent() as conn:
        current = schema_of_latest_load(conn, table, "=", args.business_date)
        previous = schema_of_latest_load(conn, table, "<", args.business_date)
    if current is None or previous is None:
        missing = "trong ngày này" if current is None else "trước ngày này"
        raise ToolError(f"raw.{table} không có lần nạp thành công nào {missing}")
    return compare_schemas(previous, current) | {"current": current}


def get_model_sql(args: GetModelSqlArgs, incident_date: date) -> dict[str, Any]:
    lineage = load_lineage()
    models = {node.name.split(".")[1]: node for node in lineage.values() if node.sql}
    model = models.get(args.model.split(".")[-1])
    if model is None:
        raise ToolError(f"Không có model {args.model}. Các model: {', '.join(models)}")
    return {"model": model.name, "sql": model.sql}


@dataclass
class Tool:
    description: str
    args_model: type[BaseModel]
    run: Callable[[Any, date], dict[str, Any]] | None  # None: vòng lặp tự xử lý


TOOLS = {
    "run_sql": Tool(
        "Chạy một câu SELECT chỉ đọc trên raw, staging, mart và ba bảng ops.load_history, "
        f"ops.schema_snapshot, ops.check_result. Trả về tối đa {MAX_ROWS} dòng.",
        RunSqlArgs,
        run_sql,
    ),
    "get_lineage": Tool(
        "Các bảng thượng nguồn mà một bảng phụ thuộc vào.", GetLineageArgs, get_lineage
    ),
    "get_load_history": Tool(
        "Các lần nạp file đến ngày sự cố, của một bảng raw hoặc mọi bảng raw: checksum, số dòng, "
        "trạng thái. "
        "Lần nạp `replaced` đã bị lần nạp sau thay, không còn dòng nào trong raw.",
        GetLoadHistoryArgs,
        get_load_history,
    ),
    "diff_schema": Tool(
        "So cột và kiểu dữ liệu của file trong một ngày với lần nạp trước đó.",
        DiffSchemaArgs,
        diff_schema,
    ),
    "get_model_sql": Tool("SQL của một model dbt.", GetModelSqlArgs, get_model_sql),
    SUBMIT_TOOL: Tool(
        "Nộp kết luận và kết thúc điều tra. Mỗi bằng chứng phải trỏ tới số thứ tự của một bước "
        "đã chạy thành công.",
        Conclusion,
        None,
    ),
}


def parse_args(tool_name: str, arguments: dict[str, Any]) -> BaseModel:
    if tool_name not in TOOLS:
        raise ToolError(f"Không có công cụ {tool_name}. Các công cụ: {', '.join(TOOLS)}")
    try:
        return TOOLS[tool_name].args_model.model_validate(arguments)
    except ValidationError as error:
        problems = [f"{'.'.join(map(str, e['loc']))}: {e['msg']}" for e in error.errors()]
        raise ToolError("Tham số không hợp lệ. " + "; ".join(problems)) from error


def run_tool(tool_name: str, args: BaseModel, incident_date: date) -> dict[str, Any]:
    return TOOLS[tool_name].run(args, incident_date)


def raw_table(name: str) -> str:
    table = name.removeprefix("raw.")
    if table not in TABLES:
        raise ToolError(f"{name} không phải bảng raw. Các bảng: raw.{', raw.'.join(TABLES)}")
    return table


def _to_json(value: Any) -> Any:
    """Đổi về kiểu JSON lưu được: số thập phân và ngày thành chuỗi, ô quá dài bị cắt."""
    if value is None or isinstance(value, bool | int):
        return value
    if isinstance(value, float) and math.isfinite(value):
        return value
    text = str(value)
    if len(text) > MAX_CELL_LENGTH:
        return text[:MAX_CELL_LENGTH] + f"... (cắt bớt, dài {len(text)} ký tự)"
    return text
