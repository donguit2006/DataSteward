"""Truy vấn kết quả đánh giá, dùng chung cho CLI và API."""

from typing import Any

from datasteward.db import DictConnection
from datasteward.faults.stories import story

# `scenarios` đếm kịch bản, `attempts` đếm lần chạy. Số câu đúng tính trên lần chạy.
_TOTALS = """count(DISTINCT r.scenario_id)::int AS scenarios,
    count(*)::int AS attempts,
    count(*) FILTER (WHERE r.type_correct)::int AS type_correct,
    count(*) FILTER (WHERE r.table_correct)::int AS table_correct,
    count(*) FILTER (WHERE r.type_correct AND r.table_correct)::int AS both_correct,
    round(avg(r.steps), 1)::float AS avg_steps,
    round(avg(r.tokens))::int AS avg_tokens,
    round(avg(r.cache_read_tokens))::int AS avg_cache_read_tokens,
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


def stability(conn: DictConnection, run_id: int) -> dict[str, int]:
    """Số kịch bản đúng ở mọi lần chạy, và số kịch bản lúc đúng lúc sai."""
    return conn.execute(
        """SELECT count(*) FILTER (WHERE always)::int AS always_correct,
                  count(*) FILTER (WHERE sometimes AND NOT always)::int AS sometimes_correct
           FROM (SELECT bool_and(type_correct AND table_correct) AS always,
                        bool_or(type_correct AND table_correct) AS sometimes
                 FROM eval.result WHERE run_id = %s GROUP BY scenario_id) s""",
        (run_id,),
    ).fetchone()


def pair_totals(conn: DictConnection, run_id: int) -> list[dict[str, Any]]:
    """Chấm theo cặp: hai ca cùng cảnh báo, một ca lỗi thật và một ca không phải lỗi.

    Lần chạy thứ n của ca này ghép với lần thứ n của ca kia. Nhóm không đủ hai vế (bộ chính,
    lỗi kép, khuyến mãi, hoặc lượt chạy dở) không được tính.
    """
    return conn.execute(
        """WITH pair AS (
               SELECT s.params->>'family' AS family, s.is_holdout,
                      bool_or(r.type_correct AND r.table_correct)
                          FILTER (WHERE s.fault_type <> 'not_an_error') AS fault_ok,
                      bool_or(r.type_correct AND r.table_correct)
                          FILTER (WHERE s.fault_type = 'not_an_error') AS normal_ok
               FROM eval.result r JOIN eval.scenario s USING (scenario_id)
               WHERE r.run_id = %s AND s.suite = 'hard'
               GROUP BY 1, 2, r.attempt
           )
           SELECT family, is_holdout, count(*)::int AS pairs,
                  count(*) FILTER (WHERE fault_ok AND normal_ok)::int AS both_correct,
                  count(*) FILTER (WHERE fault_ok AND NOT normal_ok)::int AS only_fault_correct,
                  count(*) FILTER (WHERE normal_ok AND NOT fault_ok)::int AS only_normal_correct,
                  count(*) FILTER (WHERE NOT fault_ok AND NOT normal_ok)::int AS none_correct
           FROM pair WHERE fault_ok IS NOT NULL AND normal_ok IS NOT NULL
           GROUP BY 1, 2 ORDER BY 1, 2""",
        (run_id,),
    ).fetchall()


def list_results(conn: DictConnection, run_id: int) -> list[dict[str, Any]]:
    """Từng lần chạy trong một lượt. Chỉ kèm `trace` ở ca sai cho nhẹ."""
    rows = conn.execute(
        """SELECT r.scenario_id, r.attempt, s.is_holdout, s.fault_type, s.root_cause_table,
                  s.params, r.predicted_type, r.predicted_table, r.type_correct, r.table_correct,
                  r.steps, r.tokens, r.duration_ms,
                  r.trace->'conclusion'->>'confidence' AS confidence,
                  CASE WHEN NOT (r.type_correct AND r.table_correct) THEN r.trace END AS trace
           FROM eval.result r JOIN eval.scenario s USING (scenario_id)
           WHERE run_id = %s ORDER BY scenario_id, attempt""",
        (run_id,),
    ).fetchall()
    for row in rows:
        params = row.pop("params")
        params.pop("business_date", None)
        row["story"] = story(row["fault_type"], row["root_cause_table"], params)
    return rows
