import re
from datetime import date, timedelta

import pytest

from datasteward.db import connect_agent
from datasteward.dbt_runner import DbtError, build, run_dbt
from datasteward.generator.sales import COLUMNS, generate_days, write_csv, write_day
from datasteward.ingestion.loader import load_day, load_file
from datasteward.lineage import load_lineage

START = date(2026, 10, 1)


def test_clean_history_builds_without_warnings(conn, tmp_path):
    for day in generate_days(42, START, 14):
        write_day(day, tmp_path)
        load_day(conn, tmp_path, day.business_date)
    conn.commit()

    result = build()
    assert re.search(r"WARN=0 ERROR=0 SKIP=0", result.output)
    assert (result.models, result.warnings) == (14, 0)

    rows = conn.execute("SELECT * FROM mart.agg_daily_revenue ORDER BY order_date").fetchall()
    assert len(rows) == 14
    assert all(r["revenue"] == r["paid_amount"] > 0 for r in rows)
    # Ghép với lịch sử khách và sản phẩm không được làm mất hay nhân đôi dòng hàng nào.
    by_segment = conn.execute(
        "SELECT order_date, sum(revenue) AS revenue FROM mart.agg_daily_sales"
        " WHERE city <> 'Không rõ' AND category <> 'Không rõ' GROUP BY 1 ORDER BY 1"
    ).fetchall()
    assert by_segment == [{k: r[k] for k in ("order_date", "revenue")} for r in rows]
    schemas = conn.execute(
        "SELECT DISTINCT table_schema AS s FROM information_schema.tables"
        " WHERE table_name ~ '^(stg|dim|fct|agg)_' ORDER BY 1"
    ).fetchall()
    assert [r["s"] for r in schemas] == ["mart", "staging"]

    # dbt vừa tạo lại toàn bộ bảng, agent vẫn phải đọc được.
    with connect_agent() as agent:
        assert agent.execute("SELECT count(*) AS n FROM staging.stg_orders").fetchone()["n"] > 0
        assert agent.execute("SELECT count(*) AS n FROM mart.dim_date").fetchone()["n"] == 14


def test_bad_values_become_null_and_build_still_finishes(conn, tmp_path):
    write_day(next(generate_days(42, START, 1)), tmp_path)
    (tmp_path / START.isoformat() / "orders.csv").write_text(
        "order_id,customer_id,order_date,status,total_amount\n"
        "1,1,2026-10-01,completed,1000\n"
        "1,1,2026-10-01,completed,1000\n"
        "2,abc,2026-02-30,completed,NaN\n"
        '3,99999999999999999999,now,,"1,000"\n',
        encoding="utf-8",
    )
    load_day(conn, tmp_path, START)
    conn.commit()

    assert "ERROR=0" in build().output

    rows = conn.execute(
        "SELECT order_id, customer_id, order_date, total_amount FROM staging.stg_orders"
        " ORDER BY row_num"
    ).fetchall()
    assert [tuple(r.values()) for r in rows] == [
        (1, 1, START, 1000),
        (1, 1, START, 1000),  # staging không khử trùng lặp
        (2, None, None, None),
        (3, None, None, None),
    ]


def test_duplicate_load_is_visible_in_mart(conn, tmp_path):
    write_day(next(generate_days(42, START, 1)), tmp_path)
    load_day(conn, tmp_path, START)
    conn.commit()
    build()
    before = conn.execute("SELECT sum(revenue) AS r FROM mart.agg_daily_revenue").fetchone()["r"]
    load_file(conn, tmp_path, "orders", START, force=True)
    conn.commit()
    build()
    after = conn.execute("SELECT sum(revenue) AS r FROM mart.agg_daily_revenue").fetchone()["r"]
    assert after == 2 * before


MART_TABLES = [
    "agg_daily_revenue",
    "agg_daily_sales",
    "dim_customer",
    "dim_customer_history",
    "dim_date",
    "dim_product",
    "dim_product_history",
    "fct_order_line",
    "fct_payment",
]


def mart_rows(conn):
    """Toàn bộ nội dung mart, không phụ thuộc thứ tự dòng."""
    rows = {
        table: sorted(str(tuple(r.values())) for r in conn.execute(f"SELECT * FROM mart.{table}"))
        for table in MART_TABLES
    }
    conn.commit()
    return rows


def rewrite(tmp_path, day, table, rows):
    write_csv(tmp_path / day.business_date.isoformat() / f"{table}.csv", COLUMNS[table], rows)


def test_building_some_days_equals_building_everything(conn, tmp_path):
    days = list(generate_days(42, START, 4))
    days[0].tables["orders"][0]["total_amount"] = ""  # lỗi ở ngày không build lại
    for day in days:
        write_day(day, tmp_path)
        load_day(conn, tmp_path, day.business_date)
    conn.commit()
    assert build().warnings > 0

    # Ngày 3: chỉ file đơn hàng đổi, thanh toán còn một nửa. Ngày 4: file thanh toán không có dòng.
    _, second, third, fourth = days
    orders = [row | {"status": "cancelled"} for row in third.tables["orders"]]
    rewrite(tmp_path, third, "orders", orders)
    rewrite(tmp_path, third, "payments", third.tables["payments"][::2])
    rewrite(tmp_path, fourth, "payments", [])
    for day in (third, fourth):
        load_day(conn, tmp_path, day.business_date)
    # Ngày 2 cũng đổi nhưng không nằm trong khoảng build.
    load_file(conn, tmp_path, "payments", second.business_date, force=True)
    conn.commit()

    output = build(third.business_date, fourth.business_date).output
    assert "WARN=0 ERROR=0 SKIP=0" in output  # test dbt chỉ xét hai ngày vừa build
    per_day = conn.execute(
        "SELECT business_date, count(*) AS n FROM mart.fct_payment GROUP BY 1 ORDER BY 1"
    ).fetchall()
    assert [row["n"] for row in per_day] == [
        len(days[0].tables["payments"]),
        len(second.tables["payments"]),
        len(third.tables["payments"][::2]),
    ]
    completed = conn.execute(
        "SELECT count(*) AS n FROM mart.fct_order_line"
        " WHERE business_date = %s AND status = 'completed'",
        (third.business_date,),
    ).fetchone()
    assert completed["n"] == 0

    load_file(conn, tmp_path, "payments", second.business_date)  # trả ngày 2 về như cũ
    conn.commit()
    some_days = mart_rows(conn)
    build()
    assert mart_rows(conn) == some_days
    # Nhật ký nạp chỉ để tra ngày, không phải một mắt xích của dữ liệu bán hàng.
    assert {node.schema for node in load_lineage().values()} == {"raw", "staging", "mart"}


def test_failed_build_keeps_the_old_rows(conn, tmp_path):
    day = next(generate_days(42, START, 1))
    write_day(day, tmp_path)
    load_day(conn, tmp_path, START)
    conn.commit()
    build()
    before = mart_rows(conn)
    with pytest.raises(DbtError, match="start_date"):
        run_dbt("build")  # quên truyền ngày thì phải báo lỗi, không được đoán

    # Dòng mới làm lệnh insert lỗi, sau khi các dòng cũ của ngày đó đã bị xóa.
    conn.execute("ALTER TABLE mart.fct_payment ADD CONSTRAINT paid CHECK (amount IS NOT NULL)")
    rewrite(tmp_path, day, "payments", [row | {"amount": "x"} for row in day.tables["payments"]])
    load_day(conn, tmp_path, START)
    conn.commit()
    with pytest.raises(DbtError, match="paid") as failure:
        build(START, START)
    assert mart_rows(conn)["fct_payment"] == before["fct_payment"]
    # Lỗi này hiện trên web và trong thư: không có mã màu của terminal, không kể các bảng đã xong.
    message = str(failure.value)
    assert message.startswith("dbt build thất bại\nCompleted with 1 error")
    assert "\x1b" not in message and "OK created" not in message
    conn.execute("ALTER TABLE mart.fct_payment DROP CONSTRAINT paid")
    conn.commit()


def test_reloading_an_old_day_does_not_bring_back_old_records(conn, tmp_path):
    first, second = generate_days(42, START, 2)
    customer = first.tables["customers"][0]
    second.tables["customers"].append(customer | {"city": "thành phố mới"})
    for day in (first, second):
        write_day(day, tmp_path)
        load_day(conn, tmp_path, day.business_date)
    rewrite(tmp_path, first, "customers", first.tables["customers"][:-1])
    assert load_file(conn, tmp_path, "customers", START).replaced == 1  # load_id lớn nhất
    conn.commit()
    build(START, START + timedelta(days=1))
    row = conn.execute(
        "SELECT city FROM mart.dim_customer WHERE customer_id = %s", (customer["customer_id"],)
    ).fetchone()
    assert row["city"] == "thành phố mới"


def city_versions(conn, customer_id):
    rows = conn.execute(
        "SELECT city, valid_from, valid_to, is_current FROM mart.dim_customer_history"
        " WHERE customer_id = %s ORDER BY valid_from",
        (customer_id,),
    ).fetchall()
    return [tuple(row.values()) for row in rows]


def cities_of_sales(conn):
    rows = conn.execute("SELECT DISTINCT business_date AS day, city FROM mart.agg_daily_sales")
    return {tuple(row.values()) for row in rows}


def test_sales_use_the_city_at_the_time_of_purchase(conn, tmp_path):
    """Khách chuyển nhà ở ngày 2: đơn ngày 1 vẫn của thành phố cũ, đơn sau đó của nơi mới."""
    days = list(generate_days(42, START, 4))
    first, second, third, fourth = days
    customer = first.tables["customers"][0]
    mover = {k: customer[k] for k in customer}
    for day in days:
        day.tables["customers"] = [
            row for row in day.tables["customers"] if row["customer_id"] != mover["customer_id"]
        ]
        day.tables["orders"][0]["customer_id"] = mover["customer_id"]
        day.tables["orders"][0]["status"] = "completed"
    first.tables["customers"].append(mover | {"city": "Cũ"})
    second.tables["customers"].append(mover | {"city": "Mới"})
    third.tables["customers"].append(mover | {"city": "Mới"})  # gửi lại y như cũ
    for day in days:
        write_day(day, tmp_path)
        load_day(conn, tmp_path, day.business_date)
    conn.commit()
    build()

    second_day = START + timedelta(days=1)
    assert city_versions(conn, mover["customer_id"]) == [
        ("Cũ", START, second_day, False),
        ("Mới", second_day, None, True),
    ]
    sold = cities_of_sales(conn)
    assert {(START, "Cũ"), (second_day, "Mới"), (fourth.business_date, "Mới")} <= sold
    assert (START, "Mới") not in sold and (second_day, "Cũ") not in sold

    # Sửa file khách của ngày 2 rồi chỉ build ngày 2: ngày 4 không nằm trong khoảng nhưng phải đổi.
    third.tables["customers"].pop()
    rewrite(tmp_path, third, "customers", third.tables["customers"])
    load_day(conn, tmp_path, third.business_date)
    conn.commit()
    build(third.business_date, third.business_date)
    second.tables["customers"][-1]["city"] = "Đã sửa"
    rewrite(tmp_path, second, "customers", second.tables["customers"])
    load_day(conn, tmp_path, second_day)
    conn.commit()
    build(second_day, second_day)
    assert (fourth.business_date, "Đã sửa") in cities_of_sales(conn)
    some_days = mart_rows(conn)
    build()
    assert mart_rows(conn) == some_days


def test_price_history_keeps_every_price(conn, tmp_path):
    days = list(generate_days(42, START, 14))
    expected = {}
    for day in days:
        write_day(day, tmp_path)
        load_day(conn, tmp_path, day.business_date)
        for row in day.tables["products"]:
            expected.setdefault(row["product_id"], []).append(
                (day.business_date, row["unit_price"])
            )
    conn.commit()
    build()
    found = {}
    for row in conn.execute("SELECT * FROM mart.dim_product_history ORDER BY valid_from"):
        found.setdefault(row["product_id"], []).append((row["valid_from"], row["unit_price"]))
    assert found == expected and max(map(len, found.values())) > 1
    # Giá bán trên từng dòng hàng phải bằng giá niêm yết đang có hiệu lực ngày hôm đó.
    wrong = conn.execute(
        """SELECT count(*) AS n FROM mart.fct_order_line l
           LEFT JOIN mart.dim_product_history p ON p.product_id = l.product_id
                AND l.business_date >= p.valid_from
                AND (p.valid_to IS NULL OR l.business_date < p.valid_to)
           WHERE p.unit_price IS DISTINCT FROM l.unit_price"""
    ).fetchone()
    assert wrong["n"] == 0
