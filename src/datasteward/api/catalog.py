"""Danh mục dữ liệu: có những bảng nào, mỗi cột nghĩa là gì, và luật nào đang canh."""

from collections import defaultdict
from typing import Any

from fastapi import APIRouter
from psycopg import sql

from datasteward.api import models
from datasteward.api.errors import ApiError
from datasteward.db import DictConnection, connect
from datasteward.lineage import ManifestMissingError, TableNode, load_lineage

router = APIRouter()


@router.get("/api/tables", response_model=list[models.TableInfo])
def list_tables() -> Any:
    try:
        lineage = load_lineage()
    except ManifestMissingError as error:
        raise ApiError(503, "manifest_missing", str(error)) from error
    with connect() as conn:
        types = _column_types(conn)
        rows = _row_counts(conn, lineage)
        checks = conn.execute(
            """SELECT table_name, check_name, passed, observed_value, expected
               FROM ops.check_result WHERE run_id = (
                   SELECT run_id FROM ops.check_result
                   ORDER BY business_date DESC, check_id DESC LIMIT 1)
               ORDER BY check_id"""
        ).fetchall()
    return [
        {
            "name": table.name,
            "layer": table.schema,
            "description": table.description,
            "rows": rows.get(table.name),
            "columns": [
                {
                    "name": column,
                    "type": types[table.name].get(column),
                    "description": table.columns.get(column, ""),
                    "tests": table.tests.get(column, []),
                }
                # Cột có trong mô tả mà dữ liệu không có thì vẫn kể ra ở cuối.
                for column in dict.fromkeys([*types[table.name], *table.columns])
            ],
            "checks": [check for check in checks if check["table_name"] == table.name],
        }
        for table in lineage.values()
    ]


def _column_types(conn: DictConnection) -> dict[str, dict[str, str]]:
    """Kiểu của từng cột. Bảng raw giữ cả dòng trong một ô JSONB, nên lấy theo file nạp gần nhất."""
    rows = conn.execute(
        """SELECT table_schema || '.' || table_name AS name, column_name, data_type,
                  ordinal_position AS position
           FROM information_schema.columns WHERE table_schema IN ('staging', 'mart')
           UNION ALL
           SELECT 'raw.' || source_table, column_name, data_type, position
           FROM ops.schema_snapshot JOIN (
               SELECT DISTINCT ON (source_table) source_table, load_id FROM ops.load_history
               WHERE status = 'success' ORDER BY source_table, business_date DESC, load_id DESC
           ) AS latest USING (load_id)
           ORDER BY name, position"""
    ).fetchall()
    types: dict[str, dict[str, str]] = defaultdict(dict)
    for row in rows:
        types[row["name"]][row["column_name"]] = row["data_type"]
    return types


def _row_counts(conn: DictConnection, lineage: dict[str, TableNode]) -> dict[str, int]:
    loaded = conn.execute(
        """SELECT 'raw.' || source_table AS name, sum(row_count) AS rows
           FROM ops.load_history WHERE status = 'success' GROUP BY 1"""
    ).fetchall()
    counts = {row["name"]: row["rows"] for row in loaded}
    for table in lineage.values():
        if table.schema == "staging":  # view, mỗi dòng ứng với đúng một dòng raw
            counts[table.name] = counts.get(table.depends_on[0], 0)
        elif table.schema == "mart":
            found = conn.execute("SELECT to_regclass(%s) AS name", (table.name,)).fetchone()
            if found["name"]:
                name = sql.Identifier(*table.name.split("."))
                query = sql.SQL("SELECT count(*) AS n FROM {}").format(name)
                counts[table.name] = conn.execute(query).fetchone()["n"]
    return counts
