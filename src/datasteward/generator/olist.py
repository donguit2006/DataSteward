"""Đổi bộ dữ liệu bán hàng thật của Olist (Brazil, 2016-2018) thành file mỗi ngày của dự án.

Olist công bố cả hai năm trong vài file CSV. Ở đây chia lại theo ngày đặt hàng, giống như hệ thống
nguồn gửi file mỗi ngày, để pipeline xử lý như dữ liệu sinh ra.

Những chỗ phải quy đổi (dữ liệu gốc không có đúng dạng đó):
- Mã khách và mã sản phẩm là chuỗi 32 ký tự, đổi thành số thứ tự theo lần xuất hiện đầu tiên.
- Khách đã được ẩn danh nên không có tên, ghi là "Khách <số>".
- Tiền từ real Brazil sang VND theo một tỷ giá cố định, chỉ để số dễ đọc.
- Phí vận chuyển thành một dòng hàng riêng, vì tiền khách trả đã gồm phí này.
- Đơn bị hủy không có thanh toán, coi như đã hoàn tiền.
"""

import csv
from collections import defaultdict
from collections.abc import Iterator
from datetime import date, datetime, timedelta
from pathlib import Path

from datasteward.generator.sales import DayData, Row

VND_PER_BRL = 6000
CANCELLED = {"canceled", "unavailable"}
METHODS = {"credit_card": "card", "debit_card": "card", "boleto": "bank_transfer"}
SHIPPING: Row = {
    "product_id": 1,
    "name": "Phí vận chuyển",
    "category": "Vận chuyển",
    "unit_price": 0,  # mỗi đơn một mức phí, không có giá niêm yết
}


def olist_days(folder: Path, start: date, days: int, rate: int = VND_PER_BRL) -> Iterator[DayData]:
    """Các ngày liên tiếp từ `start`. Khách và sản phẩm nằm trong file của ngày đầu tiên xuất hiện,
    rồi chỉ xuất hiện lại vào ngày thông tin thay đổi."""
    buyers = {row["customer_id"]: row for row in _read(folder, "olist_customers_dataset")}
    english = {
        row["product_category_name"]: row["product_category_name_english"]
        for row in _read(folder, "product_category_name_translation")
    }
    categories = {
        row["product_id"]: _title(english.get(row["product_category_name"], "")) or "Không rõ"
        for row in _read(folder, "olist_products_dataset")
    }
    items_of = _group(_read(folder, "olist_order_items_dataset"), "order_id")
    payments_of = _group(_read(folder, "olist_order_payments_dataset"), "order_id")
    orders_of = defaultdict(list)
    for order in _read(folder, "olist_orders_dataset"):
        orders_of[order["order_purchase_timestamp"][:10]].append(order)

    customers: dict[str, Row] = {}
    products: dict[str, Row] = {}
    for offset in range(days):
        day = start + timedelta(days=offset)
        day_data = DayData(
            day,
            {
                "customers": [],
                "products": [SHIPPING] if offset == 0 else [],
                "orders": [],
                "order_items": [],
                "payments": [],
            },
        )
        tables = day_data.tables
        # Bản ghi của ngày này, theo mã gốc. Một khách đặt hai đơn trong ngày thì giữ bản sau cùng.
        customers_today: dict[str, Row] = {}
        products_today: dict[str, Row] = {}
        todays_orders = sorted(
            orders_of[day.isoformat()],
            key=lambda order: (order["order_purchase_timestamp"], order["order_id"]),
        )
        for number, order in enumerate(todays_orders, start=1):
            order_id = int(f"{day:%Y%m%d}{number:04d}")
            cancelled = order["order_status"] in CANCELLED

            # customer_id của Olist đổi theo từng đơn, customer_unique_id mới là một người.
            buyer = buyers[order["customer_id"]]
            key, city = buyer["customer_unique_id"], _title(buyer["customer_city"])
            customer = customers.get(key)
            if customer is None:
                customer = {
                    "customer_id": len(customers) + 1,
                    "full_name": f"Khách {len(customers) + 1}",
                    "city": city,
                    "created_at": datetime.fromisoformat(order["order_purchase_timestamp"]),
                }
                customers_today[key] = customer
            elif customer["city"] != city:
                customer = customer | {"city": city}
                customers_today[key] = customer
            customers[key] = customer

            # Olist ghi mỗi món một dòng, gộp các món giống nhau thành số lượng.
            quantities: dict[tuple[str, int], int] = defaultdict(int)
            shipping = 0
            for item in items_of[order["order_id"]]:
                quantities[item["product_id"], _money(item["price"], rate)] += 1
                shipping += _money(item["freight_value"], rate)
            lines = []
            for (product_key, price), quantity in quantities.items():
                product = products.get(product_key)
                if product is None:
                    category = categories.get(product_key, "Không rõ")
                    product_id = len(products) + 2  # số 1 là phí vận chuyển
                    product = {
                        "product_id": product_id,
                        "name": f"{category} {product_id}",
                        "category": category,
                        "unit_price": price,
                    }
                    products_today[product_key] = product
                elif product["unit_price"] != price:
                    product = product | {"unit_price": price}
                    products_today[product_key] = product
                products[product_key] = product
                lines.append((product["product_id"], quantity, price))
            if shipping:
                lines.append((SHIPPING["product_id"], 1, shipping))

            tables["order_items"] += [
                {
                    "order_id": order_id,
                    "line_no": line_no,
                    "product_id": product_id,
                    "quantity": quantity,
                    "unit_price": price,
                }
                for line_no, (product_id, quantity, price) in enumerate(lines, start=1)
            ]
            tables["orders"].append(
                {
                    "order_id": order_id,
                    "customer_id": customer["customer_id"],
                    "order_date": day,
                    "status": "cancelled" if cancelled else "completed",
                    "total_amount": sum(quantity * price for _, quantity, price in lines),
                }
            )
            for payment in [] if cancelled else payments_of[order["order_id"]]:
                paid_at = order["order_approved_at"] or order["order_purchase_timestamp"]
                tables["payments"].append(
                    {
                        "payment_id": int(f"{day:%Y%m%d}{len(tables['payments']) + 1:04d}"),
                        "order_id": order_id,
                        "paid_at": datetime.fromisoformat(paid_at),
                        "method": METHODS.get(payment["payment_type"], payment["payment_type"]),
                        "amount": _money(payment["payment_value"], rate),
                    }
                )
        tables["customers"] += customers_today.values()
        tables["products"] += products_today.values()
        yield day_data


def _read(folder: Path, name: str) -> Iterator[dict[str, str]]:
    # utf-8-sig vì file dịch tên nhóm hàng có BOM ở đầu.
    with (folder / f"{name}.csv").open(encoding="utf-8-sig", newline="") as file:
        yield from csv.DictReader(file)


def _group(rows: Iterator[dict[str, str]], key: str) -> defaultdict[str, list[dict[str, str]]]:
    groups = defaultdict(list)
    for row in rows:
        groups[row[key]].append(row)
    return groups


def _money(value: str, rate: int) -> int:
    return round(float(value) * rate)


def _title(value: str) -> str:
    return value.replace("_", " ").strip().title()
