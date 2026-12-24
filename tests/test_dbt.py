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

    assert re.search(r"WARN=0 ERROR=0 SKIP=0", build())

    rows = conn.execute("SELECT * FROM mart.agg_daily_revenue ORDER BY order_date").fetchall()
    assert len(rows) == 14
    assert all(r["revenue"] == r["paid_amount"] > 0 for r in rows)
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

    assert "ERROR=0" in build()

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
    "dim_customer",
    "dim_date",
    "dim_product",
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
    assert "WARN=0" not in build()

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

    output = build(third.business_date, fourth.business_date)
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
    with pytest.raises(DbtError, match="paid"):
        build(START, START)
    assert mart_rows(conn)["fct_payment"] == before["fct_payment"]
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
