"""Bộ nhập dữ liệu Olist, thử bằng vài đơn tự soạn đúng dạng file gốc."""

from datetime import date, timedelta

import pytest
from typer.testing import CliRunner

from datasteward.checks.runner import run_checks
from datasteward.cli import app
from datasteward.config import get_settings
from datasteward.dbt_runner import build
from datasteward.generator.olist import olist_days
from datasteward.generator.sales import write_day
from datasteward.ingestion.loader import load_day

START = date(2018, 1, 1)
FILES = {
    # Khách "an" đặt ba đơn nên có ba customer_id, và chuyển nhà ở đơn thứ ba.
    "olist_customers_dataset": """\
customer_id,customer_unique_id,customer_zip_code_prefix,customer_city,customer_state
c1,an,1000,sao paulo,SP
c2,an,1000,sao paulo,SP
c3,an,2000,rio de janeiro,RJ
c4,binh,3000,curitiba,PR
c0,cu,3000,curitiba,PR
""",
    "olist_orders_dataset": """\
order_id,customer_id,order_status,order_purchase_timestamp,order_approved_at
o3,c3,delivered,2018-01-02 09:00:00,2018-01-02 10:00:00
o2,c2,delivered,2018-01-01 20:00:00,2018-01-02 08:00:00
o1,c1,shipped,2018-01-01 08:00:00,2018-01-01 08:30:00
o4,c4,canceled,2018-01-02 07:00:00,
o0,c0,delivered,2017-12-31 23:59:59,2018-01-01 00:10:00
""",
    "olist_order_items_dataset": """\
order_id,order_item_id,product_id,seller_id,shipping_limit_date,price,freight_value
o1,1,ghe,s,2018-01-05,10.50,2.00
o1,2,ghe,s,2018-01-05,10.50,2.00
o1,3,sach,s,2018-01-05,5.00,1.00
o2,1,sach,s,2018-01-05,5.00,1.00
o3,1,ghe,s,2018-01-05,12.00,0.00
o4,1,la,s,2018-01-05,7.00,1.00
o0,1,ghe,s,2018-01-05,9.00,1.00
""",
    "olist_order_payments_dataset": """\
order_id,payment_sequential,payment_type,payment_installments,payment_value
o1,1,credit_card,2,20.00
o1,2,voucher,1,11.00
o2,1,boleto,1,6.00
o3,1,debit_card,1,12.00
o4,1,credit_card,1,8.00
o0,1,credit_card,1,10.00
""",
    "olist_products_dataset": """\
product_id,product_category_name
ghe,moveis_decoracao
sach,
la,moveis_decoracao
""",
    "product_category_name_translation": """\
\ufeffproduct_category_name,product_category_name_english
moveis_decoracao,furniture_decor
""",
}


@pytest.fixture
def olist(tmp_path):
    folder = tmp_path / "olist"
    folder.mkdir()
    for name, text in FILES.items():
        (folder / f"{name}.csv").write_text(text, encoding="utf-8")
    return folder


def test_orders_are_split_by_purchase_day(olist):
    first, second, third = olist_days(olist, START, 3, rate=1000)
    # Đơn của ngày 31/12 nằm ngoài khoảng nên không có, cả khách và sản phẩm của nó.
    assert [
        (o["order_id"], o["customer_id"], o["status"], o["total_amount"])
        for day in (first, second)
        for o in day.tables["orders"]
    ] == [
        (201801010001, 1, "completed", 31_000),
        (201801010002, 1, "completed", 6_000),
        (201801020001, 2, "cancelled", 8_000),
        (201801020002, 1, "completed", 12_000),
    ]
    assert not any(third.tables.values())

    # Hai ghế giống nhau gộp thành số lượng 2, phí vận chuyển là dòng riêng.
    lines = [
        (line["line_no"], line["product_id"], line["quantity"], line["unit_price"])
        for line in first.tables["order_items"]
        if line["order_id"] == 201801010001
    ]
    assert lines == [(1, 2, 2, 10_500), (2, 3, 1, 5_000), (3, 1, 1, 5_000)]


def test_customers_and_products_come_back_only_when_they_change(olist):
    first, second = olist_days(olist, START, 2, rate=1000)
    assert [(c["customer_id"], c["city"]) for c in first.tables["customers"]] == [(1, "Sao Paulo")]
    assert [(c["customer_id"], c["city"]) for c in second.tables["customers"]] == [
        (2, "Curitiba"),
        (1, "Rio De Janeiro"),
    ]
    assert [
        (p["product_id"], p["category"], p["unit_price"]) for p in first.tables["products"]
    ] == [
        (1, "Vận chuyển", 0),
        (2, "Furniture Decor", 10_500),
        (3, "Không rõ", 5_000),
    ]
    # Sách không đổi giá nên không gửi lại; ghế tăng giá; đèn lần đầu xuất hiện.
    assert [(p["product_id"], p["unit_price"]) for p in second.tables["products"]] == [
        (4, 7_000),
        (2, 12_000),
    ]


def test_payments_match_orders_and_skip_cancelled(olist):
    for day in olist_days(olist, START, 2, rate=1000):
        paid = {}
        for payment in day.tables["payments"]:
            paid[payment["order_id"]] = paid.get(payment["order_id"], 0) + payment["amount"]
        assert paid == {
            order["order_id"]: order["total_amount"]
            for order in day.tables["orders"]
            if order["status"] == "completed"
        }
    first, second = olist_days(olist, START, 2)
    methods = [p["method"] for day in (first, second) for p in day.tables["payments"]]
    assert methods == ["card", "voucher", "bank_transfer", "card"]


def test_pipeline_accepts_the_converted_files(olist, conn, tmp_path):
    for day in olist_days(olist, START, 2):
        write_day(day, tmp_path / "incoming")
        results = load_day(conn, tmp_path / "incoming", day.business_date)
        assert {result.status for result in results} == {"success"}
    conn.commit()
    build()
    for offset in range(2):
        check_run = run_checks(conn, START + timedelta(days=offset))
        assert check_run.failures == []
    rows = conn.execute(
        "SELECT business_date AS day, city, sum(revenue)::int AS revenue FROM mart.agg_daily_sales"
        " GROUP BY 1, 2 ORDER BY 1"
    ).fetchall()
    # Khách chuyển nhà: doanh thu ngày 1 vẫn thuộc nơi cũ.
    assert [tuple(row.values()) for row in rows] == [
        (START, "Sao Paulo", 37 * 6000),
        (START + timedelta(days=1), "Rio De Janeiro", 12 * 6000),
    ]


def test_command_writes_files_or_says_which_file_is_missing(olist, tmp_path, monkeypatch):
    monkeypatch.setattr(get_settings(), "incoming_dir", tmp_path / "out")
    command = ["import-olist", str(olist), "--start", "2018-01-01", "--days", "2"]
    assert CliRunner().invoke(app, command).exit_code == 0
    assert len(list((tmp_path / "out").rglob("*.csv"))) == 10

    (olist / "olist_orders_dataset.csv").unlink()
    result = CliRunner().invoke(app, command)
    assert result.exit_code == 1 and "olist_orders_dataset.csv" in result.output
