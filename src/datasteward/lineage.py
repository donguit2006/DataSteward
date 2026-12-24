"""Đọc lineage cấp bảng từ `manifest.json` của dbt. Dùng chung cho agent và trang lineage."""

import json
from dataclasses import dataclass
from typing import Any

from datasteward.config import get_settings


@dataclass
class TableNode:
    name: str  # dạng schema.bảng, ví dụ "staging.stg_orders"
    schema: str
    description: str
    sql: str | None  # None với bảng nguồn
    depends_on: list[str]


class ManifestMissingError(Exception):
    pass


def load_lineage() -> dict[str, TableNode]:
    """Các bảng trong đồ thị, khóa là tên đầy đủ. Đọc lại mỗi lần vì dbt có thể vừa chạy."""
    path = get_settings().dbt_dir / "target" / "manifest.json"
    try:
        manifest = json.loads(path.read_text(encoding="utf-8"))
    except FileNotFoundError as error:
        raise ManifestMissingError("Chưa có manifest.json, hãy chạy dbt trước") from error

    models = {k: n for k, n in manifest["nodes"].items() if n["resource_type"] == "model"}
    # Bảng fact đọc ops.load_history để biết ngày của file, nhưng đó không phải dữ liệu bán hàng.
    sources = {k: n for k, n in manifest["sources"].items() if n["schema"] != "ops"}
    tables: dict[str, dict[str, Any]] = sources | models
    full_names = {key: f"{node['schema']}.{node['name']}" for key, node in tables.items()}
    return {
        full_names[key]: TableNode(
            name=full_names[key],
            schema=node["schema"],
            description=node.get("description", ""),
            sql=node.get("raw_code"),
            depends_on=[
                full_names[parent]
                for parent in node.get("depends_on", {}).get("nodes", [])
                if parent in full_names
            ],
        )
        for key, node in sorted(tables.items())
    }


def upstream_of(lineage: dict[str, TableNode], table: str) -> list[TableNode]:
    """Mọi bảng thượng nguồn, gần trước xa sau."""
    found: list[str] = []
    queue = list(lineage[table].depends_on)
    while queue:
        name = queue.pop(0)
        if name not in found:
            found.append(name)
            queue += lineage[name].depends_on
    return [lineage[name] for name in found]
