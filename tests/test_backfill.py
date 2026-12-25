"""Chạy lại nhiều ngày một lúc, bằng CLI và bằng Dagster."""

from datetime import date, timedelta

import pytest
from dagster._core.storage.tags import (
    ASSET_PARTITION_RANGE_END_TAG,
    ASSET_PARTITION_RANGE_START_TAG,
)
from typer.testing import CliRunner

from datasteward.checks.runner import run_checks
from datasteward.cli import app
from datasteward.config import get_settings
from datasteward.dbt_runner import BuildResult
from datasteward.generator.sales import generate_days, write_day
from datasteward.ingestion.loader import load_file
from datasteward.orchestration.definitions import defs

START = date(2026, 10, 1)


@pytest.fixture
def three_days(tmp_path, monkeypatch):
    monkeypatch.setattr(get_settings(), "incoming_dir", tmp_path)
    days = list(generate_days(42, START, 3))
    for day in days:
        write_day(day, tmp_path)
    return days


def payments_in_mart(conn):
    rows = conn.execute(
        "SELECT business_date, count(*) AS n FROM mart.fct_payment GROUP BY 1 ORDER BY 1"
    ).fetchall()
    conn.commit()
    return {row["business_date"]: row["n"] for row in rows}


def test_dagster_backfill_is_one_run(conn, three_days):
    job = defs.resolve_job_def("daily_pipeline")
    assert job.backfill_policy.max_partitions_per_run is None  # None: không giới hạn số ngày
    result = job.execute_in_process(
        tags={
            ASSET_PARTITION_RANGE_START_TAG: "2026-10-01",
            ASSET_PARTITION_RANGE_END_TAG: "2026-10-03",
        }
    )
    assert result.success
    loads = conn.execute(
        "SELECT dagster_run_id, count(DISTINCT business_date) AS days, count(*) AS files"
        " FROM ops.load_history GROUP BY 1"
    ).fetchall()
    assert loads == [{"dagster_run_id": result.run_id, "days": 3, "files": 15}]
    checked = conn.execute(
        "SELECT count(DISTINCT business_date) AS days, bool_and(passed) AS ok FROM ops.check_result"
    ).fetchone()
    assert checked == {"days": 3, "ok": True}
    assert payments_in_mart(conn) == {
        day.business_date: len(day.tables["payments"]) for day in three_days
    }


def test_cli_backfill_fixes_several_days(conn, tmp_path, three_days):
    runner = CliRunner()
    assert runner.invoke(app, ["backfill", "--start", "2026-10-01", "--days", "3"]).exit_code == 0
    clean = payments_in_mart(conn)
    assert len(clean) == 3
    for day in three_days[1:]:
        load_file(conn, tmp_path, "orders", day.business_date, force=True)
        assert run_checks(conn, day.business_date).incident_id
    conn.commit()

    result = runner.invoke(app, ["backfill", "--start", "2026-10-02", "--days", "2"])
    assert result.exit_code == 0, result.output
    assert result.output.count("đã xử lý xong") == 2
    assert payments_in_mart(conn) == clean


def test_cli_passes_the_exact_range_and_reports_missing_files(conn, three_days, monkeypatch):
    built = []
    monkeypatch.setattr(
        "datasteward.cli.build", lambda *days: built.append(days) or BuildResult("", 0, 0)
    )
    runner = CliRunner()
    fourth = START + timedelta(days=3)
    result = runner.invoke(app, ["backfill", "--start", "2026-10-03", "--days", "2"])
    assert result.exit_code == 1  # ngày 04/10 không có file, nhưng vẫn build và kiểm tra
    assert built == [(START + timedelta(days=2), fourth)]
    assert f"{fourth}: " in result.output and "KHÔNG ĐẠT schema_match" in result.output

    built.clear()
    assert runner.invoke(app, ["transform"]).exit_code == 0
    assert runner.invoke(app, ["transform", "--start", "2026-10-02"]).exit_code == 0
    assert built == [(), (START + timedelta(days=1), START + timedelta(days=1))]
    assert runner.invoke(app, ["backfill"]).exit_code == 2  # phải nói rõ từ ngày nào
