"""Truy vấn kết quả đánh giá, dùng chung cho CLI và API."""

from typing import Any

from datasteward.db import DictConnection

_TOTALS = """count(*)::int AS scenarios,
    count(*) FILTER (WHERE r.type_correct)::int AS type_correct,
    count(*) FILTER (WHERE r.table_correct)::int AS table_correct,
    count(*) FILTER (WHERE r.type_correct AND r.table_correct)::int AS both_correct,
    round(avg(r.steps), 1)::float AS avg_steps,
    round(avg(r.tokens))::int AS avg_tokens,
    round(avg(r.duration_ms))::int AS avg_duration_ms"""


def list_runs(conn: DictConnection) -> list[dict[str, Any]]:
    """Các lượt chạy có kết quả, mới nhất trước."""
    return conn.execute(
        f"""SELECT run_id, method, model, prompt_version, created_at,
                   min(s.suite) AS suite, {_TOTALS}
            FROM eval.run JOIN eval.result r USING (run_id)
            JOIN eval.scenario s USING (scenario_id)
            WHERE s.suite IN ('main', 'hard')  -- bỏ qua bộ kịch bản cũ đã bị thay
            GROUP BY run_id ORDER BY run_id DESC"""  # noqa: S608
    ).fetchall()


def suites_in_run(conn: DictConnection, run_id: int) -> set[str]:
    rows = conn.execute(
        """SELECT DISTINCT suite FROM eval.result JOIN eval.scenario USING (scenario_id)
           WHERE run_id = %s""",
        (run_id,),
    )
    return {row["suite"] for row in rows}


def totals_by(conn: DictConnection, run_id: int, column: str) -> list[dict[str, Any]]:
    """Kết quả gộp theo `fault_type` hoặc `is_holdout`."""
    if column not in ("fault_type", "is_holdout"):
        raise ValueError(column)
    return conn.execute(
        f"""SELECT s.{column}, {_TOTALS}
            FROM eval.result r JOIN eval.scenario s USING (scenario_id)
            WHERE run_id = %s GROUP BY 1 ORDER BY 1""",  # noqa: S608
        (run_id,),
    ).fetchall()


def list_results(conn: DictConnection, run_id: int) -> list[dict[str, Any]]:
    """Từng kịch bản trong một lượt. Chỉ kèm `trace` ở ca sai cho nhẹ."""
    return conn.execute(
        """SELECT r.scenario_id, s.is_holdout, s.fault_type, s.root_cause_table,
                  r.predicted_type, r.predicted_table, r.type_correct, r.table_correct,
                  r.steps, r.tokens, r.duration_ms,
                  CASE WHEN NOT (r.type_correct AND r.table_correct) THEN r.trace END AS trace
           FROM eval.result r JOIN eval.scenario s USING (scenario_id)
           WHERE run_id = %s ORDER BY scenario_id""",
        (run_id,),
    ).fetchall()
