import pytest

from datasteward.agent.sql_guard import UnsafeQueryError, check_query


@pytest.mark.parametrize(
    "query",
    [
        "SELECT 1",
        "SELECT * FROM staging.stg_orders;",
        "SELECT data ->> 'order_id' FROM raw.orders -- ghi chú",
        "WITH o AS (SELECT * FROM raw.orders) SELECT count(*) FROM o",
        "SELECT 1 FROM raw.orders UNION ALL SELECT 2 FROM mart.dim_date",
        "SELECT * FROM ops.load_history JOIN ops.schema_snapshot USING (load_id)",
        "SELECT d FROM generate_series(1, 3) AS d",
        "SELECT (SELECT max(order_id) FROM staging.stg_orders), x FROM (SELECT 1 AS x) t",
        "SELECT percentile_cont(0.5) WITHIN GROUP (ORDER BY amount) FROM staging.stg_payments",
        "SELECT kv.key FROM raw.orders, jsonb_each_text(data) AS kv",
    ],
)
def test_accepts_read_queries(query):
    check_query(query)


@pytest.mark.parametrize(
    "query",
    [
        "",
        "không phải sql (",
        "SELECT 1; SELECT 2",
        "SELECT 1; DROP TABLE raw.orders",
        "INSERT INTO raw.orders VALUES (1, 1, '{}')",
        "UPDATE ops.incident SET status = 'open'",
        "DELETE FROM raw.orders",
        "WITH d AS (DELETE FROM raw.orders RETURNING *) SELECT * FROM d",
        "DROP TABLE raw.orders",
        "TRUNCATE raw.orders",
        "CREATE TABLE raw.x AS SELECT 1",
        "ALTER TABLE raw.orders ADD x int",
        "SELECT * INTO raw.copy FROM raw.orders",
        "SELECT * FROM raw.orders FOR UPDATE",
        "SET statement_timeout = 0",
        "RESET ALL",
        "COPY raw.orders TO '/tmp/x'",
        "EXPLAIN ANALYZE SELECT 1",
        "VACUUM",
        "DO $$ BEGIN END $$",
        "SELECT set_config('statement_timeout', '0', false)",
        "SELECT pg_catalog.set_config('statement_timeout', '0', false)",
        "SELECT \"set_config\"('statement_timeout', '0', false)",
        "SELECT pg_sleep(100)",
        "SELECT * FROM pg_ls_dir('.')",
        "SELECT query_to_xml('SELECT * FROM eval.scenario', true, true, '')",
        "SELECT lo_create(1)",
    ],
)
def test_rejects_everything_else(query):
    with pytest.raises(UnsafeQueryError):
        check_query(query)


@pytest.mark.parametrize(
    "table",
    [
        "eval.scenario",
        "auth.account",
        '"eval"."scenario"',
        "EVAL.SCENARIO",
        "ops.incident",
        "ops.investigation",
        "pg_catalog.pg_authid",
        "information_schema.tables",
        "stg_orders",
        "other.raw.orders",
    ],
)
def test_rejects_tables_outside_allowed_list(table):
    with pytest.raises(UnsafeQueryError):
        check_query(f"SELECT * FROM {table}")
    with pytest.raises(UnsafeQueryError):
        check_query(f"SELECT 1 WHERE EXISTS (SELECT 1 FROM {table})")


def test_cte_cannot_hide_forbidden_table():
    with pytest.raises(UnsafeQueryError):
        check_query("WITH scenario AS (SELECT * FROM eval.scenario) SELECT * FROM scenario")
