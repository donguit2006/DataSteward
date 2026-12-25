"""Chạy mọi luật cho một ngày, lưu kết quả, mở sự cố khi có cảnh báo và đóng khi đã đạt lại."""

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
    resolved_incident_id: int | None = None  # sự cố cũ vừa được đóng vì mọi luật đã đạt lại
    alerts_changed: bool = False  # sự cố mới, hoặc cảnh báo khác lần kiểm tra trước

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
        incident_id = resolved_id = None
        alerts_changed = False
        if failed_ids:
            incident_id, alerts_changed = _record_incident(conn, business_date, run_id, failed_ids)
        else:
            resolved_id = _resolve_incident(conn, business_date)
    return CheckRun(run_id, business_date, outcomes, incident_id, resolved_id, alerts_changed)


def _resolve_incident(conn: DictConnection, business_date: date) -> int | None:
    """Đóng sự cố của ngày này, nếu có. Danh sách cảnh báo cũ giữ nguyên để xem lại."""
    row = conn.execute(
        """UPDATE ops.incident SET status = 'resolved', resolved_at = now()
           WHERE business_date = %s AND status <> 'resolved' RETURNING incident_id""",
        (business_date,),
    ).fetchone()
    return row and row["incident_id"]


def _record_incident(
    conn: DictConnection, business_date: date, run_id: str, failed_ids: list[int]
) -> tuple[int, bool]:
    """Mỗi ngày tối đa một sự cố. Trả về mã sự cố và cảnh báo có khác lần trước không.

    Cảnh báo y như lần kiểm tra trước thì giữ trạng thái. Cảnh báo khác đi (kể cả lần trước đã đạt)
    nghĩa là dữ liệu đã đổi, kết luận cũ có thể không còn đúng, nên sự cố mở lại.
    """
    title = f"{len(failed_ids)} cảnh báo chất lượng ngày {business_date:%d/%m/%Y}"
    incident = conn.execute(
        """INSERT INTO ops.incident (business_date, title) VALUES (%s, %s)
           ON CONFLICT (business_date) DO UPDATE SET title = excluded.title RETURNING *""",
        (business_date, title),
    ).fetchone()
    incident_id = incident["incident_id"]
    previous = conn.execute(
        """SELECT run_id FROM ops.check_result WHERE business_date = %s AND run_id <> %s
           ORDER BY check_id DESC LIMIT 1""",
        (business_date, run_id),
    ).fetchone()
    changed = previous is None or _alerts(conn, previous["run_id"]) != _alerts(conn, run_id)
    if changed and incident["status"] != "investigating":
        conn.execute(
            """UPDATE ops.incident SET status = 'open', resolved_at = NULL, resolution_note = NULL,
                      resolved_by = NULL
               WHERE incident_id = %s""",
            (incident_id,),
        )
    conn.execute("DELETE FROM ops.incident_check WHERE incident_id = %s", (incident_id,))
    conn.execute(
        "INSERT INTO ops.incident_check SELECT %s, unnest(%s::bigint[])", (incident_id, failed_ids)
    )
    return incident_id, changed


def _alerts(conn: DictConnection, run_id: str) -> set[tuple]:
    # Kèm lý do: file không tới rồi file hỏng đều đo được 0, nhưng là hai chuyện khác nhau.
    rows = conn.execute(
        "SELECT check_name, table_name, observed_value, details->>'reason' AS reason"
        " FROM ops.check_result WHERE run_id = %s AND NOT passed",
        (run_id,),
    )
    return {tuple(row.values()) for row in rows}
