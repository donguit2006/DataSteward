"""Danh sách kịch bản lỗi dùng để đánh giá.

Mã kịch bản (s01...) không chứa loại lỗi để log và tên file không làm lộ đáp án.
Không sửa kịch bản để một phương pháp đạt điểm cao hơn.
"""

from dataclasses import dataclass
from datetime import date, timedelta
from typing import TYPE_CHECKING, Any

from psycopg.types.json import Jsonb

from datasteward.db import DictConnection
from datasteward.generator.sales import DEFAULT_START, HISTORY_DAYS

if TYPE_CHECKING:
    from datasteward.faults.hard import HardScenario


Answer = tuple[str, str | None]  # (loại lỗi, bảng gốc)


@dataclass(frozen=True)
class Scenario:
    scenario_id: str
    fault_type: str
    table: str  # tên file nguồn, ví dụ "orders"
    params: dict[str, Any]
    seed: int
    start: date  # ngày đầu của lịch sử nền
    is_holdout: bool

    @property
    def business_date(self) -> date:
        """Ngày xảy ra lỗi, ngay sau lịch sử nền."""
        return self.start + timedelta(days=HISTORY_DAYS)

    @property
    def root_cause_table(self) -> str:
        return f"raw.{self.table}"

    # Các thuộc tính dưới đây để dùng chung code với bộ khó (hard.py).
    @property
    def suite(self) -> str:
        return "main"

    @property
    def faults(self) -> list["Scenario"]:
        return [self]

    @property
    def event(self) -> None:
        return None

    @property
    def answers(self) -> list[Answer]:
        return [(self.fault_type, self.root_cause_table)]


RENAME_TOTAL = {"column": "total_amount", "rename_to": "amount"}
RENAME_AMOUNT = {"column": "amount", "rename_to": "paid_amount"}
RENAME_PRICE = {"column": "unit_price", "rename_to": "price"}
RENAME_CUSTOMER = {"column": "customer_id", "rename_to": "cust_id"}

# (bảng gốc, tham số). Hai biến thể cuối của mỗi loại là holdout.
_VARIANTS = {
    "duplicate_load": [
        ("orders", {"extra_loads": 1}),
        ("order_items", {"extra_loads": 1}),
        ("payments", {"extra_loads": 1}),
        ("orders", {"extra_loads": 2}),
        ("payments", {"extra_loads": 2}),
        ("order_items", {"extra_loads": 2}),
    ],
    "missing_data": [
        ("order_items", {"fraction": 0.6, "where": "random"}),
        ("orders", {"fraction": 0.6, "where": "tail"}),
        ("payments", {"fraction": 0.7, "where": "random"}),
        ("order_items", {"fraction": 0.8, "where": "tail"}),
        ("orders", {"fraction": 0.75, "where": "random"}),
        ("payments", {"fraction": 0.65, "where": "tail"}),
    ],
    "schema_change": [
        ("orders", RENAME_TOTAL),
        ("payments", RENAME_AMOUNT),
        ("order_items", RENAME_PRICE),
        ("orders", {"column": "total_amount", "reformat": "thousand_separator"}),
        ("payments", {"column": "amount", "reformat": "thousand_separator"}),
        ("orders", RENAME_CUSTOMER),
    ],
    "unit_error": [
        ("orders", {"column": "total_amount", "fraction": 1.0}),
        ("payments", {"column": "amount", "fraction": 1.0}),
        ("orders", {"column": "total_amount", "fraction": 0.9}),
        ("payments", {"column": "amount", "fraction": 0.95}),
        ("orders", {"column": "total_amount", "fraction": 0.95}),
        ("payments", {"column": "amount", "fraction": 0.9}),
    ],
    "orphan_key": [
        ("customers", {"fraction": 0.5}),
        ("customers", {"fraction": 0.7}),
        ("customers", {"fraction": 0.3}),
        ("customers", {"fraction": 0.9}),
        ("customers", {"fraction": 0.4}),
        ("customers", {"fraction": 0.8}),
    ],
}


def _build_scenarios() -> list[Scenario]:
    scenarios = []
    for fault_type, variants in _VARIANTS.items():
        for position, (table, params) in enumerate(variants):
            number = len(scenarios) + 1
            scenarios.append(
                Scenario(
                    scenario_id=f"s{number:02d}",
                    fault_type=fault_type,
                    table=table,
                    params=params,
                    seed=1000 + number,
                    start=DEFAULT_START + timedelta(days=number),
                    is_holdout=position >= 4,
                )
            )
    return scenarios


SCENARIOS = _build_scenarios()


def get_scenario(scenario_id: str) -> Scenario:
    for scenario in SCENARIOS:
        if scenario.scenario_id == scenario_id:
            return scenario
    raise KeyError(f"Không có kịch bản {scenario_id}")


def save_scenario(conn: DictConnection, scenario: "Scenario | HardScenario") -> None:
    """Ghi đáp án vào schema eval, nơi agent không có quyền đọc."""
    params = scenario.params | {"business_date": scenario.business_date.isoformat()}
    conn.execute(
        """INSERT INTO eval.scenario
               (scenario_id, fault_type, root_cause_table, seed, params, is_holdout, suite)
           VALUES (%s, %s, %s, %s, %s, %s, %s)
           ON CONFLICT (scenario_id) DO UPDATE SET
               fault_type = excluded.fault_type, root_cause_table = excluded.root_cause_table,
               seed = excluded.seed, params = excluded.params, is_holdout = excluded.is_holdout,
               suite = excluded.suite""",
        (
            scenario.scenario_id,
            scenario.fault_type,
            scenario.root_cause_table,
            scenario.seed,
            Jsonb(params),
            scenario.is_holdout,
            scenario.suite,
        ),
    )
