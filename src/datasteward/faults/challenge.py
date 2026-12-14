"""Bộ thử thách: hai lỗi cùng ngày và cảnh báo giả. Chạy riêng, báo cáo riêng với 30 kịch bản chính.

Bộ này viết ra trước khi có kết quả của LLM. Không sửa để một phương pháp đạt điểm cao hơn.
"""

from dataclasses import dataclass, field
from datetime import date, timedelta
from typing import Any

from datasteward.faults.scenarios import RENAME_AMOUNT, Answer, Scenario
from datasteward.generator.sales import DEFAULT_START, HISTORY_DAYS


@dataclass(frozen=True)
class Challenge:
    """Có cùng các thuộc tính mà `prepare_scenario` và bộ chấm điểm cần ở `Scenario`."""

    scenario_id: str
    fault_type: str  # "compound" hoặc tên sự kiện, dùng làm nhãn trong báo cáo
    seed: int
    start: date
    faults: list[Scenario] = field(default_factory=list)
    event: tuple[str, dict[str, Any]] | None = None
    is_holdout: bool = False

    @property
    def business_date(self) -> date:
        return self.start + timedelta(days=HISTORY_DAYS)

    @property
    def answers(self) -> list[Answer]:
        """Lỗi kép: nêu đúng một trong hai là đạt. Cảnh báo giả: phải trả lời `inconclusive`."""
        return [a for fault in self.faults for a in fault.answers] or [("inconclusive", None)]

    @property
    def root_cause_table(self) -> str:
        return ", ".join(table for _, table in self.answers if table) or "không có"

    @property
    def params(self) -> dict[str, Any]:
        if self.event:
            return {"suite": "challenge", "event": self.event[0], **self.event[1]}
        faults = [{"fault_type": f.fault_type, "table": f.table, **f.params} for f in self.faults]
        return {"suite": "challenge", "faults": faults}


UNIT_TOTAL = {"column": "total_amount", "fraction": 1.0}
UNIT_AMOUNT = {"column": "amount", "fraction": 1.0}

# Hai lỗi luôn nằm ở hai bảng khác nhau.
_COMPOUND = [
    [("unit_error", "orders", UNIT_TOTAL), ("duplicate_load", "payments", {"extra_loads": 1})],
    [
        ("schema_change", "payments", RENAME_AMOUNT),
        ("missing_data", "order_items", {"fraction": 0.6}),
    ],
    [
        ("duplicate_load", "orders", {"extra_loads": 1}),
        ("orphan_key", "customers", {"fraction": 0.5}),
    ],
    [("missing_data", "order_items", {"fraction": 0.7}), ("unit_error", "payments", UNIT_AMOUNT)],
]
_EVENTS = [
    ("flash_sale", {"factor": 2.2}),
    ("flash_sale", {"factor": 2.8}),
    ("quiet_day", {"keep": 0.4}),
    ("quiet_day", {"keep": 0.25}),
    ("wholesale", {"fraction": 0.1, "quantity": 80}),
    ("wholesale", {"fraction": 0.2, "quantity": 60}),
]


def _build_challenges() -> list[Challenge]:
    challenges = []
    for number, case in enumerate([*_COMPOUND, *_EVENTS], start=1):
        scenario_id, seed = f"c{number:02d}", 2000 + number
        start = DEFAULT_START + timedelta(days=number)
        if isinstance(case, tuple):
            challenges.append(Challenge(scenario_id, case[0], seed, start, event=case))
        else:
            faults = [Scenario(scenario_id, *fault, seed, start, False) for fault in case]
            challenges.append(Challenge(scenario_id, "compound", seed, start, faults=faults))
    return challenges


CHALLENGES = _build_challenges()
