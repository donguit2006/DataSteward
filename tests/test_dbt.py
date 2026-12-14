import re
from datetime import date

from datasteward.db import connect_agent
from datasteward.dbt_runner import build
from datasteward.generator.sales import generate_days, write_day
from datasteward.ingestion.loader import load_day, load_file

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
