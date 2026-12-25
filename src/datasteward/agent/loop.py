"""Vòng lặp điều tra: hỏi LLM, chạy công cụ, lưu bước, lặp lại đến khi có kết luận."""

import json
import logging
import time
from dataclasses import dataclass
from datetime import date
from itertools import count
from pathlib import Path
from typing import Any

from psycopg import errors
from psycopg.types.json import Jsonb

from datasteward.agent.llm import (
    LLMClient,
    LLMError,
    LLMResponse,
    Message,
    ToolResultMessage,
    ToolSpec,
    UserMessage,
)
from datasteward.agent.schemas import TYPES_WITHOUT_TABLE, Conclusion
from datasteward.agent.tools import (
    SUBMIT_TOOL,
    TOOLS,
    ToolError,
    parse_args,
    raw_table,
    run_tool,
)
from datasteward.config import get_settings
from datasteward.db import DictConnection, connect, connect_agent

logger = logging.getLogger(__name__)

PROMPT_VERSION = "investigate_v5"


class AlreadyRunningError(Exception):
    pass


class IncidentNotFoundError(Exception):
    pass


class IncidentClosedError(Exception):
    """Sự cố đã xác nhận hoặc đã xử lý, điều tra lại sẽ ghi đè trạng thái đó."""

    def __init__(self, incident_id: int, status: str) -> None:
        label = "xác nhận" if status == "confirmed" else "xử lý xong"
        super().__init__(f"Sự cố #{incident_id} đã được {label}")
        self.status = status


def load_prompt(version: str) -> str:
    return (Path(__file__).parent / "prompts" / f"{version}.md").read_text(encoding="utf-8")


def tool_specs() -> list[ToolSpec]:
    return [
        ToolSpec(name, tool.description, tool.args_model.model_json_schema())
        for name, tool in TOOLS.items()
    ]


def start_investigation(
    conn: DictConnection, incident_id: int, model: str, started_by: int | None = None
) -> int:
    """Tạo bản ghi `running`. Index one_running_investigation bảo đảm chỉ có một.

    `started_by` là tài khoản bấm nút trên web; chạy bằng lệnh thì không có.
    """
    with conn.transaction():
        incident = conn.execute(
            "SELECT status FROM ops.incident WHERE incident_id = %s FOR UPDATE", (incident_id,)
        ).fetchone()
        if incident is None:
            raise IncidentNotFoundError(f"Không có sự cố #{incident_id}")
        if incident["status"] in ("confirmed", "resolved"):
            raise IncidentClosedError(incident_id, incident["status"])
        try:
            with conn.transaction():
                row = conn.execute(
                    """INSERT INTO ops.investigation
                           (incident_id, status, model, prompt_version, started_by)
                       VALUES (%s, 'running', %s, %s, %s) RETURNING investigation_id""",
                    (incident_id, model, PROMPT_VERSION, started_by),
                ).fetchone()
        except errors.UniqueViolation as error:
            raise AlreadyRunningError(f"Sự cố #{incident_id} đang được điều tra") from error
        conn.execute(
            "UPDATE ops.incident SET status = 'investigating' WHERE incident_id = %s",
            (incident_id,),
        )
    return row["investigation_id"]


def run_investigation(investigation_id: int, llm: LLMClient) -> Conclusion | None:
    """Chạy đến khi xong. Trả về None nếu thất bại; chi tiết lỗi nằm trong bản ghi."""
    try:
        # autocommit: mỗi bước hiện ra với web ngay khi ghi, không đợi hết điều tra.
        with connect() as conn:
            conn.autocommit = True
            conclusion = Investigation(conn, investigation_id, llm).run()
            _finish(conn, investigation_id, conclusion)
            return conclusion
    except Exception as error:
        # Ranh giới ngoài cùng của tác vụ nền: phải ghi lại, nếu không bản ghi kẹt ở running.
        if not isinstance(error, LLMError):
            logger.exception("Điều tra #%s gặp lỗi", investigation_id)
        with connect() as conn:
            fail_investigation(conn, investigation_id, str(error) or type(error).__name__)
        return None


@dataclass
class _Step:
    tool_name: str
    tool_args: dict[str, Any]
    result: dict[str, Any] | None = None
    error: str | None = None
    conclusion: Conclusion | None = None


class Investigation:
    def __init__(self, conn: DictConnection, investigation_id: int, llm: LLMClient) -> None:
        self.conn = conn
        self.investigation_id = investigation_id
        self.llm = llm
        self.new_tokens = 0  # token đã dùng, không tính phần đọc lại từ cache
        self.valid_steps: set[int] = set()  # bước được phép dùng làm bằng chứng
        self.incident = conn.execute(
            """SELECT incident_id, business_date FROM ops.incident
               JOIN ops.investigation USING (incident_id) WHERE investigation_id = %s""",
            (investigation_id,),
        ).fetchone()

    def run(self) -> Conclusion:
        settings = get_settings()
        system, tools = load_prompt(PROMPT_VERSION), tool_specs()
        messages: list[Message] = [
            UserMessage(describe_incident(self.conn, self.incident["incident_id"]))
        ]
        max_steps, max_tokens = settings.agent_max_steps, settings.agent_max_tokens
        out_of_tokens = fixing = False
        for step_no in count(1):
            # Chỉ nhắc bằng lời thì LLM có thể bỏ qua và chạy thêm một truy vấn vô ích, nên lượt
            # cuối chỉ còn đúng một công cụ để gọi.
            last_turn = step_no >= max_steps or out_of_tokens
            offered = [t for t in tools if t.name == SUBMIT_TOOL] if last_turn else tools
            response = self.llm.complete(system, messages, offered)
            turn_tokens = self._count_tokens(response)

            started = time.monotonic()
            step = self._execute(response, last_turn, fixing)
            self._save_step(step_no, step, round((time.monotonic() - started) * 1000))
            if step.conclusion:
                return step.conclusion
            if fixing:
                return _gave_up("Kết luận ở lượt cuối không hợp lệ, sửa một lần vẫn không được.")
            if last_turn:
                if response.tool_calls and step.tool_name != SUBMIT_TOOL:
                    limit = f"{self.new_tokens} token" if out_of_tokens else f"hết {max_steps} bước"
                    return _gave_up(f"Đã dùng {limit} mà chưa có kết luận.")
                # Đã trả lời nhưng sai định dạng, dẫn nhầm bước hoặc viết kết luận thành chữ thường:
                # cho sửa đúng một lần, vượt giới hạn một lượt, thay vì bỏ cả cuộc điều tra.
                fixing = True
            else:
                # Đoán lượt tới tốn bằng lượt này. Nếu sẽ chạm trần thì báo trước để LLM còn kịp
                # kết luận, giống như khi sắp hết bước.
                out_of_tokens = self.new_tokens + turn_tokens >= max_tokens
            # Lịch sử chỉ được nối thêm, không sửa phần đã gửi: giữ cache và khối suy luận.
            messages.append(response)
            if fixing:
                note = (
                    f"[Bước {step_no}] Kết luận chưa được nhận. Sửa lỗi dưới đây rồi gọi lại"
                    f" {SUBMIT_TOOL}, chỉ được sửa một lần."
                )
            else:
                note = _progress_note(step_no, max_steps - step_no, out_of_tokens)
            messages += self._reply(note, step, response)

    def _execute(self, response: LLMResponse, last_turn: bool, last_chance: bool) -> _Step:
        """Chạy lệnh gọi công cụ đầu tiên. Lỗi LLM có thể tự sửa được ghi vào bước."""
        if not response.tool_calls:
            return _Step("none", {"text": response.text[:2000]}, error="LLM không gọi công cụ nào")
        call = response.tool_calls[0]
        step = _Step(call.name, call.arguments)
        try:
            if last_turn and call.name != SUBMIT_TOOL:
                raise ToolError(f"Không chạy: lượt cuối chỉ nhận {SUBMIT_TOOL}.")
            args = parse_args(call.name, call.arguments)
            if isinstance(args, Conclusion):
                if last_chance:
                    args = keep_valid_evidence(args, self.valid_steps)
                check_evidence(args, self.valid_steps)
                step.conclusion = args
                step.result = {"accepted": True}
            else:
                step.result = run_tool(call.name, args, self.incident["business_date"])
        except ToolError as error:
            step.error = str(error)
        return step

    def _reply(self, note: str, step: _Step, response: LLMResponse) -> list[Message]:
        if not response.tool_calls:
            ask = f"Hãy gọi một công cụ, hoặc {SUBMIT_TOOL} để kết thúc."
            return [UserMessage(f"{note}\n{step.error}. {ask}")]
        body = step.error or json.dumps(step.result, ensure_ascii=False)
        first, *extra = response.tool_calls
        replies: list[Message] = [
            ToolResultMessage(first.id, f"{note}\n{body}", is_error=step.error is not None)
        ]
        # API bắt buộc mọi lệnh gọi đều có kết quả.
        for call in extra:
            text = "Không chạy: mỗi lượt chỉ gọi một công cụ."
            replies.append(ToolResultMessage(call.id, text, is_error=True))
        return replies

    def _count_tokens(self, response: LLMResponse) -> int:
        """Ghi số token của một lượt, trả về phần tính vào AGENT_MAX_TOKENS.

        Mỗi lượt gửi lại toàn bộ lịch sử. Nếu tính cả phần đọc từ cache thì một đoạn văn bản bị
        đếm lại ở mọi lượt sau, và trần token cắt điều tra trước khi dùng hết số bước.
        """
        self.conn.execute(
            """UPDATE ops.investigation
               SET input_tokens = input_tokens + %s, output_tokens = output_tokens + %s,
                   cache_read_tokens = cache_read_tokens + %s
               WHERE investigation_id = %s""",
            (
                response.input_tokens,
                response.output_tokens,
                response.cache_read_tokens,
                self.investigation_id,
            ),
        )
        new_tokens = response.input_tokens - response.cache_read_tokens + response.output_tokens
        self.new_tokens += new_tokens
        return new_tokens

    def _save_step(self, step_no: int, step: _Step, duration_ms: int) -> None:
        if step.error is None and step.conclusion is None:
            self.valid_steps.add(step_no)
        hypothesis = step.tool_args.get("hypothesis")
        self.conn.execute(
            "INSERT INTO ops.agent_step (investigation_id, step_no, hypothesis, tool_name,"
            " tool_args, tool_result, error, duration_ms) VALUES (%s, %s, %s, %s, %s, %s, %s, %s)",
            (
                self.investigation_id,
                step_no,
                hypothesis if isinstance(hypothesis, str) else None,
                step.tool_name,
                Jsonb({k: v for k, v in step.tool_args.items() if k != "hypothesis"}),
                None if step.result is None else Jsonb(step.result),
                step.error,
                duration_ms,
            ),
        )


def describe_incident(conn: DictConnection, incident_id: int) -> str:
    """Ngữ cảnh ban đầu. `llm_single` và `rules` cũng chỉ nhận đúng thông tin cảnh báo này."""
    context = {
        "business_date": incident_date(conn, incident_id).isoformat(),
        "failed_checks": failed_checks(conn, incident_id),
        "passed_checks": passed_checks(conn, incident_id),
        "tables": readable_columns(),
    }
    data = json.dumps(context, ensure_ascii=False, indent=1)
    return f"Hãy điều tra sự cố sau.\n\n<incident>\n{data}\n</incident>"


def incident_date(conn: DictConnection, incident_id: int) -> date:
    return conn.execute(
        "SELECT business_date FROM ops.incident WHERE incident_id = %s", (incident_id,)
    ).fetchone()["business_date"]


def failed_checks(conn: DictConnection, incident_id: int) -> list[dict[str, Any]]:
    rows = conn.execute(
        """SELECT check_name, table_name, observed_value::float AS observed_value, expected, details
           FROM ops.incident_check JOIN ops.check_result USING (check_id)
           WHERE incident_id = %s ORDER BY check_id""",
        (incident_id,),
    )
    return rows.fetchall()


def passed_checks(conn: DictConnection, incident_id: int) -> list[str]:
    """Các luật đã đạt trong cùng lần kiểm tra, để LLM không mất bước kiểm tra lại."""
    rows = conn.execute(
        """SELECT check_name || ' ' || table_name AS name FROM ops.check_result
           WHERE passed AND run_id IN (
               SELECT run_id FROM ops.incident_check JOIN ops.check_result USING (check_id)
               WHERE incident_id = %s
           ) ORDER BY check_id""",
        (incident_id,),
    )
    return [row["name"] for row in rows]


def readable_columns() -> dict[str, str]:
    """Bảng và cột agent đọc được. Hỏi bằng chính user của agent nên không lộ bảng khác."""
    with connect_agent() as conn:
        rows = conn.execute(
            """SELECT table_schema || '.' || table_name AS name,
                      string_agg(column_name, ', ' ORDER BY ordinal_position) AS columns
               FROM information_schema.columns
               WHERE table_schema IN ('raw', 'staging', 'mart', 'ops')
               GROUP BY 1 ORDER BY 1"""
        ).fetchall()
    return {row["name"]: row["columns"] for row in rows}


def keep_valid_evidence(conclusion: Conclusion, valid_steps: set[int]) -> Conclusion:
    """Lần sửa cuối: bỏ bằng chứng dẫn nhầm bước thay vì bỏ cả kết luận.

    Mọi bằng chứng được lưu vẫn trỏ tới bước có thật. Kết luận mất một phần chỗ dựa nên độ tin cậy
    hạ xuống mức thấp nhất, và nếu không còn bằng chứng nào thì `check_evidence` vẫn từ chối.
    """
    kept = [evidence for evidence in conclusion.evidence if evidence.step_no in valid_steps]
    if len(kept) == len(conclusion.evidence):
        return conclusion
    return conclusion.model_copy(update={"evidence": kept, "confidence": "low"})


def check_evidence(conclusion: Conclusion, valid_steps: set[int]) -> None:
    unknown = [e.step_no for e in conclusion.evidence if e.step_no not in valid_steps]
    if unknown:
        raise ToolError(
            f"Bằng chứng trỏ tới bước {unknown} không tồn tại hoặc đã lỗi. "
            f"Các bước dùng được: {sorted(valid_steps)}"
        )
    cause = conclusion.root_cause_type
    # "Không phải lỗi" cũng là một khẳng định nên phải có bằng chứng như mọi loại lỗi.
    if cause != "inconclusive" and not conclusion.evidence:
        raise ToolError("Kết luận khác inconclusive phải có ít nhất một bằng chứng")
    if cause in TYPES_WITHOUT_TABLE:
        return
    if not conclusion.root_cause_table:
        raise ToolError(f"Kết luận {cause} phải có root_cause_table")
    raw_table(conclusion.root_cause_table)


def _progress_note(step_no: int, remaining: int, out_of_tokens: bool) -> str:
    note = f"[Bước {step_no}, còn {remaining} bước]"
    if out_of_tokens:
        note += " Sắp hết token."
    if out_of_tokens or remaining == 1:
        note += f" Lượt tới là lượt cuối, hãy gọi {SUBMIT_TOOL}."
    return note


def _gave_up(reason: str) -> Conclusion:
    return Conclusion(
        root_cause_type="inconclusive",
        root_cause_table=None,
        confidence="low",
        summary=f"{reason} Xem các bước đã chạy để tiếp tục điều tra thủ công.",
        evidence=[],
        suggested_fix="Xem lại các bước đã chạy, hoặc điều tra lại với giới hạn cao hơn.",
    )


def _finish(conn: DictConnection, investigation_id: int, conclusion: Conclusion) -> None:
    with conn.transaction():
        row = conn.execute(
            """UPDATE ops.investigation SET status = 'done', finished_at = now(),
                   root_cause_type = %s, root_cause_table = %s, confidence = %s, summary = %s,
                   evidence = %s, suggested_fix = %s
               WHERE investigation_id = %s AND status = 'running' RETURNING incident_id""",
            (
                conclusion.root_cause_type,
                conclusion.root_cause_table,
                conclusion.confidence,
                conclusion.summary,
                Jsonb([evidence.model_dump() for evidence in conclusion.evidence]),
                conclusion.suggested_fix,
                investigation_id,
            ),
        ).fetchone()
        if row:
            _leave_investigating(conn, row["incident_id"], "awaiting_review")


def fail_investigation(conn: DictConnection, investigation_id: int, error: str) -> None:
    """Đánh dấu thất bại và mở lại sự cố để có thể điều tra lại."""
    with conn.transaction():
        row = conn.execute(
            """UPDATE ops.investigation SET status = 'failed', error = %s, finished_at = now()
               WHERE investigation_id = %s AND status = 'running' RETURNING incident_id""",
            (error, investigation_id),
        ).fetchone()
        if row:
            _leave_investigating(conn, row["incident_id"], "open")


def _leave_investigating(conn: DictConnection, incident_id: int, status: str) -> None:
    # Dữ liệu có thể được sửa trong lúc agent chạy. Khi đó sự cố đã `resolved`, không ghi đè.
    conn.execute(
        "UPDATE ops.incident SET status = %s WHERE incident_id = %s AND status = 'investigating'",
        (status, incident_id),
    )
