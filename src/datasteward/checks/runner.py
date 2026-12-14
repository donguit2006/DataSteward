"""Chạy mọi luật cho một ngày, lưu kết quả và gộp cảnh báo thành sự cố."""

from dataclasses import dataclass
from datetime import date
from uuid import uuid4

from psycopg.types.json import Jsonb

from datasteward.checks.rules import ALL_RULES, CheckOutcome
from datasteward.db import DictConnection


@dataclass
class CheckRun:
    run_id: str
    business_date: date
    outcomes: list[CheckOutcome]
    incident_id: int | None  # None khi mọi luật đều đạt

    @property
    def failures(self) -> list[CheckOutcome]:
        return [outcome for outcome in self.outcomes if not outcome.passed]


def run_checks(conn: DictConnection, business_date: date) -> CheckRun:
    run_id = uuid4().hex
    with conn.transaction():
        outcomes = [outcome for rule in ALL_RULES for outcome in rule(conn, business_date)]
        failed_ids = []
        for outcome in outcomes:
            check_id = conn.execute(
                """INSERT INTO ops.check_result
                       (run_id, business_date, check_name, table_name, passed, observed_value,
                        expected, details)
                   VALUES (%s, %s, %s, %s, %s, %s, %s, %s) RETURNING check_id""",
                (
                    run_id,
                    business_date,
                    outcome.check_name,
                    outcome.table_name,
                    outcome.passed,
                    outcome.observed_value,
                    outcome.expected,
                    Jsonb(outcome.details),
                ),
            ).fetchone()["check_id"]
            if not outcome.passed:
                failed_ids.append(check_id)
        incident_id = _record_incident(conn, business_date, failed_ids) if failed_ids else None
    return CheckRun(run_id, business_date, outcomes, incident_id)


def _record_incident(conn: DictConnection, business_date: date, failed_ids: list[int]) -> int:
    """Mỗi ngày tối đa một sự cố. Chạy lại thì cập nhật danh sách cảnh báo, giữ trạng thái."""
    title = f"{len(failed_ids)} cảnh báo chất lượng ngày {business_date:%d/%m/%Y}"
    incident_id = conn.execute(
        """INSERT INTO ops.incident (business_date, title) VALUES (%s, %s)
           ON CONFLICT (business_date) DO UPDATE SET title = excluded.title
           RETURNING incident_id""",
        (business_date, title),
    ).fetchone()["incident_id"]
    conn.execute("DELETE FROM ops.incident_check WHERE incident_id = %s", (incident_id,))
    conn.execute(
        "INSERT INTO ops.incident_check SELECT %s, unnest(%s::bigint[])", (incident_id, failed_ids)
    )
    return incident_id
