"""Dữ liệu vào và ra của API. OpenAPI và type TypeScript của web đều sinh từ đây."""

import re
from datetime import date, datetime
from typing import Annotated, Any, Literal

from pydantic import BaseModel, BeforeValidator, Field, StringConstraints

from datasteward.agent.schemas import Evidence, RootCauseType
from datasteward.evaluation.runner import Method
from datasteward.pipeline import RunSource, StepName

IncidentStatus = Literal[
    "open", "investigating", "awaiting_review", "confirmed", "rejected", "resolved"
]
InvestigationStatus = Literal["running", "done", "failed"]
Verdict = Literal["confirmed", "rejected"]
RunStatus = Literal["running", "done", "failed"]
TableName = Literal["customers", "products", "orders", "order_items", "payments"]


class ErrorBody(BaseModel):
    code: str
    message: str


class ErrorResponse(BaseModel):
    error: ErrorBody


class Health(BaseModel):
    status: Literal["ok"]
    replay_mode: bool = Field(description="true: chỉ đọc, web ẩn các nút ghi")


Name = Annotated[str, StringConstraints(strip_whitespace=True, min_length=2, max_length=80)]
Workplace = Annotated[str, StringConstraints(strip_whitespace=True, min_length=2, max_length=120)]
Job = Literal["data_engineer", "data_analyst", "shop_owner", "student", "other"]
# Cùng luật với ô type="email" của trình duyệt. Không nhận dấu phẩy, ngoặc, nháy kép, vì trong
# thư chúng ngăn cách nhiều địa chỉ: "a,nguoi-khac@mail.com" sẽ thành thư gửi cho người khác.
Email = Annotated[
    str,
    StringConstraints(
        strip_whitespace=True,
        to_lower=True,
        max_length=254,
        pattern=r"^[A-Za-z0-9.!#$%&'*+/=?^_`{|}~-]+@[A-Za-z0-9-]+(\.[A-Za-z0-9-]+)+$",
    ),
]
Phone = Annotated[
    str,
    BeforeValidator(
        lambda value: re.sub(r"[\s.()-]", "", value) if isinstance(value, str) else value
    ),
    StringConstraints(pattern=r"^\+?[0-9]{9,15}$"),
]
# Có trần vì băm một mật khẩu dài hàng triệu ký tự cũng là cách làm máy chủ bận.
NewPassword = Annotated[str, StringConstraints(min_length=8, max_length=128)]
Password = Annotated[str, StringConstraints(max_length=128)]
Code = Annotated[str, StringConstraints(strip_whitespace=True, pattern=r"^[0-9]{6}$")]
Ticket = Annotated[str, StringConstraints(max_length=100)]


class Account(BaseModel):
    email: str
    full_name: str
    phone: str | None
    workplace: str | None
    job: Job | None
    has_password: bool = Field(description="false: chỉ đăng nhập bằng Google")
    has_google: bool
    alert_email: bool = Field(description="Có nhận thư khi dữ liệu có sự cố mới không")
    created_at: datetime


class Session(BaseModel):
    account: Account | None = Field(description="null: chưa đăng nhập")
    google: bool = Field(description="Máy chủ có nhận đăng nhập bằng Google không")
    mail: bool = Field(description="false: thư không gửi đi mà chỉ ghi ra log của API")


class ProfileRequest(BaseModel):
    full_name: Name
    phone: Phone
    workplace: Workplace
    job: Job


class SignupRequest(ProfileRequest):
    email: Email
    password: NewPassword
    agreed: Literal[True] = Field(description="Người đăng ký đã đồng ý cho lưu thông tin này")


class LoginRequest(BaseModel):
    email: Email
    password: Password


class EmailRequest(BaseModel):
    email: Email


class CodeSent(BaseModel):
    ticket: str = Field(description="Gửi lại chuỗi này cùng mã trong thư")
    email: str
    minutes: int = Field(description="Mã dùng được trong bao nhiêu phút")


class TicketRequest(BaseModel):
    ticket: Ticket


class CodeRequest(TicketRequest):
    code: Code


class ResetRequest(CodeRequest):
    password: NewPassword


class PasswordRequest(BaseModel):
    current: Password
    new: NewPassword


class AlertEmailRequest(BaseModel):
    enabled: bool


class DeleteAccountRequest(BaseModel):
    confirm: str = Field(
        max_length=254, description="Mật khẩu. Tài khoản chỉ dùng Google thì gõ lại email"
    )


class Device(BaseModel):
    session_id: int
    device: str = Field(description="User-Agent lúc đăng nhập")
    is_current: bool
    created_at: datetime
    last_used_at: datetime


class IncidentSummary(BaseModel):
    incident_id: int
    business_date: date
    title: str
    status: IncidentStatus
    created_at: datetime
    resolved_at: datetime | None
    resolution_note: str | None = Field(
        description="Lý do người dùng tự đóng; null khi đóng vì mọi luật đã đạt lại"
    )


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


class SimilarIncident(BaseModel):
    incident_id: int
    business_date: date
    root_cause_type: RootCauseType
    root_cause_table: str | None


class IncidentDetail(IncidentSummary):
    resolved_by: str | None = Field(
        description="Tên người tự đóng; null khi đóng vì mọi luật đã đạt lại, hoặc đã xóa tài khoản"
    )
    checks: list[Check]
    affected_tables: list[str] = Field(
        description="Các bảng mart lấy dữ liệu, trực tiếp hoặc qua bảng khác, từ bảng có cảnh báo"
    )
    similar: list[SimilarIncident] = Field(
        description="Tối đa 3 sự cố khác có đúng các luật này không đạt, đã được xác nhận kết luận"
    )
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
    reviewed_by: str | None = Field(description="Tên người duyệt; null khi đã xóa tài khoản")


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
    cache_read_tokens: int = Field(description="Phần của input_tokens đọc lại từ cache")
    error: str | None
    started_at: datetime
    started_by: str | None = Field(
        description="Tên người bấm điều tra; null khi chạy bằng lệnh hoặc đã xóa tài khoản"
    )
    finished_at: datetime | None
    steps: list[Step]
    review: Review | None


class InvestigationStarted(BaseModel):
    investigation_id: int


class ReviewRequest(BaseModel):
    verdict: Verdict
    note: str | None = Field(default=None, max_length=2000)


class ReviewTotals(BaseModel):
    model: str
    prompt_version: str
    concluded: int = Field(description="Số lần điều tra đã có kết luận, kể cả chưa ai duyệt")
    confirmed: int
    rejected: int


class ResolutionRequest(BaseModel):
    note: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=2000)]


class IncidentLink(BaseModel):
    incident_id: int
    business_date: date


class StepDetails(BaseModel):
    """Số liệu của một bước. Mục nào không thuộc bước đó thì để 0 hoặc rỗng."""

    fetched_files: int = Field(default=0, description="Số file lấy ở nguồn về")
    loaded_files: int = 0
    unchanged_files: int = Field(default=0, description="File giống lần nạp trước nên bỏ qua")
    failed_files: int = 0
    rows: int = Field(default=0, description="Số dòng vừa nạp vào raw")
    replaced_loads: int = Field(default=0, description="Số lần nạp cũ đã bị thay")
    models: int = Field(default=0, description="Số bảng và view dbt đã dựng")
    warnings: int = Field(default=0, description="Số dbt test không đạt")
    passed: int = Field(default=0, description="Số luật đạt")
    failed: int = Field(default=0, description="Số luật không đạt")
    open_incidents: list[IncidentLink] = []
    resolved_incidents: list[IncidentLink] = []


class RunStep(BaseModel):
    step: StepName
    status: RunStatus
    started_at: datetime
    finished_at: datetime | None
    details: StepDetails
    error: str | None


class Run(BaseModel):
    run_id: str
    source: RunSource = Field(
        description="schedule: theo lịch; dagster: bấm trong Dagster; command: lệnh; web: trên web"
    )
    start_date: date
    end_date: date
    planned_steps: list[StepName] = Field(description="Các bước sẽ chạy, theo thứ tự")
    steps: list[RunStep] = Field(description="Các bước đã bắt đầu")
    status: RunStatus
    started_by: str | None = Field(
        description="Tên người bấm chạy; null khi không chạy từ web hoặc đã xóa tài khoản"
    )
    started_at: datetime
    finished_at: datetime | None


class RunPage(BaseModel):
    items: list[Run]
    total: int


class RunLoad(BaseModel):
    load_id: int
    source_table: str
    business_date: date
    status: Literal["success", "skipped", "failed", "replaced"]
    row_count: int
    error: str | None


class RunDetail(Run):
    loads: list[RunLoad] = Field(description="Từng file đã nạp trong lần chạy này")


class RunRequest(BaseModel):
    start_date: date
    end_date: date
    refetch: bool = Field(
        default=False, description="Lấy lại mọi file khác bản ở nguồn, kể cả file đã nhận mới hơn"
    )


class RunStarted(BaseModel):
    run_id: str


class DayFile(BaseModel):
    table: TableName
    in_source: bool = Field(description="Ở nguồn có file này không")
    source_rows: int | None = Field(description="null: không có file, hoặc không đọc được")
    received: bool = Field(description="Pipeline đã nhận được file chưa")
    received_rows: int | None = Field(description="null: không có file, hoặc không đọc được")
    same_as_source: bool
    is_loaded: bool = Field(description="Bản đã nhận có đang nằm trong raw không")
    load_error: str | None = Field(
        description="Vì sao bản đã nhận không nạp được. null: đã nạp rồi, hoặc chưa thử nạp"
    )
    loads: int = Field(description="File của ngày này đang nằm trong raw mấy bản. Đúng thì là 1")


class FileSaved(BaseModel):
    table: TableName
    rows: int
    changed: bool = Field(description="false: giống hệt bản đang có")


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
    affected_by: list[str] = Field(
        description="Các bảng thượng nguồn đang có luật không đạt, nên số ở bảng này cũng khó tin"
    )


class LineageEdge(BaseModel):
    source: str
    target: str


class Lineage(BaseModel):
    business_date: date | None = Field(description="Ngày của lần kiểm tra dùng để tô màu")
    nodes: list[LineageNode]
    edges: list[LineageEdge]


class TableColumn(BaseModel):
    name: str
    type: str | None = Field(description="null: cột có trong mô tả nhưng chưa thấy trong dữ liệu")
    description: str
    tests: list[str] = Field(description="Các dbt test canh cột này, ví dụ unique, not_null")


class TableCheck(BaseModel):
    check_name: str
    passed: bool
    observed_value: float | None
    expected: str | None


class TableInfo(BaseModel):
    name: str
    layer: str = Field(description="raw, staging hoặc mart")
    description: str
    rows: int | None = Field(description="null: bảng chưa được dựng lần nào")
    columns: list[TableColumn]
    checks: list[TableCheck] = Field(description="Kết quả lần kiểm tra gần nhất trên bảng này")


class TableRows(BaseModel):
    table: str
    rows: int


class DayOverview(BaseModel):
    business_date: date
    passed: int
    failed: int
    tables: list[TableRows] = Field(
        description="Số dòng đang có trong raw, tính cả các lần nạp trùng"
    )
    incident: IncidentSummary | None = Field(
        description="Sự cố của ngày này. Còn sự cố chưa xử lý xong thì chưa tin được dữ liệu"
    )


class Overview(BaseModel):
    days: list[DayOverview] = Field(description="Các ngày gần nhất đã kiểm tra, cũ trước mới sau")
    open_incidents: list[IncidentSummary]


class QualityCell(BaseModel):
    """Một luật trên một bảng, trong một ngày."""

    state: Literal["passed", "failing", "fixed", "accepted"] = Field(
        description="fixed: từng không đạt, dữ liệu đã sửa. accepted: vẫn không đạt nhưng người"
        " phụ trách đã xem và xác nhận dữ liệu đúng"
    )
    observed_value: float | None
    low: int | None = Field(description="Khoảng cho phép; null khi luật không so với khoảng nào")
    high: int | None


class QualityRule(BaseModel):
    check_name: str
    table_name: str
    expected: str | None = Field(description="Yêu cầu của ngày mới nhất")
    cells: list[QualityCell | None] = Field(
        description="Mỗi ngày một ô, cùng thứ tự với `days`. null: ngày đó không chạy luật này"
    )


class QualityIncident(BaseModel):
    incident_id: int
    business_date: date
    status: IncidentStatus
    root_cause_type: RootCauseType | None = Field(
        description="Loại nguyên nhân đã được người duyệt xác nhận; null khi chưa có"
    )
    minutes_open: int | None = Field(description="Từ lúc mở tới lúc đóng; null khi còn mở")


class Quality(BaseModel):
    days: list[date] = Field(description="Các ngày gần nhất đã kiểm tra, cũ trước mới sau")
    passed_first_time: int = Field(description="Số ngày đạt mọi luật ngay lần kiểm tra đầu tiên")
    rules: list[QualityRule]
    incidents: list[QualityIncident] = Field(description="Sự cố của các ngày đó, cũ trước mới sau")


class RevenueDay(BaseModel):
    order_date: date
    completed_orders: int
    revenue: int = Field(description="Tổng dòng hàng của đơn hoàn thành, VND")
    paid_amount: int = Field(description="Tiền đã thu, VND. Dữ liệu sạch thì bằng doanh thu")
    trust: Literal["ok", "suspect", "unchecked"] = Field(
        description="suspect: có sự cố chưa xử lý xong; unchecked: chưa kiểm tra lần nào"
    )
    incident: IncidentSummary | None


class RevenueShare(BaseModel):
    name: str
    revenue: int


class Revenue(BaseModel):
    days: list[RevenueDay] = Field(description="Các ngày gần nhất, cũ trước mới sau")
    by_city: list[RevenueShare] = Field(
        description="Theo thành phố của khách lúc mua, nhiều trước. Chỉ cộng các ngày tin được"
    )
    by_category: list[RevenueShare] = Field(
        description="Theo nhóm hàng lúc mua, nhiều trước. Chỉ cộng các ngày tin được"
    )


class PriceChange(BaseModel):
    changed_on: date
    product_id: int
    product_name: str | None
    old_price: int
    new_price: int


class CityChange(BaseModel):
    changed_on: date
    customer_id: int
    full_name: str | None
    old_city: str
    new_city: str


class Changes(BaseModel):
    prices: list[PriceChange] = Field(description="Sản phẩm đổi giá, mới trước cũ sau")
    cities: list[CityChange] = Field(description="Khách chuyển thành phố, mới trước cũ sau")


class EvalTotals(BaseModel):
    scenarios: int
    attempts: int = Field(description="Số lần chạy; số câu đúng tính trên số này")
    type_correct: int
    table_correct: int
    both_correct: int
    avg_steps: float
    avg_tokens: int
    avg_cache_read_tokens: int = Field(description="Phần của avg_tokens đọc lại từ cache")
    avg_duration_ms: int | None


class EvalRun(EvalTotals):
    run_id: int
    method: Method
    suite: Literal["main", "hard"] = Field(
        description="main: 30 kịch bản cơ bản; hard: cùng cảnh báo, khác nguyên nhân"
    )
    model: str | None
    prompt_version: str | None
    created_at: datetime


class FaultTypeTotals(EvalTotals):
    fault_type: str


class PairTotals(BaseModel):
    """Hai ca cùng cảnh báo: một ca lỗi thật, một ca không phải lỗi."""

    family: str
    is_holdout: bool
    pairs: int
    both_correct: int
    only_fault_correct: int = Field(description="Chỉ đúng ca lỗi thật: đổ lỗi cho dữ liệu")
    only_normal_correct: int = Field(description="Chỉ đúng ca không phải lỗi: bỏ sót lỗi")
    none_correct: int


class EvalResult(BaseModel):
    scenario_id: str
    attempt: int
    is_holdout: bool
    fault_type: str
    root_cause_table: str | None = Field(description="null khi đáp án là not_an_error")
    story: str | None = Field(description="Chuyện đã thật sự xảy ra trong kịch bản, viết thành câu")
    predicted_type: str | None
    predicted_table: str | None
    type_correct: bool
    table_correct: bool
    steps: int
    tokens: int
    duration_ms: int | None
    confidence: str | None = Field(description="Độ tin cậy agent tự khai; null ở phương pháp khác")
    trace: dict[str, Any] | None = Field(description="Chỉ có ở ca sai, để xem lại")


class EvalRunDetail(EvalRun):
    by_fault_type: list[FaultTypeTotals]
    pairs: list[PairTotals] = Field(description="Rỗng ở bộ chính")
    always_correct: int = Field(description="Số kịch bản đúng ở mọi lần chạy")
    sometimes_correct: int = Field(description="Số kịch bản lúc đúng lúc sai")
    results: list[EvalResult]
