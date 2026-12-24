"""Chạy một phương pháp trên danh sách kịch bản và lưu kết quả vào schema `eval`."""

import tempfile
import time
from collections.abc import Callable, Sequence
from dataclasses import asdict, dataclass
from pathlib import Path
from typing import Any, Literal

from psycopg.types.json import Jsonb

from datasteward.agent.llm import LLMClient, LLMError
from datasteward.agent.loop import (
    PROMPT_VERSION,
    describe_incident,
    failed_checks,
    run_investigation,
    start_investigation,
)
from datasteward.agent.schemas import TYPES_WITHOUT_TABLE
from datasteward.db import DictConnection
from datasteward.evaluation.baselines import (
    SINGLE_PROMPT_VERSION,
    Prediction,
    diagnose_with_rules,
    diagnose_with_single_call,
)
from datasteward.evaluation.playbook import diagnose_with_playbook
from datasteward.faults.hard import HardScenario
from datasteward.faults.inject import prepare_scenario
from datasteward.faults.scenarios import Answer, Scenario
from datasteward.generator.sales import TABLES

Method = Literal["agent", "rules", "llm_single", "playbook"]
# Không gọi LLM: không cần API key, không tốn tiền, và luôn cho cùng kết quả.
METHODS_WITHOUT_LLM = ("rules", "playbook")


@dataclass
class ScenarioResult:
    scenario_id: str
    attempt: int
    prediction: Prediction
    type_correct: bool
    table_correct: bool
    steps: int
    duration_ms: int
    trace: dict[str, Any]


def current_prompt_version(method: Method) -> str | None:
    return {"agent": PROMPT_VERSION, "llm_single": SINGLE_PROMPT_VERSION}.get(method)


def create_run(conn: DictConnection, method: Method, llm: LLMClient | None) -> int:
    run_id = conn.execute(
        "INSERT INTO eval.run (method, model, prompt_version) VALUES (%s, %s, %s) RETURNING run_id",
        (method, llm.model if llm else None, current_prompt_version(method)),
    ).fetchone()["run_id"]
    conn.commit()
    return run_id


def run_evaluation(
    conn: DictConnection,
    run_id: int,
    scenarios: Sequence[Scenario | HardScenario],
    llm: LLMClient | None,
    on_result: Callable[[ScenarioResult], None] = lambda result: None,
    repeat: int = 1,
) -> None:
    """Chạy mỗi kịch bản đủ `repeat` lần. Bỏ qua lần đã có kết quả trong `run_id`, nên gọi lại
    sau khi bị ngắt được.

    Lỗi API LLM làm dừng cả lượt chạy thay vì bị chấm là "đoán sai".
    """
    method = conn.execute("SELECT method FROM eval.run WHERE run_id = %s", (run_id,)).fetchone()[
        "method"
    ]
    rows = conn.execute("SELECT scenario_id, attempt FROM eval.result WHERE run_id = %s", (run_id,))
    done = {(row["scenario_id"], row["attempt"]) for row in rows}
    with tempfile.TemporaryDirectory() as folder:
        for scenario in scenarios:
            missing = [n for n in range(1, repeat + 1) if (scenario.scenario_id, n) not in done]
            if not missing:
                continue
            # Chỉ chuẩn bị dữ liệu một lần: agent không ghi được gì vào dữ liệu, cũng không đọc
            # được các lần điều tra trước, nên các lần lặp vẫn độc lập.
            incident_id = prepare_scenario(conn, scenario, Path(folder) / scenario.scenario_id)
            if incident_id is None:
                raise RuntimeError(f"Kịch bản {scenario.scenario_id} không tạo ra sự cố nào")
            for attempt in missing:
                result = _run_attempt(conn, method, scenario, llm, incident_id, attempt)
                _save_result(conn, run_id, result)
                on_result(result)


def _run_attempt(
    conn: DictConnection,
    method: Method,
    scenario: Scenario | HardScenario,
    llm: LLMClient | None,
    incident_id: int,
    attempt: int,
) -> ScenarioResult:
    checks = failed_checks(conn, incident_id)
    trace: dict[str, Any] = {"failed_checks": checks}

    started = time.monotonic()
    if method == "rules":
        prediction, steps = diagnose_with_rules(checks), 0
    elif method == "playbook":
        prediction, steps = diagnose_with_playbook(checks, scenario.business_date), 0
    elif method == "llm_single":
        incident = describe_incident(conn, incident_id)
        prediction, steps = diagnose_with_single_call(llm, incident), 1
    else:
        prediction, agent_trace = _investigate(conn, incident_id, llm)
        steps = len(agent_trace["steps"])
        trace |= agent_trace
    duration_ms = round((time.monotonic() - started) * 1000)

    type_correct, table_correct = score(prediction, scenario.answers)
    trace["prediction"] = asdict(prediction)
    return ScenarioResult(
        scenario_id=scenario.scenario_id,
        attempt=attempt,
        prediction=prediction,
        type_correct=type_correct,
        table_correct=table_correct,
        steps=steps,
        duration_ms=duration_ms,
        trace=trace,
    )


def _investigate(
    conn: DictConnection, incident_id: int, llm: LLMClient
) -> tuple[Prediction, dict[str, Any]]:
    investigation_id = start_investigation(conn, incident_id, llm.model)
    conn.commit()
    conclusion = run_investigation(investigation_id, llm)
    record = conn.execute(
        "SELECT input_tokens, output_tokens, cache_read_tokens, error"
        " FROM ops.investigation WHERE investigation_id = %s",
        (investigation_id,),
    ).fetchone()
    if conclusion is None:
        raise LLMError(record["error"])
    # ops bị xóa trước kịch bản tiếp theo, nên chép các bước sang đây.
    steps = conn.execute(
        """SELECT step_no, hypothesis, tool_name, tool_args, tool_result, error, duration_ms
           FROM ops.agent_step WHERE investigation_id = %s ORDER BY step_no""",
        (investigation_id,),
    ).fetchall()
    prediction = Prediction(
        conclusion.root_cause_type,
        conclusion.root_cause_table,
        conclusion.summary,
        record["input_tokens"] + record["output_tokens"],
        record["cache_read_tokens"],
    )
    return prediction, {"steps": steps, "conclusion": conclusion.model_dump()}


def score(prediction: Prediction, answers: list[Answer]) -> tuple[bool, bool]:
    """(đúng loại, đúng bảng) so với đáp án khớp nhất. Loại và bảng phải thuộc cùng một đáp án."""
    table = normalize_table(prediction.root_cause_table)
    if prediction.root_cause_type in TYPES_WITHOUT_TABLE:
        table = None  # kết luận không có lỗi mà vẫn kèm tên bảng thì không trừ điểm
    return max(
        (prediction.root_cause_type == fault_type, table == root_table)
        for fault_type, root_table in answers
    )


def normalize_table(name: str | None) -> str | None:
    """Chấp nhận "orders" thay cho "raw.orders". Bảng staging vẫn tính là sai."""
    if name is None:
        return None
    name = name.strip().lower()
    return f"raw.{name}" if name in TABLES else name


def _save_result(conn: DictConnection, run_id: int, result: ScenarioResult) -> None:
    conn.execute(
        """INSERT INTO eval.result
               (run_id, scenario_id, attempt, predicted_type, predicted_table,
                type_correct, table_correct, steps, tokens, cache_read_tokens, duration_ms,
                trace)
           VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s)""",
        (
            run_id,
            result.scenario_id,
            result.attempt,
            result.prediction.root_cause_type,
            result.prediction.root_cause_table,
            result.type_correct,
            result.table_correct,
            result.steps,
            result.prediction.tokens,
            result.prediction.cache_read_tokens,
            result.duration_ms,
            Jsonb(result.trace),
        ),
    )
    conn.commit()
