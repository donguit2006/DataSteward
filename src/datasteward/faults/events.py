"""Biến đổi cả một ngày dữ liệu trước khi ghi file, dùng cho bộ kịch bản khó.

Nhóm 1 là hoạt động kinh doanh có thật: số liệu lệch xa ngày thường nhưng ba bảng giao dịch
vẫn khớp nhau và mã đơn, mã thanh toán vẫn liên tục từ 1 như mọi ngày.

Nhóm 2 là lỗi của hệ thống nguồn lan ra nhiều bảng. Chúng gây đúng những cảnh báo của nhóm 1,
nhưng để lại chỗ không khớp: tổng tiền khác tổng dòng hàng, hoặc mã đơn bị đứt quãng.
"""

import random
from collections.abc import Callable, Sequence
from typing import Any

from datasteward.generator.sales import DayData, Row


def apply_event(day: DayData, name: str, params: dict[str, Any], seed: int) -> None:
    EVENTS[name](day, random.Random(f"{seed}-event"), **params)


# ---------- Nhóm 1: hoạt động kinh doanh có thật ----------


def flash_sale(day: DayData, rng: random.Random, factor: float) -> None:
    """Khuyến mãi đông khách: thêm đơn mới, đủ dòng hàng và thanh toán."""
    orders, items = day.tables["orders"], day.tables["order_items"]
    lines_of, payment_of = _lines_by_order(day), _payment_by_order(day)
    first_id = orders[0]["order_id"]
    for original in rng.choices(orders, k=round(len(orders) * (factor - 1))):
        order_id = first_id + len(orders)
        orders.append(original | {"order_id": order_id})
        items.extend(line | {"order_id": order_id} for line in lines_of[original["order_id"]])
        if payment := payment_of.get(original["order_id"]):
            day.tables["payments"].append(payment | {"order_id": order_id})
    _renumber_payments(day)


def clearance(day: DayData, rng: random.Random, price_rate: float) -> None:
    """Xả kho: mỗi sản phẩm giảm giá sâu một mức khác nhau, quanh `price_rate` của giá gốc."""
    rates: dict[object, float] = {}
    for line in day.tables["order_items"]:
        rate = rates.setdefault(line["product_id"], price_rate * rng.uniform(0.7, 1.3))
        line["unit_price"] = max(round(line["unit_price"] * rate / 1000), 1) * 1000
    _recompute_totals(day)


def wholesale(day: DayData, rng: random.Random, orders: int, quantity: int) -> None:
    """Khách mua buôn: vài đơn có số lượng rất lớn, đã thanh toán đủ."""
    _multiply_quantity(day, rng, "completed", orders, quantity)


def cancelled_bulk(day: DayData, rng: random.Random, orders: int, quantity: int) -> None:
    """Vài đơn đặt buôn rất lớn bị hủy: vẫn nằm trong file đơn hàng nhưng không có thanh toán."""
    _multiply_quantity(day, rng, "cancelled", orders, quantity)


def quiet_day(day: DayData, rng: random.Random, keep: float) -> None:
    """Ngày vắng khách: ít đơn hẳn. Đánh số lại vì cửa hàng thật sự chỉ phát sinh từng ấy đơn."""
    _keep_orders(day, rng, keep)
    first_id = min(row["order_id"] for row in day.tables["orders"])
    first_id -= first_id % 10_000 - 1
    new_ids = {row["order_id"]: first_id + n for n, row in enumerate(day.tables["orders"])}
    for table in ("orders", "order_items", "payments"):
        for row in day.tables[table]:
            row["order_id"] = new_ids[row["order_id"]]
    _renumber_payments(day)


def mass_cancellation(day: DayData, rng: random.Random, keep: float) -> None:
    """Nhiều đơn bị hủy (ví dụ bão, ngừng giao hàng): đơn hủy không có thanh toán."""
    completed = [row for row in day.tables["orders"] if row["status"] == "completed"]
    for order in rng.sample(completed, round(len(completed) * (1 - keep))):
        order["status"] = "cancelled"
    paid = {row["order_id"] for row in completed if row["status"] == "completed"}
    day.tables["payments"] = [row for row in day.tables["payments"] if row["order_id"] in paid]
    _renumber_payments(day)


def small_baskets(day: DayData, rng: random.Random, share: float) -> None:
    """Khách mua lẻ từng món: `share` số đơn chỉ còn một dòng hàng, tổng tiền tính theo đó."""
    orders = day.tables["orders"]
    chosen = {row["order_id"] for row in rng.sample(orders, round(len(orders) * share))}
    day.tables["order_items"] = [
        line
        for line in day.tables["order_items"]
        if line["line_no"] == 1 or line["order_id"] not in chosen
    ]
    _recompute_totals(day)


def combo_deal(day: DayData, rng: random.Random, extra_lines: int) -> None:
    """Bán theo combo: mỗi đơn có thêm vài sản phẩm khác nhau, tổng tiền tính theo đó."""
    prices = {line["product_id"]: line["unit_price"] for line in day.tables["order_items"]}
    items = []
    for order_id, lines in _lines_by_order(day).items():
        bought = {line["product_id"] for line in lines}
        others = rng.sample([p for p in prices if p not in bought], extra_lines)
        items += lines
        items += [
            {
                "order_id": order_id,
                "line_no": line_no,
                "product_id": product_id,
                "quantity": 1,
                "unit_price": prices[product_id],
            }
            for line_no, product_id in enumerate(others, start=len(lines) + 1)
        ]
    day.tables["order_items"] = items
    _recompute_totals(day)


def installments(day: DayData, rng: random.Random, parts: int, share: float) -> None:
    """Trả góp: `share` số đơn được trả làm `parts` lần, cộng lại đúng bằng tổng tiền."""
    payments = day.tables["payments"]
    chosen = {row["order_id"] for row in rng.sample(payments, round(len(payments) * share))}
    split = []
    for payment in payments:
        if payment["order_id"] not in chosen:
            split.append(payment)
            continue
        part = payment["amount"] // parts
        amounts = [part] * (parts - 1) + [payment["amount"] - part * (parts - 1)]
        split += [payment | {"amount": amount} for amount in amounts]
    day.tables["payments"] = split
    _renumber_payments(day)


# ---------- Nhóm 2: lỗi của hệ thống nguồn ----------


def wrong_unit(
    day: DayData, rng: random.Random, tables: Sequence[str], factor: float, fraction: float
) -> None:
    """Sai đơn vị: tiền của cùng một nhóm đơn bị nhân `factor` trong mọi bảng ở `tables`."""
    # Lấy cùng tỉ lệ ở đơn có và không có thanh toán. Nếu không, hai bảng sẽ lệch ở mức khác
    # nhau và riêng hai con số trong cảnh báo đã đủ lộ ra đây là lỗi.
    paid = [row["order_id"] for row in day.tables["payments"]]
    unpaid = sorted({row["order_id"] for row in day.tables["orders"]} - set(paid))
    chosen = set(rng.sample(paid, max(round(len(paid) * fraction), 1)))
    chosen |= set(rng.sample(unpaid, round(len(unpaid) * fraction)))
    for table in tables:
        column = {"orders": "total_amount", "payments": "amount"}[table]
        for row in day.tables[table]:
            if row["order_id"] in chosen:
                row[column] = round(row[column] * factor)


def lost_orders(day: DayData, rng: random.Random, keep: float) -> None:
    """Hệ thống nguồn xuất thiếu đơn: cả ba file cùng mất một số đơn, để lại mã bị đứt quãng."""
    _keep_orders(day, rng, keep)


EVENTS: dict[str, Callable[..., None]] = {
    event.__name__: event
    for event in (
        flash_sale,
        clearance,
        wholesale,
        cancelled_bulk,
        quiet_day,
        mass_cancellation,
        small_baskets,
        combo_deal,
        installments,
        wrong_unit,
        lost_orders,
    )
}


# ---------- Dùng chung ----------


def _lines_by_order(day: DayData) -> dict[object, list[Row]]:
    groups: dict[object, list[Row]] = {}
    for line in day.tables["order_items"]:
        groups.setdefault(line["order_id"], []).append(line)
    return groups


def _payment_by_order(day: DayData) -> dict[object, Row]:
    return {row["order_id"]: row for row in day.tables["payments"]}


def _recompute_totals(day: DayData) -> None:
    """Tính lại tổng tiền đơn và thanh toán theo dòng hàng."""
    totals = {
        order_id: sum(line["quantity"] * line["unit_price"] for line in lines)
        for order_id, lines in _lines_by_order(day).items()
    }
    for order in day.tables["orders"]:
        order["total_amount"] = totals[order["order_id"]]
    for payment in day.tables["payments"]:
        payment["amount"] = totals[payment["order_id"]]


def _renumber_payments(day: DayData) -> None:
    prefix = f"{day.business_date:%Y%m%d}"
    for number, payment in enumerate(day.tables["payments"], start=1):
        payment["payment_id"] = int(f"{prefix}{number:04d}")


def _keep_orders(day: DayData, rng: random.Random, keep: float) -> None:
    orders = day.tables["orders"]
    kept = {row["order_id"] for row in rng.sample(orders, round(len(orders) * keep))}
    for table in ("orders", "order_items", "payments"):
        day.tables[table] = [row for row in day.tables[table] if row["order_id"] in kept]


def _multiply_quantity(
    day: DayData, rng: random.Random, status: str, orders: int, quantity: int
) -> None:
    candidates = [row["order_id"] for row in day.tables["orders"] if row["status"] == status]
    chosen = set(rng.sample(candidates, orders))
    for line in day.tables["order_items"]:
        if line["order_id"] in chosen:
            line["quantity"] *= quantity
    _recompute_totals(day)
