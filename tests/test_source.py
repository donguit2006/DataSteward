"""Lấy file từ nguồn về, giữ lại bản cũ, và so hai bên."""

import os
from datetime import date, timedelta

import pytest

from datasteward.config import get_settings
from datasteward.generator.sales import TABLES, generate_days, write_day
from datasteward.ingestion.loader import load_day, load_file
from datasteward.ingestion.source import compare_day, fetch_day, file_path, save_file

DAY = date(2026, 10, 1)


@pytest.fixture
def folders(conn):
    settings = get_settings()
    write_day(next(generate_days(42, DAY, 1)), settings.source_dir)
    return settings


def received(table):
    return file_path(get_settings().incoming_dir, DAY, table)


def make_older(path, seconds):
    then = path.stat().st_mtime - seconds
    os.utime(path, (then, then))


def test_missing_files_are_fetched_once(folders):
    assert fetch_day(DAY) == [f"2026-10-01/{table}.csv" for table in TABLES]
    assert (
        received("orders").read_bytes() == file_path(folders.source_dir, DAY, "orders").read_bytes()
    )
    assert fetch_day(DAY) == []
    assert fetch_day(date(2026, 10, 2)) == []  # nguồn chưa có gì cho ngày này


def test_newer_file_at_the_source_replaces_the_old_one_and_keeps_it(folders):
    fetch_day(DAY)
    source = file_path(folders.source_dir, DAY, "orders")
    old = received("orders").read_bytes()
    make_older(received("orders"), 60)
    source.write_bytes(old + b"9999,1,2026-10-01,completed,1000\n")

    assert fetch_day(DAY) == ["2026-10-01/orders.csv"]
    assert received("orders").read_bytes() == source.read_bytes()
    [archived] = (folders.archive_dir / "2026-10-01").iterdir()
    assert archived.name.startswith("orders.") and archived.read_bytes() == old
    assert [path.name for path in received("orders").parent.glob("*.part")] == []


def test_uploaded_file_is_not_overwritten_unless_asked(folders):
    fetch_day(DAY)
    make_older(file_path(folders.source_dir, DAY, "orders"), 60)
    assert save_file(DAY, "orders", b"order_id\n1\n")
    assert not save_file(DAY, "orders", b"order_id\n1\n")  # giống hệt thì thôi

    assert fetch_day(DAY) == []
    assert fetch_day(DAY, replace=True) == ["2026-10-01/orders.csv"]
    assert received("orders").read_bytes() != b"order_id\n1\n"


def test_table_name_cannot_leave_the_folder(folders):
    with pytest.raises(ValueError, match="không hợp lệ"):
        save_file(DAY, "../../.env", b"")


def test_compare_day_tells_what_is_wrong_with_each_file(folders, conn):
    fetch_day(DAY)
    received("order_items").write_text("order_id,line_no\n1,1\n", encoding="utf-8")
    received("payments").write_bytes(b"a,b\n1")  # hỏng
    received("products").unlink()
    file_path(folders.source_dir, DAY, "customers").unlink()
    load_day(conn, folders.incoming_dir, DAY)
    load_file(conn, folders.incoming_dir, "orders", DAY, force=True)

    files = {file.pop("table"): file for file in compare_day(conn, DAY)}
    assert list(files) == TABLES
    orders = len(received("orders").read_text(encoding="utf-8").splitlines()) - 1
    assert files["orders"] == {
        "in_source": True,
        "received": True,
        "same_as_source": True,
        "source_rows": orders,
        "received_rows": orders,
        "loads": 2,
        "is_loaded": True,
        "load_error": None,
    }
    assert files["order_items"]["received_rows"] == 1
    assert files["order_items"]["source_rows"] > 1
    assert not files["order_items"]["same_as_source"]
    assert files["payments"] | {"source_rows": 0} == {
        "in_source": True,
        "received": True,
        "same_as_source": False,
        "source_rows": 0,
        "received_rows": None,
        "loads": 0,
        "is_loaded": False,
        "load_error": "dòng dữ liệu 1 có 1 ô, cần 2",
    }
    assert not files["products"]["received"] and files["products"]["source_rows"] > 0
    assert not files["customers"]["in_source"] and files["customers"]["loads"] == 1


def test_file_of_another_day_says_why_it_was_refused(folders, conn):
    """Gửi nhầm file hôm trước: đọc được, nhưng chạy lại bao nhiêu lần cũng không nạp."""
    next_day = DAY + timedelta(days=1)
    write_day(list(generate_days(42, DAY, 2))[1], folders.source_dir)
    fetch_day(DAY)
    fetch_day(next_day)
    save_file(next_day, "orders", received("orders").read_bytes())

    def orders():
        return next(f for f in compare_day(conn, next_day) if f["table"] == "orders")

    assert orders()["load_error"] is None  # chưa thử nạp thì chưa có gì để báo
    load_day(conn, folders.incoming_dir, DAY)
    load_day(conn, folders.incoming_dir, next_day)
    assert orders()["load_error"] == "nội dung giống hệt file ngày 01/10/2026"

    fetch_day(next_day, replace=True)
    load_day(conn, folders.incoming_dir, next_day)
    assert orders()["is_loaded"] and orders()["load_error"] is None
