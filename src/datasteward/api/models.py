"""Dữ liệu vào và ra của API. OpenAPI và type TypeScript của web đều sinh từ đây."""

from datetime import date, datetime
from typing import Any, Literal

from pydantic import BaseModel, Field

from datasteward.agent.schemas import Evidence, RootCauseType

IncidentStatus = Literal["open", "investigating", "awaiting_review", "confirmed", "rejected"]
InvestigationStatus = Literal["running", "done", "failed"]
Verdict = Literal["confirmed", "rejected"]


class ErrorBody(BaseModel):
    code: str
    message: str


class ErrorResponse(BaseModel):
    error: ErrorBody


class Health(BaseModel):
    status: Literal["ok"]


class IncidentSummary(BaseModel):
    incident_id: int
    business_date: date
    title: str
    status: IncidentStatus
    created_at: datetime


class IncidentPage(BaseModel):
    items: list[IncidentSummary]
    total: int


class Check(BaseModel):
    check_id: int
    check_name: str
    table_name: str
    observed_value: float | None
    expected: str | None
    details: dict[str, Any]


class InvestigationSummary(BaseModel):
    investigation_id: int
    status: InvestigationStatus
    model: str
    root_cause_type: RootCauseType | None
    root_cause_table: str | None
    verdict: Verdict | None
    started_at: datetime


class IncidentDetail(IncidentSummary):
    checks: list[Check]
    investigations: list[InvestigationSummary]


class Step(BaseModel):
    step_no: int
    hypothesis: str | None
    tool_name: str
    tool_args: dict[str, Any]
    tool_result: dict[str, Any] | None
    error: str | None
    duration_ms: int | None
    created_at: datetime


class Review(BaseModel):
    verdict: Verdict
    note: str | None
    reviewed_at: datetime


class InvestigationDetail(BaseModel):
    investigation_id: int
    incident_id: int
    status: InvestigationStatus
    model: str
    prompt_version: str
    root_cause_type: RootCauseType | None
    root_cause_table: str | None
    confidence: Literal["low", "medium", "high"] | None
    summary: str | None
    evidence: list[Evidence] | None
    suggested_fix: str | None
    input_tokens: int
    output_tokens: int
    error: str | None
    started_at: datetime
    finished_at: datetime | None
    steps: list[Step]
    review: Review | None


class InvestigationStarted(BaseModel):
    investigation_id: int


class ReviewRequest(BaseModel):
    verdict: Verdict
    note: str | None = Field(default=None, max_length=2000)


class FailingCheck(BaseModel):
    check_name: str
    table_name: str
    incident_id: int | None


class LineageNode(BaseModel):
    name: str
    layer: str = Field(description="raw, staging hoặc mart")
    description: str
    sql: str | None
    depends_on: list[str]
    failing_checks: list[FailingCheck]


class LineageEdge(BaseModel):
    source: str
    target: str


class Lineage(BaseModel):
    business_date: date | None = Field(description="Ngày của lần kiểm tra dùng để tô màu")
    nodes: list[LineageNode]
    edges: list[LineageEdge]
