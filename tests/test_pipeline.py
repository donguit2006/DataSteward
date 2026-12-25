"""Nhật ký lần chạy: ghi đúng từng bước, không để hai lần giẫm lên nhau, không kẹt ở "đang chạy"."""

import threading
from datetime import date

import pytest
from dagster import (
    AssetKey,
    DagsterInstance,
    ReexecutionOptions,
    execute_job,
    reconstructable,
)
from typer.testing import CliRunner

from datasteward.cli import app
from datasteward.config import get_settings
from datasteward.db import connect
from datasteward.dbt_runner import BuildResult, DbtError, build
from datasteward.faults.demo import prepare_demo
from datasteward.generator.sales import generate_days, write_day
from datasteward.ingestion.source import fetch_day, file_path
from datasteward.orchestration import definitions as orchestration
from datasteward.orchestration.definitions import defs
from datasteward.pipeline import close_dead_runs, record_step, run_pipeline, start_run

START = date(2026, 10, 1)


@pytest.fixture(scope="module", autouse=True)
def staging_views(test_database):
    build()


@pytest.fixture
def source(conn):
    """Ở nguồn có file đúng của ba ngày."""
    for day in generate_days(42, START, 3):
        write_day(day, get_settings().source_dir)


@pytest.fixture
def quick_build(monkeypatch):
    """Staging là view nên các luật vẫn đúng khi không chạy dbt."""
    for module in ("cli", "pipeline", "orchestration.definitions", "faults.demo"):
        monkeypatch.setattr(f"datasteward.{module}.build", lambda *days: BuildResult("", 14, 2))


def runs(conn):
    found = conn.execute(
        """SELECT r.source, r.status, r.start_date, r.end_date, r.finished_at IS NOT NULL AS ended,
                  (SELECT json_object_agg(step, json_build_array(s.status, s.error))
                   FROM ops.pipeline_step s WHERE s.run_id = r.run_id) AS steps
           FROM ops.pipeline_run r ORDER BY started_at"""
    ).fetchall()
    conn.commit()
    return found


def details(conn, step):
    row = conn.execute(
        "SELECT details FROM ops.pipeline_step WHERE step = %s ORDER BY started_at DESC", (step,)
    ).fetchone()
    conn.commit()
    return row["details"]


def test_backfill_is_recorded_step_by_step(conn, source, quick_build):
    result = CliRunner().invoke(app, ["backfill", "--start", "2026-10-01", "--days", "3"])
    assert result.exit_code == 0, result.output
    assert "2026-10-01/orders.csv: lấy bản mới ở nguồn" in result.output
    [run] = runs(conn)
    assert run == {
        "source": "command",
        "status": "done",
        "start_date": START,
        "end_date": date(2026, 10, 3),
        "ended": True,
        "steps": {name: ["done", None] for name in ("ingest", "transform", "check")},
    }
    rows = conn.execute("SELECT sum(row_count) AS n FROM ops.load_history").fetchone()["n"]
    assert details(conn, "ingest") == {
        "fetched_files": 15,
        "loaded_files": 15,
        "unchanged_files": 0,
        "failed_files": 0,
        "rows": rows,
        "replaced_loads": 0,
    }
    assert details(conn, "transform") == {"models": 14, "warnings": 2}
    assert details(conn, "check")["failed"] == 0


def test_run_from_the_web_fetches_the_right_file_and_closes_the_incident(conn, source, quick_build):
    fetch_day(START)
    received = file_path(get_settings().incoming_dir, START, "orders")
    lines = received.read_bytes().splitlines(keepends=True)
    received.write_bytes(b"".join([*lines, lines[-1]]))  # đơn cuối bị lặp hai lần
    CliRunner().invoke(app, ["backfill", "--start", "2026-10-01"])
    [incident] = conn.execute("SELECT incident_id, status FROM ops.incident").fetchall()
    assert incident["status"] == "open"
    conn.commit()

    # File đã nhận mới hơn bản ở nguồn, nên chạy lại bình thường thì vẫn là file hỏng.
    for refetch, status in ((False, "open"), (True, "resolved")):
        run_id = start_run(conn, "web", START, START)
        conn.commit()
        run_pipeline(run_id, START, START, refetch=refetch)
        assert conn.execute("SELECT status FROM ops.incident").fetchone()["status"] == status
        conn.commit()
    assert details(conn, "ingest") | {"rows": 0} == {
        "fetched_files": 1,
        "loaded_files": 1,
        "unchanged_files": 4,
        "failed_files": 0,
        "rows": 0,
        "replaced_loads": 1,
    }
    assert details(conn, "check")["resolved_incidents"] == [
        {"incident_id": incident["incident_id"], "business_date": "2026-10-01"}
    ]
    assert [run["status"] for run in runs(conn)] == ["done"] * 3


def test_broken_step_ends_the_run(conn, source, monkeypatch):
    def broken(*days):
        raise DbtError("Database Error in model fct_payment" + " dài dòng" * 1000)

    monkeypatch.setattr("datasteward.pipeline.build", broken)
    run_id = start_run(conn, "web", START, START)
    conn.commit()
    run_pipeline(run_id, START, START)  # chạy nền nên không ném lỗi cho ai
    [run] = runs(conn)
    assert run["status"] == "failed" and run["ended"]
    assert run["steps"]["ingest"] == ["done", None] and "check" not in run["steps"]
    status, error = run["steps"]["transform"]
    assert status == "failed"
    assert error.startswith("Database Error in model fct_payment") and len(error) == 4000

    # Chạy bằng lệnh thì người chạy phải thấy lỗi.
    monkeypatch.setattr("datasteward.cli.build", broken)
    result = CliRunner().invoke(app, ["backfill", "--start", "2026-10-01"])
    assert isinstance(result.exception, DbtError)
    assert runs(conn)[1]["status"] == "failed"


def test_two_steps_never_run_at_the_same_time(conn):
    first, second = (start_run(conn, "command", START, START) for _ in range(2))
    conn.commit()
    order = []

    def wait_for_turn():
        with record_step(second, "transform"):
            order.append("bước sau")

    with record_step(first, "transform"):
        waiting = threading.Thread(target=wait_for_turn)
        waiting.start()
        waiting.join(0.5)
        assert waiting.is_alive()
        order.append("bước trước")
    waiting.join(10)
    assert order == ["bước trước", "bước sau"]


def test_dead_runs_are_closed_but_living_ones_are_not(conn, monkeypatch):
    names = ("killed", "between_steps", "silent", "just_started")
    ids = {name: start_run(conn, "dagster", START, START) for name in names}
    conn.commit()
    for name in ("between_steps", "silent"):
        with record_step(ids[name], "ingest"):
            pass
    for table, column in (("pipeline_run", "started_at"), ("pipeline_step", "finished_at")):
        conn.execute(
            f"UPDATE ops.{table} SET {column} = now() - interval '11 minutes' WHERE run_id = %s",
            (ids["silent"],),
        )
    conn.execute(
        "INSERT INTO ops.pipeline_step (run_id, step) VALUES (%s, 'ingest')", (ids["killed"],)
    )
    conn.commit()

    def statuses():
        close_dead_runs(conn)
        conn.commit()
        rows = conn.execute("SELECT run_id, status FROM ops.pipeline_run").fetchall()
        conn.commit()
        found = {row["run_id"]: row["status"] for row in rows}
        return {name: found[ids[name]] for name in names}

    # Có bước khác đang chạy thì chưa biết ai sống ai chết, nên chưa đóng gì.
    with record_step(ids["just_started"], "ingest"):
        assert set(statuses().values()) == {"running"}
    assert statuses() == {
        "killed": "failed",
        "between_steps": "running",
        "silent": "failed",
        "just_started": "running",
    }
    [step] = conn.execute(
        "SELECT status, error FROM ops.pipeline_step WHERE run_id = %s", (ids["killed"],)
    ).fetchall()
    assert step == {"status": "failed", "error": "Bị ngắt giữa chừng"}


@pytest.mark.parametrize(
    ("tags", "source_name"),
    [({}, "dagster"), ({"dagster/schedule_name": "daily_pipeline_schedule"}, "schedule")],
)
def test_dagster_runs_are_recorded(conn, source, quick_build, tags, source_name):
    result = defs.get_job_def("daily_pipeline").execute_in_process(
        partition_key="2026-10-02", tags=tags
    )
    [run] = runs(conn)
    assert (run["source"], run["status"], run["start_date"]) == (
        source_name,
        "done",
        date(2026, 10, 2),
    )
    assert list(run["steps"]) == ["ingest", "transform", "check"]
    [saved] = conn.execute("SELECT run_id FROM ops.pipeline_run").fetchall()
    assert saved["run_id"] == result.run_id


def test_dagster_run_of_one_asset_has_one_step(conn, source, quick_build):
    defs.get_job_def("daily_pipeline").execute_in_process(
        partition_key="2026-10-01", asset_selection=[AssetKey("raw_tables")]
    )
    [run] = runs(conn)
    assert run["status"] == "done" and run["steps"] == {"ingest": ["done", None]}


def daily_job():
    return defs.get_job_def("daily_pipeline")


def test_resuming_a_broken_dagster_run_has_only_the_steps_left(
    conn, source, quick_build, monkeypatch
):
    """Nút "Re-execute from failure" của Dagster: bước đã xong thì không chạy lại."""

    def broken(*days):
        raise DbtError("thiếu cột")

    good = orchestration.build
    options = {
        "run_config": {"execution": {"config": {"in_process": {}}}},
        "tags": {"dagster/partition": "2026-10-01"},
    }
    with DagsterInstance.ephemeral() as instance:
        monkeypatch.setattr(orchestration, "build", broken)
        first = execute_job(reconstructable(daily_job), instance, **options)
        assert not first.success
        monkeypatch.setattr(orchestration, "build", good)
        resume = ReexecutionOptions.from_failure(first.run_id, instance)
        assert execute_job(
            reconstructable(daily_job), instance, reexecution_options=resume, **options
        ).success

    before, after = runs(conn)
    assert before["status"] == "failed" and list(before["steps"]) == ["ingest", "transform"]
    assert after["status"] == "done" and list(after["steps"]) == ["transform", "check"]
    planned = conn.execute("SELECT steps FROM ops.pipeline_run ORDER BY started_at").fetchall()
    assert [run["steps"] for run in planned] == [
        ["ingest", "transform", "check"],
        ["transform", "check"],
    ]


def test_demo_is_one_run_and_the_source_keeps_the_right_files(conn, quick_build, tmp_path):
    incidents = prepare_demo(conn, get_settings().incoming_dir)
    assert len(incidents) == 4
    [run] = runs(conn)
    assert run["source"] == "command" and run["status"] == "done"
    assert details(conn, "ingest")["loaded_files"] == 151  # một file bị nạp hai lần
    assert len(details(conn, "check")["open_incidents"]) == 4

    # Lấy lại file từ nguồn rồi chạy lại là cả bốn sự cố đều đóng.
    for day in [
        row["business_date"]
        for row in conn.execute("SELECT business_date FROM ops.incident ORDER BY 1").fetchall()
    ]:
        run_id = start_run(conn, "web", day, day)
        conn.commit()
        run_pipeline(run_id, day, day, refetch=True)
    with connect() as other:
        left = other.execute("SELECT count(*) AS n FROM ops.incident WHERE status <> 'resolved'")
        assert left.fetchone()["n"] == 0
