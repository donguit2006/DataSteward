from datetime import date

from datasteward.config import get_settings
from datasteward.generator.sales import generate_days, write_day
from datasteward.orchestration.definitions import defs


def test_daily_pipeline_runs_one_partition(conn, tmp_path, monkeypatch):
    monkeypatch.setattr(get_settings(), "incoming_dir", tmp_path)
    write_day(next(generate_days(42, date(2026, 10, 1), 1)), tmp_path)

    result = defs.get_job_def("daily_pipeline").execute_in_process(partition_key="2026-10-01")

    assert result.success
    history = conn.execute("SELECT DISTINCT status, dagster_run_id FROM ops.load_history")
    assert history.fetchall() == [{"status": "success", "dagster_run_id": result.run_id}]
    checks = conn.execute("SELECT count(*) AS n, bool_and(passed) AS ok FROM ops.check_result")
    assert checks.fetchone() == {"n": 17, "ok": True}
