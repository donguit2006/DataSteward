"""Lớp kiểm tra SQL trước khi chạy.

Đây là lớp đầu tiên, giúp từ chối sớm và trả về thông báo rõ ràng để LLM tự sửa.
Ranh giới thật sự là quyền của user chỉ đọc trong PostgreSQL.
"""

import re

import sqlglot
from sqlglot import exp
from sqlglot.errors import SqlglotError

READABLE_TABLES = {
    "ops": {"load_history", "schema_snapshot", "check_result"},
    "raw": None,  # None: mọi bảng trong schema
    "staging": None,
    "mart": None,
}

# Into: SELECT ... INTO tạo bảng. Lock: SELECT ... FOR UPDATE. Command: câu sqlglot không hiểu.
FORBIDDEN_NODES = (
    exp.DML,
    exp.DDL,
    exp.Drop,
    exp.Alter,
    exp.TruncateTable,
    exp.Set,
    exp.Copy,
    exp.Command,
    exp.Into,
    exp.Lock,
)

# Hàm hệ thống: set_config tắt được timeout, *_to_xml chạy được chuỗi SQL bất kỳ,
# pg_* và lo_* chạm tới server.
FORBIDDEN_FUNCTION = re.compile(r"^(pg_|lo_|dblink|set_config$|current_setting$|.*_to_xml)", re.I)


class UnsafeQueryError(Exception):
    pass


def check_query(query: str) -> None:
    """Ném UnsafeQueryError nếu không phải đúng một câu SELECT trên các bảng được phép."""
    try:
        statements = sqlglot.parse(query, read="postgres")
    except SqlglotError as error:
        raise UnsafeQueryError(f"SQL sai cú pháp: {error}") from error
    statements = [statement for statement in statements if statement is not None]
    if len(statements) != 1:
        raise UnsafeQueryError("Chỉ được gửi đúng một câu lệnh")
    statement = statements[0]
    if not isinstance(statement, exp.Select | exp.SetOperation | exp.Subquery):
        raise UnsafeQueryError("Chỉ chấp nhận SELECT hoặc WITH ... SELECT")

    cte_names = {cte.alias_or_name.lower() for cte in statement.find_all(exp.CTE)}
    for node in statement.walk():
        if isinstance(node, exp.Select | exp.SetOperation | exp.Subquery):
            continue  # các class này cũng kế thừa DML trong sqlglot
        if isinstance(node, FORBIDDEN_NODES):
            raise UnsafeQueryError(f"Không được dùng {node.key.upper()}")
        if isinstance(node, exp.Func):
            name = node.name if isinstance(node, exp.Anonymous) else node.sql_name()
            if FORBIDDEN_FUNCTION.match(name):
                raise UnsafeQueryError(f"Không được gọi hàm {name}")
        if isinstance(node, exp.Table) and isinstance(node.this, exp.Identifier):
            _check_table(node, cte_names)


def _check_table(table: exp.Table, cte_names: set[str]) -> None:
    schema, name = table.db.lower(), table.name.lower()
    if not schema:
        if name in cte_names:
            return
        raise UnsafeQueryError(f"Hãy ghi đủ schema cho bảng {name}, ví dụ staging.{name}")
    allowed = READABLE_TABLES.get(schema, set())
    if table.catalog or (allowed is not None and name not in allowed):
        raise UnsafeQueryError(f"Không được đọc {schema}.{name}")
