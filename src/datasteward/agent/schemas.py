"""Tham số của công cụ và kết luận của agent.

JSON Schema gửi cho LLM được sinh từ chính các class này, nên mô tả và phần kiểm tra
không thể lệch nhau. Giới hạn số (ví dụ `days`) kiểm tra bằng validator vì chế độ strict
của API không nhận `minimum`/`maximum` trong schema.
"""

from datetime import date
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field, field_validator

RootCauseType = Literal[
    "duplicate_load",
    "missing_data",
    "schema_change",
    "unit_error",
    "orphan_key",
    "not_an_error",
    "inconclusive",
]
# Hai kết luận này không chỉ ra bảng lỗi nào.
TYPES_WITHOUT_TABLE = ("not_an_error", "inconclusive")


class StrictModel(BaseModel):
    model_config = ConfigDict(extra="forbid")


class ToolArgs(StrictModel):
    hypothesis: str = Field(description="Giả thuyết đang kiểm tra ở bước này, một câu ngắn")


class RunSqlArgs(ToolArgs):
    query: str = Field(description="Một câu SELECT của PostgreSQL, tên bảng phải kèm schema")


class GetLineageArgs(ToolArgs):
    table: str = Field(description="Tên bảng, ví dụ mart.fct_order_line")


class GetLoadHistoryArgs(ToolArgs):
    table: str | None = Field(
        description="Bảng raw, ví dụ raw.orders. null để xem mọi bảng raw trong một lần gọi"
    )
    days: int = Field(description="Số ngày tính lùi từ ngày xảy ra sự cố, từ 1 đến 30")

    @field_validator("days")
    @classmethod
    def days_in_range(cls, value: int) -> int:
        if not 1 <= value <= 30:
            raise ValueError("days phải từ 1 đến 30")
        return value


class DiffSchemaArgs(ToolArgs):
    table: str = Field(description="Bảng raw, ví dụ raw.orders")
    business_date: date = Field(description="Ngày cần so với lần nạp trước đó, YYYY-MM-DD")


class GetModelSqlArgs(ToolArgs):
    model: str = Field(description="Tên model dbt, ví dụ stg_orders")


class Evidence(StrictModel):
    step_no: int = Field(description="Số thứ tự của bước đã cho thấy điều này")
    finding: str = Field(description="Điều quan sát được, kèm con số cụ thể")


class Conclusion(StrictModel):
    root_cause_type: RootCauseType
    root_cause_table: str | None = Field(
        description="Bảng raw nơi lỗi bắt đầu, ví dụ raw.orders."
        " null nếu not_an_error hoặc inconclusive"
    )
    confidence: Literal["low", "medium", "high"]
    summary: str = Field(description="Nguyên nhân và ảnh hưởng, 2 đến 4 câu tiếng Việt")
    evidence: list[Evidence]
    suggested_fix: str = Field(description="Việc data engineer nên làm, tiếng Việt")
