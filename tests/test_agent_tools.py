import json

import pytest

from datasteward.agent.tools import TOOLS, ToolError, parse_args, run_tool
from datasteward.dbt_runner import build
from datasteward.faults.inject import prepare_scenario
from datasteward.faults.scenarios import get_scenario
from datasteward.generator.sales import TABLES


@pytest.fixture(scope="module", autouse=True)
def staging_views(test_database):
    build()


@pytest.fixture
def call(conn, tmp_path):
    """Gọi công cụ giống vòng lặp, trên dữ liệu của kịch bản s01 (nạp trùng orders)."""
    scenario = get_scenario("s01")
    prepare_scenario(conn, scenario, tmp_path, build_models=False)

    def _call(name, **arguments):
        args = parse_args(name, {"hypothesis": "thử", **arguments})
        result = run_tool(name, args, scenario.business_date)
        json.dumps(result, allow_nan=False)  # mọi kết quả phải lưu được dạng JSONB
        return result

    return _call


def test_run_sql_limits_rows_and_converts_values(call):
    result = call("run_sql", query="SELECT order_id FROM staging.stg_orders")
    assert len(result["rows"]) == 100 and result["truncated"]

    result = call(
        "run_sql",
        query="SELECT 1.5::numeric AS a, DATE '2026-10-01' AS a, NULL, true, 'NaN'::float8,"
        " repeat('x', 600)",
    )
    row = result["rows"][0]
    assert row[:5] == ["1.5", "2026-10-01", None, True, "nan"]
    assert row[5].startswith("x" * 500 + "...")
    assert not result["truncated"] and len(result["columns"]) == 6


@pytest.mark.parametrize(
    "query",
    ["SELECT * FROM eval.scenario", "SELECT missing FROM raw.orders", "SELECT 1/0", "DROP TABLE x"],
)
def test_run_sql_errors_are_returned_to_llm(call, query):
    with pytest.raises(ToolError):
        call("run_sql", query=query)


def test_get_lineage(call):
    result = call("get_lineage", table="mart.agg_daily_revenue")
    upstream = [node["table"] for node in result["upstream"]]
    assert {"raw.orders", "raw.payments", "staging.stg_orders", "mart.fct_order_line"} <= set(
        upstream
    )
    assert call("get_lineage", table="raw.orders")["upstream"] == []
    with pytest.raises(ToolError, match="raw.orders"):
        call("get_lineage", table="orders")


def test_get_load_history_shows_duplicate(call):
    loads = call("get_load_history", table="raw.orders", days=3)["loads"]
    assert len(loads) == 4
    assert loads[-1]["checksum"] == loads[-2]["checksum"]
    assert loads[-1]["load_id"] != loads[-2]["load_id"]


def test_get_load_history_of_every_table(call):
    loads = call("get_load_history", table=None, days=1)["loads"]
    assert {load["table"] for load in loads} == {f"raw.{table}" for table in TABLES}


def test_diff_schema(call):
    result = call("diff_schema", table="raw.orders", business_date="2026-10-16")
    assert result["added"] == result["removed"] == result["type_changed"] == []
    with pytest.raises(ToolError, match="trước ngày này"):
        call("diff_schema", table="raw.orders", business_date="2026-10-02")


def test_get_model_sql(call):
    assert "source('raw', 'orders')" in call("get_model_sql", model="stg_orders")["sql"]
    assert call("get_model_sql", model="staging.stg_orders")["model"] == "staging.stg_orders"
    with pytest.raises(ToolError, match="stg_orders"):
        call("get_model_sql", model="abc")


@pytest.mark.parametrize(
    ("name", "arguments"),
    [
        ("missing_tool", {}),
        ("run_sql", {}),
        ("run_sql", {"query": "SELECT 1", "extra": 1}),
        ("get_load_history", {"table": "raw.orders", "days": 0}),
        ("diff_schema", {"table": "raw.orders", "business_date": "hôm qua"}),
    ],
)
def test_bad_arguments_are_rejected(name, arguments):
    with pytest.raises(ToolError):
        parse_args(name, {"hypothesis": "thử", **arguments})


def test_tool_schemas_are_usable_in_strict_mode():
    """Chế độ strict đòi mọi object khai báo đủ required và cấm thuộc tính lạ."""

    def check(schema):
        if schema.get("type") == "object":
            assert schema["additionalProperties"] is False
            assert set(schema["required"]) == set(schema["properties"])
        assert not {"minimum", "maximum", "default"} & schema.keys()
        for child in [*schema.get("properties", {}).values(), *schema.get("$defs", {}).values()]:
            check(child)

    for tool in TOOLS.values():
        check(tool.args_model.model_json_schema())
