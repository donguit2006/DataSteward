"""Chất lượng qua nhiều ngày: luật nào hay báo, số đo nằm đâu so với khoảng cho phép."""

from typing import Annotated, Any

from fastapi import APIRouter, Query

from datasteward.api import models
from datasteward.checks.rules import allowed_range
from datasteward.db import connect

router = APIRouter()

# Một ngày có thể được kiểm tra nhiều lần. Lần mới nhất cho biết bây giờ thế nào, các lần trước cho
# biết ngày đó có từng hỏng hay không.
CHECKS = """
    WITH days AS (
        SELECT DISTINCT business_date FROM ops.check_result ORDER BY 1 DESC LIMIT %s
    ), runs AS (
        SELECT business_date, run_id,
               row_number() OVER (PARTITION BY business_date ORDER BY min(check_id)) AS nth,
               count(*) OVER (PARTITION BY business_date) AS times
        FROM ops.check_result JOIN days USING (business_date) GROUP BY 1, 2
    )
    SELECT business_date, check_name, table_name, passed, observed_value, expected,
           nth = 1 AS is_first, nth = times AS is_latest
    FROM ops.check_result JOIN runs USING (business_date, run_id)
    ORDER BY business_date DESC, nth DESC, check_id
"""


@router.get("/api/quality", response_model=models.Quality)
def get_quality(days: Annotated[int, Query(ge=1, le=90)] = 30) -> Any:
    with connect() as conn:
        checks = conn.execute(CHECKS, (days,)).fetchall()
        incidents = conn.execute(
            """SELECT incident_id, business_date, status, root_cause_type,
                      extract(epoch FROM resolved_at - i.created_at)::int / 60 AS minutes_open
               FROM ops.incident i LEFT JOIN LATERAL (
                   SELECT root_cause_type FROM ops.investigation JOIN ops.review
                          USING (investigation_id)
                   WHERE incident_id = i.incident_id AND verdict = 'confirmed'
                   ORDER BY investigation_id DESC LIMIT 1
               ) AS cause ON true
               WHERE business_date = ANY(%s) ORDER BY business_date""",
            ([check["business_date"] for check in checks],),
        ).fetchall()

    dates = sorted({check["business_date"] for check in checks})
    closed = {i["business_date"] for i in incidents if i["status"] == "resolved"}
    # Thứ tự các luật theo lần kiểm tra mới nhất, vì `checks` xếp lần đó lên đầu.
    rules = dict.fromkeys((check["check_name"], check["table_name"]) for check in checks)
    latest = {_key(check): check for check in checks if check["is_latest"]}
    ever_failed = {_key(check) for check in checks if not check["passed"]}

    def cell(day: Any, rule: tuple[str, str]) -> dict[str, Any] | None:
        check = latest.get((day, *rule))
        if check is None:
            return None
        if check["passed"]:
            state = "fixed" if (day, *rule) in ever_failed else "passed"
        else:
            state = "accepted" if day in closed else "failing"
        low, high = allowed_range(check["expected"]) or (None, None)
        return {
            "state": state,
            "observed_value": check["observed_value"],
            "low": low,
            "high": high,
        }

    failed_first = {c["business_date"] for c in checks if c["is_first"] and not c["passed"]}
    return {
        "days": dates,
        "passed_first_time": len(dates) - len(failed_first),
        "rules": [
            {
                "check_name": rule[0],
                "table_name": rule[1],
                "expected": next(
                    (
                        latest[day, *rule]["expected"]
                        for day in reversed(dates)
                        if (day, *rule) in latest
                    ),
                    None,
                ),
                "cells": [cell(day, rule) for day in dates],
            }
            for rule in rules
        ],
        "incidents": incidents,
    }


def _key(check: dict[str, Any]) -> tuple[Any, str, str]:
    return check["business_date"], check["check_name"], check["table_name"]
