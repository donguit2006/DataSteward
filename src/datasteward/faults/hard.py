"""Bộ kịch bản khó. Chạy riêng và báo cáo riêng với 30 kịch bản chính.

Bộ chính chấm được bằng if/else vì mỗi lỗi có dấu vết riêng. Ở đây, mỗi nhóm (`family`) gồm
hai nguyên nhân gây ra ĐÚNG MỘT tập cảnh báo, với số đo chồng lên nhau: một là lỗi thật, một
là hoạt động kinh doanh có thật. Chỉ nhìn cảnh báo thì không phân biệt được, phải mở dữ liệu ra.

Mỗi nguyên nhân có hai biến thể: biến thể đầu thuộc dev, biến thể sau thuộc holdout.
Không chỉnh prompt hay luật theo holdout. Không sửa kịch bản để một phương pháp đạt điểm cao hơn.
"""

from dataclasses import dataclass, field
from datetime import date, timedelta
from typing import Any

from datasteward.faults.scenarios import RENAME_AMOUNT, Answer, Scenario
from datasteward.generator.sales import DEFAULT_START, HISTORY_DAYS

NOT_AN_ERROR: list[Answer] = [("not_an_error", None)]


@dataclass(frozen=True)
class HardScenario:
    """Có cùng các thuộc tính mà `prepare_scenario` và bộ chấm điểm cần ở `Scenario`."""

    scenario_id: str
    fault_type: str  # đáp án, hoặc "compound"; dùng để gộp trong báo cáo
    family: str  # nhóm các ca có cùng cảnh báo
    answers: list[Answer]  # nêu đúng một trong số này là đạt
    seed: int
    start: date
    is_holdout: bool
    faults: list[Scenario] = field(default_factory=list)  # lỗi ở từng file riêng
    event: tuple[str, dict[str, Any]] | None = None  # biến đổi cả ngày, xem events.py
    suite: str = "hard"

    @property
    def business_date(self) -> date:
        return self.start + timedelta(days=HISTORY_DAYS)

    @property
    def root_cause_table(self) -> str | None:
        return ", ".join(table for _, table in self.answers if table) or None

    @property
    def params(self) -> dict[str, Any]:
        params: dict[str, Any] = {"family": self.family}
        if self.event:
            params |= {"event": self.event[0], **self.event[1]}
        if self.faults:
            params["faults"] = [
                {"fault_type": f.fault_type, "table": f.table, **f.params} for f in self.faults
            ]
        return params


@dataclass(frozen=True)
class _Cause:
    family: str
    kind: str  # tên sự kiện trong events.py, hoặc loại lỗi ở một file
    variants: list[dict[str, Any]]  # [dev, holdout]
    answers: list[Answer] = field(default_factory=lambda: NOT_AN_ERROR)
    table: str | None = None  # chỉ dùng khi `kind` là lỗi ở một file


_BOTH = ["orders", "payments"]
_TRANSACTIONS = ["orders", "order_items", "payments"]


def _on(fault_type: str, *tables: str) -> list[Answer]:
    return [(fault_type, f"raw.{table}") for table in tables]


_CAUSES = [
    # Tiền trung bình giảm mạnh ở cả đơn hàng và thanh toán
    _Cause("amount_low", "clearance", [{"price_rate": 0.15}, {"price_rate": 0.11}]),
    _Cause(
        "amount_low",
        "wrong_unit",
        [
            {"tables": _BOTH, "factor": 0.001, "fraction": 0.88},
            {"tables": _BOTH, "factor": 0.001, "fraction": 0.84},
        ],
        _on("unit_error", *_BOTH),
    ),
    # Tiền trung bình tăng vọt ở cả đơn hàng và thanh toán
    _Cause(
        "amount_high",
        "wholesale",
        [{"orders": 3, "quantity": 800}, {"orders": 5, "quantity": 600}],
    ),
    _Cause(
        "amount_high",
        "wrong_unit",
        [
            {"tables": _BOTH, "factor": 1000, "fraction": 0.015},
            {"tables": _BOTH, "factor": 1000, "fraction": 0.01},
        ],
        _on("unit_error", *_BOTH),
    ),
    # Tiền trung bình tăng vọt, chỉ ở đơn hàng
    _Cause(
        "order_amount_high",
        "cancelled_bulk",
        [{"orders": 3, "quantity": 800}, {"orders": 4, "quantity": 700}],
    ),
    _Cause(
        "order_amount_high",
        "wrong_unit",
        [
            {"tables": ["orders"], "factor": 1000, "fraction": 0.015},
            {"tables": ["orders"], "factor": 1000, "fraction": 0.012},
        ],
        _on("unit_error", "orders"),
    ),
    # Số dòng giảm ở cả ba bảng giao dịch
    _Cause("volume_low", "quiet_day", [{"keep": 0.45}, {"keep": 0.35}]),
    _Cause(
        "volume_low",
        "lost_orders",
        [{"keep": 0.4}, {"keep": 0.3}],
        _on("missing_data", *_TRANSACTIONS),
    ),
    # Số dòng giảm, chỉ ở thanh toán
    _Cause("payment_count_low", "mass_cancellation", [{"keep": 0.35}, {"keep": 0.45}]),
    _Cause(
        "payment_count_low",
        "missing_data",
        [{"fraction": 0.6}, {"fraction": 0.7}],
        _on("missing_data", "payments"),
        "payments",
    ),
    # Số dòng giảm, chỉ ở dòng hàng
    _Cause("line_count_low", "small_baskets", [{"share": 1.0}, {"share": 0.9}]),
    _Cause(
        "line_count_low",
        "missing_data",
        [{"fraction": 0.52}, {"fraction": 0.62}],
        _on("missing_data", "order_items"),
        "order_items",
    ),
    # Số dòng tăng, chỉ ở dòng hàng
    _Cause("line_count_high", "combo_deal", [{"extra_lines": 3}, {"extra_lines": 4}]),
    _Cause(
        "line_count_high",
        "duplicate_load",
        [{"extra_loads": 1}, {"extra_loads": 2}],
        _on("duplicate_load", "order_items"),
        "order_items",
    ),
    # Số dòng tăng, chỉ ở thanh toán
    _Cause(
        "payment_count_high",
        "installments",
        [{"parts": 2, "share": 1.0}, {"parts": 3, "share": 0.8}],
    ),
    _Cause(
        "payment_count_high",
        "duplicate_load",
        [{"extra_loads": 2}, {"extra_loads": 1}],
        _on("duplicate_load", "payments"),
        "payments",
    ),
    # Cảnh báo giả không có lỗi nào giống hệt: cả ba bảng cùng tăng, không trùng mã đơn
    _Cause("volume_high", "flash_sale", [{"factor": 2.2}, {"factor": 2.8}]),
]

# Hai lỗi cùng ngày, luôn ở hai bảng khác nhau. Hai ca đầu thuộc dev.
_COMPOUND = [
    [
        ("unit_error", "orders", {"column": "total_amount", "fraction": 1.0}),
        ("duplicate_load", "payments", {"extra_loads": 1}),
    ],
    [
        ("schema_change", "payments", RENAME_AMOUNT),
        ("missing_data", "order_items", {"fraction": 0.6}),
    ],
    [
        ("duplicate_load", "orders", {"extra_loads": 1}),
        ("orphan_key", "customers", {"fraction": 0.5}),
    ],
    [
        ("missing_data", "order_items", {"fraction": 0.7}),
        ("unit_error", "payments", {"column": "amount", "fraction": 1.0}),
    ],
]


def _build() -> list[HardScenario]:
    scenarios: list[HardScenario] = []

    def add(
        fault_type: str,
        family: str,
        answers: list[Answer],
        is_holdout: bool,
        faults: list[tuple[str, str, dict[str, Any]]] = (),
        event: tuple[str, dict[str, Any]] | None = None,
    ) -> None:
        number = len(scenarios) + 1
        scenario_id, seed = f"h{number:02d}", 3000 + number
        start = DEFAULT_START + timedelta(days=number)
        files = [Scenario(scenario_id, *fault, seed, start, is_holdout) for fault in faults]
        scenarios.append(
            HardScenario(
                scenario_id,
                fault_type,
                family,
                answers or [answer for file in files for answer in file.answers],
                seed,
                start,
                is_holdout,
                files,
                event,
            )
        )

    for cause in _CAUSES:
        for position, params in enumerate(cause.variants):
            common = (cause.answers[0][0], cause.family, cause.answers, position == 1)
            if cause.table:
                add(*common, faults=[(cause.kind, cause.table, params)])
            else:
                add(*common, event=(cause.kind, params))
    for position, faults in enumerate(_COMPOUND):
        add("compound", "compound", [], position >= 2, faults=faults)
    return scenarios


HARD_SCENARIOS = _build()
