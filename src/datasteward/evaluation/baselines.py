"""Hai đối chứng chỉ thấy cảnh báo: luật if/else và một lần gọi LLM không công cụ.

Cả hai chỉ nhận thông tin cảnh báo trong tin nhắn đầu tiên của agent. Đối chứng thứ ba, có đọc
dữ liệu, nằm ở `playbook.py`.
"""

import re
from dataclasses import dataclass
from pathlib import Path
from typing import Any

from pydantic import BaseModel, ValidationError

from datasteward.agent.llm import LLMClient, UserMessage
from datasteward.agent.schemas import RootCauseType

SINGLE_PROMPT_VERSION = "single_v2"


@dataclass
class Prediction:
    root_cause_type: str | None  # None: câu trả lời không đọc được, tính là sai
    root_cause_table: str | None
    reason: str
    tokens: int = 0
    cache_read_tokens: int = 0  # đã nằm trong `tokens`


def diagnose_schema_alert(failed_checks: list[dict[str, Any]]) -> Prediction | None:
    """Luật schema_match tự nói ra nguyên nhân. Trả về None nếu luật này đạt."""
    for check in failed_checks:
        if check["check_name"] != "schema_match":
            continue
        if "reason" in check["details"]:  # không có lần nạp thành công nào trong ngày
            return Prediction("missing_data", check["table_name"], "không có file trong ngày")
        return Prediction("schema_change", check["table_name"], "cột khác lần nạp trước")
    return None


def diagnose_with_rules(failed_checks: list[dict[str, Any]]) -> Prediction:
    """Suy ra nguyên nhân từ tên luật và giá trị đo, theo thứ tự từ đặc trưng nhất."""
    by_name: dict[str, list[dict[str, Any]]] = {}
    for check in failed_checks:
        by_name.setdefault(check["check_name"], []).append(check)

    if prediction := diagnose_schema_alert(failed_checks):
        return prediction
    # Nạp trùng file đơn hàng luôn làm trùng mã đơn. Đơn tăng mà mã không trùng là đơn thật.
    more_orders = any(
        check["table_name"] == "raw.orders" and check["observed_value"] > check["details"]["median"]
        for check in by_name.get("row_count_daily", [])
    )
    if more_orders and "unique_order_id" not in by_name:
        return Prediction("not_an_error", None, "số đơn tăng nhưng không trùng mã đơn")
    for check in by_name.get("row_count_daily", []):
        if check["observed_value"] > check["details"]["median"]:
            return Prediction("duplicate_load", check["table_name"], "số dòng tăng vọt")
        return Prediction("missing_data", check["table_name"], "số dòng giảm mạnh")
    for check in by_name.get("avg_amount_daily", []):
        table = check["table_name"].replace("staging.stg_", "raw.")
        return Prediction("unit_error", table, "số tiền trung bình lệch nhiều lần")
    if "fk_order_customer" in by_name:
        return Prediction("orphan_key", "raw.customers", "đơn trỏ tới khách không tồn tại")
    return Prediction("inconclusive", None, "không khớp luật nào")


class SingleAnswer(BaseModel):
    root_cause_type: RootCauseType
    root_cause_table: str | None
    summary: str


def diagnose_with_single_call(llm: LLMClient, incident: str) -> Prediction:
    """Hỏi LLM đúng một lần. Câu trả lời sai định dạng không được hỏi lại."""
    prompt = Path(__file__).parent / "prompts" / f"{SINGLE_PROMPT_VERSION}.md"
    response = llm.complete(prompt.read_text(encoding="utf-8"), [UserMessage(incident)], [])
    usage = (response.input_tokens + response.output_tokens, response.cache_read_tokens)
    # LLM hay bọc JSON trong ```json ... ``` nên lấy từ ngoặc đầu đến ngoặc cuối.
    found = re.search(r"\{.*\}", response.text, re.S)
    try:
        answer = SingleAnswer.model_validate_json(found.group(0) if found else "")
    except ValidationError:
        return Prediction(None, None, f"Không đọc được: {response.text[:500]}", *usage)
    return Prediction(answer.root_cause_type, answer.root_cause_table, answer.summary, *usage)
