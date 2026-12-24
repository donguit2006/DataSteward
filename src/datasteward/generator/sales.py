"""Sinh dữ liệu bán hàng sạch, đóng vai hệ thống nguồn.

Cùng `seed` và ngày bắt đầu luôn cho cùng dữ liệu. Các ngày được sinh tuần tự từ một bộ số
ngẫu nhiên, nên sinh 15 ngày sẽ cho 14 ngày đầu giống hệt khi sinh 14 ngày.
"""

import csv
import random
from collections.abc import Callable, Iterator
from dataclasses import dataclass
from datetime import date, datetime, time, timedelta
from pathlib import Path

DEFAULT_START = date(2026, 10, 1)
HISTORY_DAYS = 14

COLUMNS = {
    "customers": ["customer_id", "full_name", "city", "created_at"],
    "products": ["product_id", "name", "category", "unit_price"],
    "orders": ["order_id", "customer_id", "order_date", "status", "total_amount"],
    "order_items": ["order_id", "line_no", "product_id", "quantity", "unit_price"],
    "payments": ["payment_id", "order_id", "paid_at", "method", "amount"],
}
# Thứ tự nạp: bảng được tham chiếu đứng trước.
TABLES = list(COLUMNS)

FAMILY = ["Nguyễn", "Trần", "Lê", "Phạm", "Hoàng", "Vũ", "Đặng", "Bùi", "Đỗ", "Hồ"]
MIDDLE = ["Văn", "Thị", "Minh", "Thu", "Đức", "Ngọc", "Quang", "Thanh"]
GIVEN = ["An", "Bình", "Chi", "Dũng", "Hà", "Hùng", "Lan", "Long", "Mai", "Nam", "Phúc", "Trang"]
CITIES = ["Hà Nội", "TP.HCM", "Đà Nẵng", "Hải Phòng", "Cần Thơ", "Huế", "Nha Trang"]
CATEGORIES = {
    "Điện tử": ["Tai nghe", "Chuột", "Bàn phím", "Loa", "Sạc dự phòng"],
    "Gia dụng": ["Nồi cơm", "Ấm siêu tốc", "Quạt", "Đèn bàn", "Máy xay"],
    "Thời trang": ["Áo thun", "Áo khoác", "Quần jean", "Giày", "Balo"],
    "Sách": ["Tiểu thuyết", "Sách kỹ năng", "Truyện tranh", "Giáo trình"],
}
METHODS = ["card", "cod", "ewallet", "bank_transfer"]

Row = dict[str, object]


@dataclass
class DayData:
    business_date: date
    tables: dict[str, list[Row]]


def generate_days(seed: int, start: date, days: int) -> Iterator[DayData]:
    rng = random.Random(seed)
    # Bộ riêng cho việc đổi thông tin, để nó không làm xáo trộn đơn hàng.
    changes = random.Random(f"{seed}-changes")
    customers: list[Row] = []
    products: list[Row] = []

    for offset in range(days):
        day = start + timedelta(days=offset)

        # Ngày đầu nạp danh mục ban đầu, các ngày sau chỉ có bản ghi mới và bản ghi vừa đổi.
        moved = _change(changes, customers, changes.randint(2, 5), _move)
        repriced = _change(changes, products, changes.randint(0, 2), _reprice)
        new_customers = [
            _customer(rng, len(customers) + i + 1, day)
            for i in range(200 if offset == 0 else rng.randint(8, 15))
        ]
        new_products = [
            _product(rng, len(products) + i + 1)
            for i in range(40 if offset == 0 else rng.randint(1, 3))
        ]
        new_ids = [c["customer_id"] for c in new_customers]
        customers += new_customers
        products += new_products

        # 210–290 đơn: ngày lệch nhất vẫn dưới ngưỡng 40% của luật row_count_daily.
        order_count = rng.randint(210, 290)
        # Mỗi khách mới có ít nhất một đơn trong ngày, phần còn lại là khách bất kỳ.
        buyers = new_ids[:order_count]
        everyone = [customer["customer_id"] for customer in customers]
        buyers += rng.choices(everyone, k=order_count - len(buyers))
        rng.shuffle(buyers)

        orders, items, payments = [], [], []
        for n, customer_id in enumerate(buyers, start=1):
            order_id = int(f"{day:%Y%m%d}{n:04d}")
            lines = [
                {
                    "order_id": order_id,
                    "line_no": line_no,
                    "product_id": product["product_id"],
                    "quantity": rng.randint(1, 3),
                    "unit_price": product["unit_price"],
                }
                for line_no, product in enumerate(rng.sample(products, rng.randint(1, 4)), start=1)
            ]
            total = sum(line["quantity"] * line["unit_price"] for line in lines)
            status = "cancelled" if rng.random() < 0.08 else "completed"
            orders.append(
                {
                    "order_id": order_id,
                    "customer_id": customer_id,
                    "order_date": day,
                    "status": status,
                    "total_amount": total,
                }
            )
            items += lines
            if status == "completed":
                payments.append(
                    {
                        "payment_id": int(f"{day:%Y%m%d}{len(payments) + 1:04d}"),
                        "order_id": order_id,
                        "paid_at": _moment(rng, day),
                        "method": rng.choice(METHODS),
                        "amount": total,
                    }
                )

        yield DayData(
            day,
            {
                "customers": new_customers + moved,
                "products": new_products + repriced,
                "orders": orders,
                "order_items": items,
                "payments": payments,
            },
        )


def write_day(data: DayData, incoming_dir: Path) -> Path:
    """Ghi 5 file CSV của một ngày vào `incoming_dir/YYYY-MM-DD/`."""
    folder = incoming_dir / data.business_date.isoformat()
    folder.mkdir(parents=True, exist_ok=True)
    for table, rows in data.tables.items():
        write_csv(folder / f"{table}.csv", COLUMNS[table], rows)
    return folder


def write_csv(path: Path, columns: list[str], rows: list[Row]) -> None:
    # Cố định lineterminator để checksum giống nhau trên Windows và Linux.
    with path.open("w", encoding="utf-8", newline="") as file:
        writer = csv.DictWriter(file, fieldnames=columns, lineterminator="\n")
        writer.writeheader()
        writer.writerows(rows)


def _customer(rng: random.Random, customer_id: int, day: date) -> Row:
    return {
        "customer_id": customer_id,
        "full_name": f"{rng.choice(FAMILY)} {rng.choice(MIDDLE)} {rng.choice(GIVEN)}",
        "city": rng.choice(CITIES),
        "created_at": _moment(rng, day),
    }


def _product(rng: random.Random, product_id: int) -> Row:
    category = rng.choice(list(CATEGORIES))
    return {
        "product_id": product_id,
        "name": f"{rng.choice(CATEGORIES[category])} {rng.randint(100, 999)}",
        "category": category,
        "unit_price": rng.randint(20, 900) * 1000,
    }


def _change(
    rng: random.Random, records: list[Row], count: int, change: Callable[[random.Random, Row], Row]
) -> list[Row]:
    """Đổi vài bản ghi đang có, trả về bản mới. Danh sách rỗng (ngày đầu) thì không đổi gì."""
    changed = []
    for index in rng.sample(range(len(records)), min(count, len(records))):
        records[index] = change(rng, records[index])
        changed.append(records[index])
    return changed


def _move(rng: random.Random, customer: Row) -> Row:
    return customer | {"city": rng.choice([city for city in CITIES if city != customer["city"]])}


def _reprice(rng: random.Random, product: Row) -> Row:
    old = product["unit_price"]
    new = round(old * rng.choice([0.85, 0.9, 0.95, 1.05, 1.1, 1.15]) / 1000) * 1000
    # Giá thấp thì vài phần trăm có thể làm tròn về đúng giá cũ.
    return product | {"unit_price": new if new != old else old + 1000}


def _moment(rng: random.Random, day: date) -> datetime:
    return datetime.combine(day, time(rng.randint(7, 22), rng.randint(0, 59), rng.randint(0, 59)))
