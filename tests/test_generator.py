from datetime import date

from datasteward.generator.sales import generate_days, write_day

START = date(2026, 10, 1)


def test_same_seed_gives_same_files(tmp_path):
    for name in ("a", "b"):
        for day in generate_days(7, START, 3):
            write_day(day, tmp_path / name)
    files = sorted(p.relative_to(tmp_path / "a") for p in (tmp_path / "a").rglob("*.csv"))
    assert len(files) == 15
    for file in files:
        assert (tmp_path / "a" / file).read_bytes() == (tmp_path / "b" / file).read_bytes()


def test_longer_run_keeps_earlier_days():
    assert list(generate_days(7, START, 3)) == list(generate_days(7, START, 5))[:3]


def test_different_seed_gives_different_data():
    assert list(generate_days(1, START, 1)) != list(generate_days(2, START, 1))


def test_clean_data_is_consistent():
    customers, products, order_ids = set(), {}, set()
    for day in generate_days(42, START, 14):
        tables = day.tables
        new = {c["customer_id"] for c in tables["customers"]} - customers
        customers |= new
        products |= {p["product_id"]: p["unit_price"] for p in tables["products"]}

        assert 200 <= len(tables["orders"]) <= 300
        totals = {o["order_id"]: o["total_amount"] for o in tables["orders"]}
        assert len(totals) == len(tables["orders"]) and not order_ids & totals.keys()
        order_ids |= totals.keys()

        assert {o["customer_id"] for o in tables["orders"]} <= customers
        # Mỗi khách mới phải có đơn trong ngày, nếu không kịch bản orphan_key sẽ không lộ ra.
        assert new <= {o["customer_id"] for o in tables["orders"]}

        sums = dict.fromkeys(totals, 0)
        for item in tables["order_items"]:
            assert products[item["product_id"]] == item["unit_price"]
            sums[item["order_id"]] += item["quantity"] * item["unit_price"]
        assert sums == totals
        assert all(p["amount"] == totals[p["order_id"]] for p in tables["payments"])


def test_known_customers_move_and_known_products_change_price():
    first, *later = generate_days(42, START, 14)
    known = {
        table: {row[key]: row for row in first.tables[table]}
        for table, key in (("customers", "customer_id"), ("products", "product_id"))
    }
    changed = {"customers": 0, "products": 0}
    for day in later:
        for table, column, key in (
            ("customers", "city", "customer_id"),
            ("products", "unit_price", "product_id"),
        ):
            for row in day.tables[table]:
                if old := known[table].get(row[key]):
                    # Chỉ đúng một cột đổi, và phải đổi thật.
                    assert [c for c in row if row[c] != old[c]] == [column]
                    changed[table] += 1
                known[table][row[key]] = row
    assert changed["customers"] >= 26 and changed["products"] > 0  # ít nhất 2 khách mỗi ngày
