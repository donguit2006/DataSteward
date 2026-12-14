from datetime import date

import pytest

from datasteward.generator.sales import COLUMNS, TABLES, generate_days, write_day
from datasteward.ingestion.loader import infer_type, load_day, load_file

START = date(2026, 10, 1)


def count(conn, table):
    return conn.execute(f"SELECT count(*) AS n FROM raw.{table}").fetchone()["n"]  # noqa: S608


def write_file(tmp_path, table, content: bytes):
    folder = tmp_path / START.isoformat()
    folder.mkdir(exist_ok=True)
    (folder / f"{table}.csv").write_bytes(content)


def test_load_14_days_twice_does_not_duplicate(conn, tmp_path):
    days = list(generate_days(42, START, 14))
    for day in days:
        write_day(day, tmp_path)
        results = load_day(conn, tmp_path, day.business_date)
        assert [r.status for r in results] == ["success"] * 5

    expected = {t: sum(len(d.tables[t]) for d in days) for t in TABLES}
    assert {t: count(conn, t) for t in TABLES} == expected

    for day in days:
        results = load_day(conn, tmp_path, day.business_date)
        assert [r.status for r in results] == ["skipped"] * 5
    assert {t: count(conn, t) for t in TABLES} == expected
    statuses = conn.execute(
        "SELECT status, count(*) AS n FROM ops.load_history GROUP BY 1 ORDER BY 1"
    ).fetchall()
    assert statuses == [{"status": "skipped", "n": 70}, {"status": "success", "n": 70}]


def test_force_loads_again(conn, tmp_path):
    day = next(generate_days(42, START, 1))
    write_day(day, tmp_path)
    load_file(conn, tmp_path, "orders", START)
    assert load_file(conn, tmp_path, "orders", START, force=True).status == "success"
    assert count(conn, "orders") == 2 * len(day.tables["orders"])


def test_raw_keeps_original_values_and_schema_snapshot(conn, tmp_path):
    write_day(next(generate_days(42, START, 1)), tmp_path)
    load_id = load_file(conn, tmp_path, "orders", START).load_id
    row = conn.execute("SELECT data FROM raw.orders WHERE row_num = 1").fetchone()["data"]
    assert list(row) and set(row) == set(COLUMNS["orders"])
    assert row["order_date"] == "2026-10-01"
    snapshot = conn.execute(
        "SELECT column_name, data_type FROM ops.schema_snapshot WHERE load_id = %s"
        " ORDER BY position",
        (load_id,),
    ).fetchall()
    assert [tuple(s.values()) for s in snapshot] == [
        ("order_id", "integer"),
        ("customer_id", "integer"),
        ("order_date", "date"),
        ("status", "text"),
        ("total_amount", "integer"),
    ]


def test_strange_and_missing_columns_still_load(conn, tmp_path):
    write_file(tmp_path, "orders", b"order_id,new_col\n1,x\n2,\n")
    assert load_file(conn, tmp_path, "orders", START).status == "success"
    rows = conn.execute("SELECT data FROM raw.orders ORDER BY row_num").fetchall()
    assert [r["data"] for r in rows] == [
        {"order_id": "1", "new_col": "x"},
        {"order_id": "2", "new_col": ""},
    ]


@pytest.mark.parametrize(
    "content",
    [b"", b"a,b\n1\n", b"a,a\n1,2\n", b"a,b\n\xff\xfe,1\n", b'a,b\n"1,2\n', b"a,b\n1,\x00\n"],
)
def test_broken_file_is_recorded_as_failed(conn, tmp_path, content):
    write_file(tmp_path, "orders", content)
    result = load_file(conn, tmp_path, "orders", START)
    assert result.status == "failed" and result.error
    assert count(conn, "orders") == 0
    history = conn.execute("SELECT status, row_count FROM ops.load_history").fetchall()
    assert history == [{"status": "failed", "row_count": 0}]


def test_missing_file_does_not_stop_other_tables(conn, tmp_path):
    write_day(next(generate_days(42, START, 1)), tmp_path)
    (tmp_path / START.isoformat() / "products.csv").unlink()
    statuses = {r.source_table: r.status for r in load_day(conn, tmp_path, START)}
    assert statuses.pop("products") == "failed"
    assert set(statuses.values()) == {"success"}


def test_failed_file_can_be_loaded_after_fix(conn, tmp_path):
    write_file(tmp_path, "orders", b"a,b\n1\n")
    load_file(conn, tmp_path, "orders", START)
    assert load_file(conn, tmp_path, "orders", START).status == "failed"
    write_file(tmp_path, "orders", b"a,b\n1,2\n")
    assert load_file(conn, tmp_path, "orders", START).status == "success"


@pytest.mark.parametrize(
    ("values", "expected"),
    [
        (["1", "-20", ""], "integer"),
        (["1", "2.5"], "numeric"),
        (["007"], "text"),
        (["2026-10-01"], "date"),
        (["2026-02-30"], "text"),
        (["2026-10-01 08:00:00"], "timestamp"),
        (["", ""], "empty"),
        ([], "empty"),
        (["1", "x"], "text"),
    ],
)
def test_infer_type(values, expected):
    assert infer_type(values) == expected
