"""Client giả: đi theo kịch bản viết sẵn, KHÔNG phải LLM.

Dùng để test vòng lặp và xem thử giao diện khi chưa có API key. Nó gọi công cụ thật trên dữ
liệu thật, nhưng thứ tự điều tra do con người viết ra. Không được dùng để báo cáo kết quả
đánh giá; `datasteward eval` từ chối client này.
"""

import json
import re
import time
from collections.abc import Generator
from typing import Any

from datasteward.agent.llm import (
    LLMResponse,
    Message,
    ToolCall,
    ToolResultMessage,
    ToolSpec,
    UserMessage,
)

SCRIPTED_MODEL = "scripted-demo"

# Mỗi lần yield là một lệnh gọi công cụ, nhận lại kết quả của lệnh đó.
Plan = Generator[tuple[str, dict[str, Any]], dict[str, Any], None]


class ScriptedClient:
    model = SCRIPTED_MODEL

    def __init__(self, delay_seconds: float = 0) -> None:
        self.delay_seconds = delay_seconds

    def complete(self, system: str, messages: list[Message], tools: list[ToolSpec]) -> LLMResponse:
        time.sleep(self.delay_seconds)  # chậm lại để xem được từng bước hiện ra trên web
        first = messages[0]
        assert isinstance(first, UserMessage)
        incident = json.loads(re.search(r"<incident>(.*)</incident>", first.text, re.S).group(1))

        # Client không giữ trạng thái: mỗi lượt đi lại kịch bản từ đầu với các kết quả đã có.
        plan = _investigate(incident)
        name, arguments = next(plan)
        results = [m for m in messages if isinstance(m, ToolResultMessage)]
        for result in results:
            body = result.content.split("\n", 1)[1]
            name, arguments = plan.send({"error": body} if result.is_error else json.loads(body))
        call = ToolCall(f"call_{len(results) + 1}", name, arguments)
        return LLMResponse("", [call], input_tokens=0, output_tokens=0)


def _investigate(incident: dict[str, Any]) -> Plan:
    day = incident["business_date"]
    failed: dict[str, list[str]] = {}
    for check in incident["failed_checks"]:
        failed.setdefault(check["check_name"], []).append(check["table_name"])

    first_table = incident["failed_checks"][0]["table_name"]
    yield _call("get_lineage", "Xem cảnh báo này có thể bắt nguồn từ đâu", table=first_table)

    if "file_loaded" in failed:
        yield from _file_not_loaded(failed["file_loaded"][0], day)
    elif "schema_match" in failed:
        yield from _schema_change(failed["schema_match"][0], day)
    elif "row_count_daily" in failed:
        yield from _row_count(failed["row_count_daily"][0], day)
    elif "avg_amount_daily" in failed:
        yield from _unit_error(failed["avg_amount_daily"][0], day)
    elif "fk_order_customer" in failed:
        yield from _orphan_key(day)
    yield _inconclusive("Không có kịch bản cho tổ hợp cảnh báo này.")


def _file_not_loaded(table: str, day: str) -> Plan:
    history = yield _call(
        "get_load_history", "File không tới hoặc không đọc được", table=table, days=8
    )
    today = [load for load in history["loads"] if load["business_date"] == day]
    reason = today[-1]["error"] if today else "chưa nạp lần nào"
    yield _submit(
        "missing_data",
        table,
        f"File {table} ngày {day} chưa dùng được: {reason}.",
        [(2, f"Lần nạp gần nhất của ngày này: {reason}")],
        "Yêu cầu bên cung cấp gửi lại file đúng rồi nạp lại ngày này.",
    )


def _schema_change(table: str, day: str) -> Plan:
    diff = yield _call("diff_schema", "Nguồn đã đổi cấu trúc file", table=table, business_date=day)
    sample = yield _call(
        "run_sql",
        "Xem giá trị thật trong file của ngày lỗi",
        query=f"SELECT data FROM {table} JOIN ops.load_history USING (load_id)"
        f" WHERE business_date = '{day}' ORDER BY row_num LIMIT 3",
    )
    changes = json.dumps(
        {key: diff[key] for key in ("added", "removed", "type_changed") if diff[key]},
        ensure_ascii=False,
    )
    yield _submit(
        "schema_change",
        table,
        f"File {table} ngày {day} có cấu trúc khác lần nạp trước: {changes}. "
        "staging không ép kiểu được nên cột liên quan thành NULL.",
        [(2, f"Khác biệt cấu trúc: {changes}"), (3, f"Dòng mẫu: {sample['rows'][0][0]}")],
        "Xác nhận thay đổi với bên cung cấp, sửa model staging đọc cấu trúc mới rồi chạy lại dbt.",
    )


def _row_count(table: str, day: str) -> Plan:
    history = yield _call(
        "get_load_history", "File bị nạp trùng hoặc đến thiếu dòng", table=table, days=8
    )
    loads = [load for load in history["loads"] if load["status"] == "success"]
    today = [load for load in loads if load["business_date"] == day]
    before = [load["row_count"] for load in loads if load["business_date"] != day]
    usual = sorted(before)[len(before) // 2]

    if len({load["checksum"] for load in today}) < len(today):
        count = yield _call(
            "run_sql",
            "Cùng nội dung xuất hiện nhiều lần trong raw",
            query=f"SELECT load_id, count(*) AS rows FROM {table}"
            f" JOIN ops.load_history USING (load_id) WHERE business_date = '{day}'"
            " GROUP BY load_id ORDER BY load_id",
        )
        yield _submit(
            "duplicate_load",
            table,
            f"File {table} ngày {day} được nạp thành công {len(today)} lần với cùng checksum, "
            "nên mỗi dòng bị nhân lên bấy nhiêu lần ở staging và mart.",
            [
                (2, f"{len(today)} lần nạp cùng checksum {today[0]['checksum']}"),
                (3, f"Số dòng theo load_id: {count['rows']}"),
            ],
            "Nạp lại ngày này bằng lệnh ingest, không dùng --force: bản mới thay cho cả "
            f"{len(today)} lần nạp. Sau đó chạy lại dbt và kiểm tra vì sao file bị nạp lại.",
        )
    elif today and today[0]["row_count"] < usual * 0.6:
        others = yield _call(
            "run_sql",
            "Các bảng khác cùng ngày vẫn đủ dòng, nên chỉ file này bị thiếu",
            query="SELECT source_table, row_count FROM ops.load_history"
            f" WHERE business_date = '{day}' AND status = 'success' ORDER BY source_table",
        )
        yield _submit(
            "missing_data",
            table,
            f"File {table} ngày {day} chỉ có {today[0]['row_count']} dòng, trong khi ngày "
            f"thường khoảng {usual}. Các file khác trong ngày vẫn bình thường.",
            [
                (2, f"Hôm nay {today[0]['row_count']} dòng, trung vị các ngày trước {usual}"),
                (3, f"Số dòng các file cùng ngày: {others['rows']}"),
            ],
            "Yêu cầu bên cung cấp gửi lại file đầy đủ rồi nạp lại ngày này.",
        )
    yield _inconclusive("Số dòng bất thường nhưng không thấy nạp trùng hay thiếu file.")


def _unit_error(table: str, day: str) -> Plan:
    column = "total_amount" if table.endswith("stg_orders") else "amount"
    averages = yield _call(
        "run_sql",
        "Số tiền bị lệch theo một hệ số cố định",
        query=f"SELECT business_date, round(avg({column})) AS average FROM {table}"
        " JOIN ops.load_history USING (load_id)"
        f" WHERE business_date <= '{day}' GROUP BY 1 ORDER BY 1 DESC LIMIT 4",
    )
    compare = yield _call(
        "run_sql",
        "So tiền của từng đơn với tổng tiền các dòng hàng",
        query=f"WITH items AS (SELECT order_id, sum(quantity * unit_price) AS item_total"
        f" FROM staging.stg_order_items GROUP BY order_id)"
        f" SELECT round(item_total / {column}) AS ratio, count(*) AS orders"
        f" FROM {table} JOIN items USING (order_id) JOIN ops.load_history USING (load_id)"
        f" WHERE business_date = '{day}' GROUP BY 1 ORDER BY 2 DESC",
    )
    if compare["rows"] and compare["rows"][0][0] == "1000":
        source = table.replace("staging.stg_", "raw.")
        yield _submit(
            "unit_error",
            source,
            f"Số tiền trong {source} ngày {day} nhỏ hơn tổng dòng hàng đúng 1000 lần ở "
            f"{compare['rows'][0][1]} đơn, tức là nguồn gửi đơn vị nghìn đồng.",
            [
                (2, f"Trung bình theo ngày: {averages['rows']}"),
                (3, f"Tỷ lệ tổng dòng hàng trên số tiền và số đơn: {compare['rows']}"),
            ],
            "Xác nhận đơn vị với bên cung cấp, xin file đúng đơn vị VND rồi nạp lại.",
        )
    if [row[0] for row in compare["rows"]] == ["1"]:
        yield _submit(
            "not_an_error",
            None,
            f"Số tiền trung bình ngày {day} khác hẳn ngày thường, nhưng tiền của cả "
            f"{compare['rows'][0][1]} đơn đều khớp tổng dòng hàng. Đây là thay đổi về giá hoặc "
            "số lượng bán, không phải lỗi dữ liệu.",
            [
                (2, f"Trung bình theo ngày: {averages['rows']}"),
                (3, f"Tỷ lệ tổng dòng hàng trên số tiền và số đơn: {compare['rows']}"),
            ],
            "Không cần sửa dữ liệu. Hỏi bộ phận bán hàng có chương trình nào trong ngày này.",
        )
    yield _inconclusive("Số tiền trung bình lệch nhưng không theo hệ số cố định.")


def _orphan_key(day: str) -> Plan:
    history = yield _call(
        "get_load_history", "File khách hàng trong ngày bị thiếu", table="raw.customers", days=8
    )
    orphans = yield _call(
        "run_sql",
        "Các khách hàng bị thiếu có phải khách mới không",
        query="SELECT min(o.customer_id) AS smallest_missing,"
        " count(DISTINCT o.customer_id) AS missing_customers, count(*) AS orders,"
        " (SELECT max(customer_id) FROM staging.stg_customers JOIN ops.load_history"
        f" USING (load_id) WHERE business_date < '{day}') AS last_old_customer"
        " FROM staging.stg_orders o JOIN ops.load_history h USING (load_id)"
        " LEFT JOIN staging.stg_customers c ON c.customer_id = o.customer_id"
        f" WHERE h.business_date = '{day}' AND c.customer_id IS NULL",
    )
    smallest, customers, orders, last_old = orphans["rows"][0]
    counts = {load["business_date"]: load["row_count"] for load in history["loads"]}
    yield _submit(
        "orphan_key",
        "raw.customers",
        f"{orders} đơn ngày {day} trỏ tới {customers} khách hàng không có trong danh mục. "
        f"Mã nhỏ nhất bị thiếu là {smallest}, lớn hơn mọi mã cũ ({last_old}), nên file khách "
        "hàng mới của ngày này bị thiếu dòng.",
        [(2, f"Số khách mới theo ngày: {counts}"), (3, f"{customers} khách bị thiếu")],
        "Xin lại file customers đầy đủ của ngày này, nạp lại rồi chạy dbt.",
    )


def _call(tool: str, hypothesis: str, **arguments: Any) -> tuple[str, dict[str, Any]]:
    return tool, {"hypothesis": hypothesis, **arguments}


def _submit(
    cause: str, table: str | None, summary: str, evidence: list[tuple[int, str]], fix: str
) -> tuple[str, dict[str, Any]]:
    return "submit_conclusion", {
        "root_cause_type": cause,
        "root_cause_table": table,
        "confidence": "low" if cause == "inconclusive" else "high",
        "summary": summary,
        "evidence": [{"step_no": step, "finding": finding} for step, finding in evidence],
        "suggested_fix": fix,
    }


def _inconclusive(reason: str) -> tuple[str, dict[str, Any]]:
    return _submit("inconclusive", None, reason, [], "Cần người phụ trách xem thêm.")
