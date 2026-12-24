"""Vòng lặp agent với LLM giả. Không test nào gọi API thật."""

from datetime import date

import pytest

from datasteward.agent.llm import LLMError, LLMResponse, ToolCall, ToolResultMessage
from datasteward.agent.loop import (
    AlreadyRunningError,
    IncidentClosedError,
    IncidentNotFoundError,
    run_investigation,
    start_investigation,
)
from datasteward.agent.scripted import ScriptedClient
from datasteward.checks.runner import run_checks
from datasteward.config import get_settings
from datasteward.dbt_runner import build
from datasteward.faults.inject import prepare_scenario
from datasteward.faults.scenarios import get_scenario
from datasteward.generator.sales import generate_days, write_day
from datasteward.ingestion.loader import load_day


class FakeLLM:
    """Trả lời theo danh sách cho trước và ghi lại những gì đã nhận."""

    model = "fake"

    def __init__(self, *turns):
        self.turns = list(turns)
        self.seen = []
        self.offered = []

    def complete(self, system, messages, tools):
        self.seen.append(list(messages))
        self.offered.append([tool.name for tool in tools])
        turn = self.turns.pop(0)
        if isinstance(turn, Exception):
            raise turn
        calls = [ToolCall(f"c{len(self.seen)}_{i}", *call) for i, call in enumerate(turn)]
        return LLMResponse("chữ", calls, input_tokens=100, output_tokens=10)


def sql(query="SELECT 1 AS x"):
    return ("run_sql", {"hypothesis": "giả thuyết", "query": query})


def submit(steps=(1,), cause="duplicate_load", table="raw.orders"):
    return (
        "submit_conclusion",
        {
            "root_cause_type": cause,
            "root_cause_table": table,
            "confidence": "high",
            "summary": "tóm tắt",
            "evidence": [{"step_no": step, "finding": "thấy"} for step in steps],
            "suggested_fix": "sửa",
        },
    )


@pytest.fixture(autouse=True)
def ten_steps(monkeypatch):
    """Các test dưới đếm đúng 10 bước, không phụ thuộc giới hạn mặc định hay file .env."""
    monkeypatch.setattr(get_settings(), "agent_max_steps", 10)


@pytest.fixture
def incident_id(conn):
    row = conn.execute(
        "INSERT INTO ops.incident (business_date, title) VALUES (%s, 'x') RETURNING incident_id",
        (date(2026, 10, 15),),
    ).fetchone()
    conn.commit()
    return row["incident_id"]


def investigate(conn, incident_id, llm):
    investigation_id = start_investigation(conn, incident_id, llm.model)
    conn.commit()
    conclusion = run_investigation(investigation_id, llm)
    record = conn.execute(
        "SELECT * FROM ops.investigation JOIN ops.incident USING (incident_id)"
        " WHERE investigation_id = %s",
        (investigation_id,),
    ).fetchone()
    status = conn.execute(
        "SELECT i.status AS run, c.status AS incident FROM ops.investigation i"
        " JOIN ops.incident c USING (incident_id) WHERE investigation_id = %s",
        (investigation_id,),
    ).fetchone()
    steps = conn.execute(
        "SELECT * FROM ops.agent_step WHERE investigation_id = %s ORDER BY step_no",
        (investigation_id,),
    ).fetchall()
    conn.commit()
    return conclusion, record, status, steps


def test_successful_investigation_is_fully_recorded(conn, incident_id):
    llm = FakeLLM([sql()], [submit()])
    conclusion, record, status, steps = investigate(conn, incident_id, llm)

    assert conclusion.root_cause_type == record["root_cause_type"] == "duplicate_load"
    assert status == {"run": "done", "incident": "awaiting_review"}
    assert (record["input_tokens"], record["output_tokens"]) == (200, 20)
    assert record["evidence"] == [{"step_no": 1, "finding": "thấy"}]
    assert [s["tool_name"] for s in steps] == ["run_sql", "submit_conclusion"]
    assert steps[0]["hypothesis"] == "giả thuyết"
    assert steps[0]["tool_args"] == {"query": "SELECT 1 AS x"}
    assert steps[0]["tool_result"]["rows"] == [[1]]


def test_history_is_append_only(conn, incident_id):
    llm = FakeLLM([sql()], [sql()], [submit()])
    investigate(conn, incident_id, llm)
    for earlier, later in zip(llm.seen, llm.seen[1:], strict=False):
        assert later[: len(earlier)] == earlier


@pytest.mark.parametrize(
    ("bad", "message"),
    [
        (submit(steps=(5,)), "không tồn tại"),
        (submit(steps=()), "ít nhất một bằng chứng"),
        (submit(table=None), "root_cause_table"),
        (submit(table="mart.agg_daily_revenue"), "không phải bảng raw"),
        (submit(cause="khác"), "Tham số không hợp lệ"),
    ],
)
def test_invalid_conclusion_is_rejected_then_retried(conn, incident_id, bad, message):
    llm = FakeLLM([sql()], [bad], [submit()])
    conclusion, _, _, steps = investigate(conn, incident_id, llm)
    assert conclusion is not None
    assert message in steps[1]["error"]
    assert llm.seen[2][-1].is_error


def test_failed_step_cannot_be_evidence(conn, incident_id):
    llm = FakeLLM([sql("SELECT * FROM eval.scenario")], [submit()], [sql()], [submit(steps=(3,))])
    conclusion, _, _, steps = investigate(conn, incident_id, llm)
    assert conclusion.evidence[0].step_no == 3
    assert "Không được đọc eval.scenario" in steps[0]["error"]
    assert "đã lỗi" in steps[1]["error"]


def test_inconclusive_needs_no_evidence(conn, incident_id):
    llm = FakeLLM([submit(steps=(), cause="inconclusive", table=None)])
    conclusion, _, status, _ = investigate(conn, incident_id, llm)
    assert conclusion.root_cause_type == "inconclusive"
    assert status["run"] == "done"


def test_not_an_error_needs_evidence_but_no_table(conn, incident_id):
    llm = FakeLLM(
        [submit(steps=(), cause="not_an_error", table=None)],
        [sql()],
        [submit(steps=(2,), cause="not_an_error", table=None)],
    )
    conclusion, _, status, steps = investigate(conn, incident_id, llm)
    assert "ít nhất một bằng chứng" in steps[0]["error"]
    assert (conclusion.root_cause_type, conclusion.root_cause_table) == ("not_an_error", None)
    assert status["run"] == "done"  # cũng là test ràng buộc CHECK của database


def test_step_limit(conn, incident_id):
    llm = FakeLLM(*[[sql()] for _ in range(20)])
    conclusion, _, status, steps = investigate(conn, incident_id, llm)
    assert conclusion.root_cause_type == "inconclusive"
    assert len(steps) == 10 and status["run"] == "done"
    assert "lượt cuối" in llm.seen[-1][-1].content


def test_last_turn_only_offers_the_conclusion(conn, incident_id):
    llm = FakeLLM(*[[sql()] for _ in range(9)], [submit()])
    conclusion, *_ = investigate(conn, incident_id, llm)
    assert conclusion.root_cause_type == "duplicate_load"
    assert all("run_sql" in names for names in llm.offered[:-1])
    assert llm.offered[-1] == ["submit_conclusion"]


def test_other_tools_do_not_run_on_the_last_turn(conn, incident_id):
    *_, steps = investigate(conn, incident_id, FakeLLM(*[[sql()] for _ in range(10)]))
    assert steps[8]["tool_result"] is not None
    assert steps[9]["tool_result"] is None and "lượt cuối" in steps[9]["error"]


def test_conclusion_rejected_on_the_last_turn_can_be_fixed_once(conn, incident_id):
    llm = FakeLLM(*[[sql()] for _ in range(9)], [submit(steps=(99,))], [submit()])
    conclusion, _, status, steps = investigate(conn, incident_id, llm)
    assert conclusion.root_cause_type == "duplicate_load" and status["run"] == "done"
    assert len(steps) == 11
    assert llm.offered[-1] == ["submit_conclusion"]
    # LLM phải thấy lỗi cụ thể mới sửa được.
    assert "không tồn tại" in llm.seen[-1][-1].content
    assert "chỉ được sửa một lần" in llm.seen[-1][-1].content


def test_conclusion_is_fixed_only_once(conn, incident_id):
    llm = FakeLLM(*[[sql()] for _ in range(9)], *[[submit(steps=(99,))] for _ in range(5)])
    conclusion, _, status, steps = investigate(conn, incident_id, llm)
    assert conclusion.root_cause_type == "inconclusive" and status["run"] == "done"
    assert len(steps) == 11


def test_last_fix_keeps_only_the_valid_evidence(conn, incident_id):
    turns = [[sql()] for _ in range(9)]
    llm = FakeLLM(*turns, [submit(steps=(1, 99))], [submit(steps=(2, 99))])
    conclusion, record, _, steps = investigate(conn, incident_id, llm)
    assert conclusion.root_cause_type == "duplicate_load"
    assert record["evidence"] == [{"step_no": 2, "finding": "thấy"}]
    assert record["confidence"] == "low"  # LLM nói "high"
    assert "không tồn tại" in steps[9]["error"]  # lần đầu vẫn bị từ chối để LLM tự sửa


def test_conclusion_written_as_text_can_be_fixed_once(conn, incident_id):
    llm = FakeLLM(*[[sql()] for _ in range(9)], [], [submit()])
    conclusion, _, _, steps = investigate(conn, incident_id, llm)
    assert conclusion.root_cause_type == "duplicate_load" and len(steps) == 11
    assert "không gọi công cụ" in llm.seen[-1][-1].text

    llm = FakeLLM(*[[sql()] for _ in range(9)], [], [], [submit()])
    conn.execute("UPDATE ops.incident SET status = 'open'")
    conn.commit()
    conclusion, _, _, steps = investigate(conn, incident_id, llm)
    assert conclusion.root_cause_type == "inconclusive" and len(steps) == 11


def test_conclusion_can_be_fixed_when_out_of_tokens(conn, incident_id, monkeypatch):
    monkeypatch.setattr(get_settings(), "agent_max_tokens", 250)
    llm = FakeLLM([sql()], [sql()], [submit(steps=(99,))], [submit()])
    conclusion, _, _, steps = investigate(conn, incident_id, llm)
    assert conclusion.root_cause_type == "duplicate_load" and len(steps) == 4


def test_token_limit(conn, incident_id, monkeypatch):
    monkeypatch.setattr(get_settings(), "agent_max_tokens", 250)
    llm = FakeLLM(*[[sql()] for _ in range(20)])
    conclusion, _, _, steps = investigate(conn, incident_id, llm)
    assert conclusion.root_cause_type == "inconclusive"
    assert len(steps) == 3
    # Lượt cuối phải được báo trước, và chỉ báo đúng một lần.
    assert "Sắp hết token. Lượt tới là lượt cuối" in llm.seen[2][-1].content
    assert "lượt cuối" not in llm.seen[1][-1].content
    assert "run_sql" in llm.offered[1] and llm.offered[2] == ["submit_conclusion"]


def test_can_conclude_on_the_last_turn_before_the_token_limit(conn, incident_id, monkeypatch):
    monkeypatch.setattr(get_settings(), "agent_max_tokens", 250)
    llm = FakeLLM([sql()], [sql()], [submit()])
    conclusion, *_ = investigate(conn, incident_id, llm)
    assert conclusion.root_cause_type == "duplicate_load"


class CachingLLM(FakeLLM):
    """Mỗi lượt thêm 4.000 token mới, phần lịch sử cũ được đọc lại từ cache."""

    reports_cache = True

    def complete(self, system, messages, tools):
        response = super().complete(system, messages, tools)
        response.input_tokens = 4_000 * len(self.seen)
        response.cache_read_tokens = 4_000 * (len(self.seen) - 1) if self.reports_cache else 0
        return response


def test_cached_history_does_not_use_up_the_token_limit(conn, incident_id):
    """Tổng token vào là 220.000, gấp đôi trần, nhưng chỉ có 40.000 là token mới."""
    llm = CachingLLM(*[[sql()] for _ in range(9)], [submit()])
    conclusion, record, _, steps = investigate(conn, incident_id, llm)
    assert conclusion.root_cause_type == "duplicate_load" and len(steps) == 10
    assert (record["input_tokens"], record["cache_read_tokens"]) == (220_000, 180_000)


def test_token_limit_still_applies_without_cache(conn, incident_id):
    llm = CachingLLM(*[[sql()] for _ in range(10)])
    llm.reports_cache = False
    conclusion, _, _, steps = investigate(conn, incident_id, llm)
    assert conclusion.root_cause_type == "inconclusive" and len(steps) < 10


def test_answer_without_tool_call_is_a_recorded_step(conn, incident_id):
    llm = FakeLLM([], [sql()], [submit(steps=(2,))])
    conclusion, _, _, steps = investigate(conn, incident_id, llm)
    assert conclusion is not None
    assert steps[0]["tool_name"] == "none" and steps[0]["tool_args"] == {"text": "chữ"}


def test_every_parallel_call_gets_a_result(conn, incident_id):
    llm = FakeLLM([sql(), sql("SELECT 2")], [submit()])
    _, _, _, steps = investigate(conn, incident_id, llm)
    results = [m for m in llm.seen[1] if isinstance(m, ToolResultMessage)]
    assert [(r.call_id, r.is_error) for r in results] == [("c1_0", False), ("c1_1", True)]
    assert len(steps) == 2


@pytest.mark.parametrize("error", [LLMError("API hỏng"), RuntimeError("lỗi lạ")])
def test_failure_can_be_retried(conn, incident_id, error):
    conclusion, record, status, steps = investigate(conn, incident_id, FakeLLM([sql()], error))
    assert conclusion is None
    assert status == {"run": "failed", "incident": "open"}
    assert record["error"] == str(error)
    assert len(steps) == 1  # bước đã chạy vẫn được giữ

    conclusion, *_ = investigate(conn, incident_id, FakeLLM([sql()], [submit()]))
    assert conclusion is not None


def test_only_one_running_investigation(conn, incident_id):
    start_investigation(conn, incident_id, "fake")
    with pytest.raises(AlreadyRunningError):
        start_investigation(conn, incident_id, "fake")
    running = conn.execute("SELECT count(*) AS n FROM ops.investigation").fetchone()["n"]
    assert running == 1


def test_start_rejects_missing_and_confirmed_incident(conn, incident_id):
    with pytest.raises(IncidentNotFoundError):
        start_investigation(conn, 999, "fake")
    conn.execute("UPDATE ops.incident SET status = 'confirmed'")
    with pytest.raises(IncidentClosedError):
        start_investigation(conn, incident_id, "fake")


def test_start_rejects_resolved_incident(conn, incident_id):
    conn.execute("UPDATE ops.incident SET status = 'resolved', resolved_at = now()")
    with pytest.raises(IncidentClosedError, match="xử lý xong"):
        start_investigation(conn, incident_id, "fake")


@pytest.mark.parametrize("last_turn", [[submit()], LLMError("hết quota")])
def test_incident_resolved_during_investigation_stays_resolved(conn, incident_id, last_turn):
    class DataFixedMeanwhile(FakeLLM):
        def complete(self, system, messages, tools):
            conn.execute("UPDATE ops.incident SET status = 'resolved', resolved_at = now()")
            conn.commit()
            return super().complete(system, messages, tools)

    _, _, status, _ = investigate(conn, incident_id, DataFixedMeanwhile([sql()], last_turn))
    assert status["run"] in ("done", "failed")
    assert status["incident"] == "resolved"


def test_duplicate_load_end_to_end(conn, tmp_path):
    """Dữ liệu thật, công cụ thật, chỉ LLM là giả."""
    build()
    scenario = get_scenario("s01")
    incident_id = prepare_scenario(conn, scenario, tmp_path, build_models=False)
    conclusion, *_ = investigate(conn, incident_id, ScriptedClient())
    assert conclusion.root_cause_type == scenario.fault_type
    assert conclusion.root_cause_table == scenario.root_cause_table


def test_agent_sees_why_a_file_was_not_loaded(conn, tmp_path):
    build()
    day = next(generate_days(42, date(2026, 10, 1), 1))
    (write_day(day, tmp_path) / "products.csv").write_bytes(b"a,b\n1\n")
    load_day(conn, tmp_path, day.business_date)
    incident_id = run_checks(conn, day.business_date).incident_id
    conn.commit()
    conclusion, _, _, steps = investigate(conn, incident_id, ScriptedClient())
    assert (conclusion.root_cause_type, conclusion.root_cause_table) == (
        "missing_data",
        "raw.products",
    )
    assert "cần 2" in steps[1]["tool_result"]["loads"][-1]["error"]
