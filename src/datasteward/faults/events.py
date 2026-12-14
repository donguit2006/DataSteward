"""Biến động kinh doanh có thật: số liệu lệch xa ngày thường nhưng dữ liệu vẫn đúng và nhất quán.

Dùng để tạo cảnh báo giả. Câu trả lời đúng cho các ngày này là `inconclusive`.
"""

import random
from collections.abc import Callable
from typing import Any

from datasteward.generator.sales import DayData, Row


def apply_event(day: DayData, name: str, params: dict[str, Any], seed: int) -> None:
    EVENTS[name](day, random.Random(f"{seed}-event"), **params)


def flash_sale(day: DayData, rng: random.Random, factor: float) -> None:
    """Khuyến mãi: thêm đơn mới (mã mới, không trùng), đủ dòng hàng và thanh toán."""
    orders, items, payments = _transactions(day)
    items_of = _group_by_order(items)
    payment_of = {row["order_id"]: row for row in payments}
    first_order_id, first_payment_id = orders[0]["order_id"], payments[0]["payment_id"]
    for original in rng.choices(orders, k=round(len(orders) * (factor - 1))):
        order_id = first_order_id + len(orders)
        orders.append(original | {"order_id": order_id})
        items.extend(line | {"order_id": order_id} for line in items_of[original["order_id"]])
        if payment := payment_of.get(original["order_id"]):
            payment_id = first_payment_id + len(payments)
            payments.append(payment | {"order_id": order_id, "payment_id": payment_id})


def quiet_day(day: DayData, rng: random.Random, keep: float) -> None:
    """Ngày vắng khách: ít đơn hẳn, nhưng đơn nào cũng đủ dòng hàng và thanh toán."""
    orders, _, _ = _transactions(day)
    kept = {row["order_id"] for row in rng.sample(orders, round(len(orders) * keep))}
    for table in ("orders", "order_items", "payments"):
        day.tables[table] = [row for row in day.tables[table] if row["order_id"] in kept]


def wholesale(day: DayData, rng: random.Random, fraction: float, quantity: int) -> None:
    """Khách mua buôn: một số đơn có số lượng rất lớn, tổng tiền và thanh toán khớp theo."""
    orders, items, payments = _transactions(day)
    chosen = {row["order_id"] for row in rng.sample(orders, round(len(orders) * fraction))}
    totals: dict[object, int] = {}
    for line in items:
        if line["order_id"] in chosen:
            line["quantity"] *= quantity
            amount = line["quantity"] * line["unit_price"]
            totals[line["order_id"]] = totals.get(line["order_id"], 0) + amount
    for row, column in [(r, "total_amount") for r in orders] + [(r, "amount") for r in payments]:
        row[column] = totals.get(row["order_id"], row[column])


EVENTS: dict[str, Callable[..., None]] = {
    "flash_sale": flash_sale,
    "quiet_day": quiet_day,
    "wholesale": wholesale,
}


def _transactions(day: DayData) -> tuple[list[Row], list[Row], list[Row]]:
    return day.tables["orders"], day.tables["order_items"], day.tables["payments"]


def _group_by_order(items: list[Row]) -> dict[object, list[Row]]:
    groups: dict[object, list[Row]] = {}
    for line in items:
        groups.setdefault(line["order_id"], []).append(line)
    return groups
