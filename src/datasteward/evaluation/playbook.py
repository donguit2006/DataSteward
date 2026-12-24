"""Đối chứng `playbook`: vài câu SQL viết sẵn, chạy theo thứ tự cố định, không dùng LLM.

Nó đọc cùng dữ liệu với agent, bằng cùng user chỉ đọc. Khác biệt là người viết đã biết trước năm
loại lỗi và biết phải so cái gì với cái gì. Vì vậy đây là mốc "đã biết đề", không phải một
phương pháp dùng được cho lỗi lạ. Agent phải tự tìm ra các phép so này.
"""

from datetime import date
from typing import Any

from datasteward.db import DictConnection, connect_agent
from datasteward.evaluation.baselines import Prediction, diagnose_schema_alert

REPEATED_FILES = """
    SELECT source_table, count(*) AS loads
    FROM ops.load_history
    WHERE business_date = %(day)s AND status = 'success'
    GROUP BY source_table, checksum HAVING count(*) > 1
    ORDER BY source_table
"""

# Ba bảng giao dịch kể cùng một câu chuyện, nên tổng tiền của một đơn phải khớp ở cả ba nơi.
# FULL JOIN để thấy cả dòng hàng và thanh toán của đơn không có trong file đơn hàng.
# 1000: nguồn gửi nhầm giữa đồng và nghìn đồng, theo cả hai chiều.
MISMATCHES = """
    WITH loads AS (
        SELECT load_id FROM ops.load_history WHERE business_date = %(day)s
    ), orders AS (
        SELECT order_id, status, total_amount AS total
        FROM staging.stg_orders JOIN loads USING (load_id)
    ), items AS (
        SELECT order_id, sum(quantity * unit_price) AS total
        FROM staging.stg_order_items JOIN loads USING (load_id) GROUP BY order_id
    ), payments AS (
        SELECT order_id, sum(amount) AS total
        FROM staging.stg_payments JOIN loads USING (load_id) GROUP BY order_id
    )
    SELECT count(*) FILTER (WHERE o.order_id IS NULL) AS unknown_orders,
           count(*) FILTER (WHERE o.total * 1000 = i.total OR o.total = i.total * 1000)
               AS orders_in_wrong_unit,
           count(*) FILTER (WHERE i.order_id IS NULL OR i.total < o.total) AS orders_missing_items,
           count(*) FILTER (WHERE o.status = 'completed' AND p.order_id IS NULL)
               AS orders_missing_payment,
           count(*) FILTER (WHERE p.total * 1000 = o.total OR p.total = o.total * 1000)
               AS payments_in_wrong_unit,
           max(o.order_id) - min(o.order_id) + 1 - count(DISTINCT o.order_id) AS skipped_order_ids
    FROM orders o
    FULL JOIN items i USING (order_id)
    FULL JOIN payments p USING (order_id)
"""

# Xét từ trên xuống, dừng ở dấu hiệu đầu tiên. Đơn hàng đứng trước vì khi file đơn hàng sai thì
# các phép so phía sau cũng lệch theo.
MISMATCH_CAUSES = [
    ("unknown_orders", "missing_data", "raw.orders", "đơn có dòng hàng nhưng không có trong file"),
    ("orders_in_wrong_unit", "unit_error", "raw.orders", "đơn lệch đúng 1000 lần so với dòng hàng"),
    ("orders_missing_items", "missing_data", "raw.order_items", "đơn thiếu dòng hàng"),
    ("orders_missing_payment", "missing_data", "raw.payments", "đơn hoàn thành mà chưa trả tiền"),
    ("payments_in_wrong_unit", "unit_error", "raw.payments", "đơn có tiền trả lệch đúng 1000 lần"),
    ("skipped_order_ids", "missing_data", "raw.orders", "mã đơn bị bỏ trống giữa chừng"),
]


def diagnose_with_playbook(failed_checks: list[dict[str, Any]], business_date: date) -> Prediction:
    # File đổi cấu trúc làm cột thành NULL, nên các phép so bên dưới không còn nghĩa.
    if prediction := diagnose_schema_alert(failed_checks):
        return prediction
    with connect_agent() as conn:
        return _compare_tables(conn, business_date) or _check_customers(failed_checks)


def _compare_tables(conn: DictConnection, business_date: date) -> Prediction | None:
    day = {"day": business_date}
    if repeated := conn.execute(REPEATED_FILES, day).fetchone():
        table = f"raw.{repeated['source_table']}"
        return Prediction("duplicate_load", table, f"cùng một file nạp {repeated['loads']} lần")
    counts = conn.execute(MISMATCHES, day).fetchone()
    for name, cause, table, meaning in MISMATCH_CAUSES:
        if counts[name]:
            return Prediction(cause, table, f"{counts[name]} {meaning}")
    return None


def _check_customers(failed_checks: list[dict[str, Any]]) -> Prediction:
    if any(check["check_name"] == "fk_order_customer" for check in failed_checks):
        return Prediction("orphan_key", "raw.customers", "đơn trỏ tới khách không tồn tại")
    return Prediction("not_an_error", None, "các bảng khớp nhau, không thấy dấu hiệu lỗi nào")
