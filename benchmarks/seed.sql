-- Tạo dữ liệu bán hàng lớn ngay trong PostgreSQL, cùng dạng với file CSV đã nạp.
-- run.py điền hai tham số: số ngày, và số đơn mỗi ngày (tối đa 9999 vì mã đơn có 4 chữ số cuối).
-- Dùng hashint8 thay cho random() để lần chạy nào cũng ra đúng một bộ dữ liệu.
CREATE FUNCTION pg_temp.pick(key bigint, options integer) RETURNS bigint
    LANGUAGE sql IMMUTABLE PARALLEL SAFE AS 'SELECT mod(hashint8(key) & 2147483647, options)';

CREATE TEMP TABLE days AS
SELECT n AS day_no, DATE '2025-01-01' + n AS day FROM generate_series(0, %(days)s - 1) AS n;

CREATE TEMP TABLE new_customers AS
SELECT day_no, day, day_no * 10 + 1990 * (day_no > 0)::int + n AS customer_id
FROM days, generate_series(1, CASE WHEN day_no = 0 THEN 2000 ELSE 10 END) AS n;

CREATE TEMP TABLE new_products AS
SELECT day_no, day, product_id, (20 + pg_temp.pick(product_id, 880)) * 1000 AS unit_price
FROM days, generate_series(CASE WHEN day_no = 0 THEN 1 ELSE 200 + day_no END, 200 + day_no) AS product_id;

CREATE TEMP TABLE new_orders AS
SELECT day_no, day, to_char(day, 'YYYYMMDD')::bigint * 10000 + n AS order_id
FROM days, generate_series(1, %(orders)s) AS n;

CREATE TEMP TABLE lines AS
SELECT o.day_no, o.day, o.order_id, line_no, p.product_id, p.unit_price,
       1 + pg_temp.pick(o.order_id * 10 + line_no, 3) AS quantity
FROM new_orders o
CROSS JOIN LATERAL generate_series(1, 1 + pg_temp.pick(o.order_id, 4)) AS line_no
JOIN new_products p ON p.product_id = 1 + pg_temp.pick(o.order_id * 100 + line_no, 200);

CREATE TEMP TABLE orders AS
SELECT day_no, day, order_id, sum(quantity * unit_price) AS total,
       1 + pg_temp.pick(order_id + 7, 2000) AS customer_id,
       CASE WHEN pg_temp.pick(order_id + 13, 100) < 8 THEN 'cancelled' ELSE 'completed' END AS status
FROM lines GROUP BY 1, 2, 3;

CREATE TEMP TABLE rows_to_load (source_table text, day date, sort_key bigint, data jsonb);
INSERT INTO rows_to_load
SELECT 'customers', day, customer_id, jsonb_build_object(
           'customer_id', customer_id::text, 'full_name', 'Khách ' || customer_id,
           'city', 'Hà Nội', 'created_at', day || ' 08:00:00')
FROM new_customers
UNION ALL
SELECT 'products', day, product_id, jsonb_build_object(
           'product_id', product_id::text, 'name', 'Hàng ' || product_id,
           'category', 'Sách', 'unit_price', unit_price::text)
FROM new_products
UNION ALL
SELECT 'orders', day, order_id, jsonb_build_object(
           'order_id', order_id::text, 'customer_id', customer_id::text, 'order_date', day::text,
           'status', status, 'total_amount', total::text)
FROM orders
UNION ALL
SELECT 'order_items', day, order_id * 10 + line_no, jsonb_build_object(
           'order_id', order_id::text, 'line_no', line_no::text, 'product_id', product_id::text,
           'quantity', quantity::text, 'unit_price', unit_price::text)
FROM lines
UNION ALL
SELECT 'payments', day, order_id, jsonb_build_object(
           'payment_id', order_id::text, 'order_id', order_id::text, 'paid_at', day || ' 10:30:00',
           'method', 'card', 'amount', total::text)
FROM orders WHERE status = 'completed';

INSERT INTO ops.load_history (source_table, file_name, checksum, business_date, row_count, status)
SELECT source_table, day || '/' || source_table || '.csv', md5(source_table || day), day,
       count(*), 'success'
FROM rows_to_load GROUP BY source_table, day ORDER BY day, source_table;

INSERT INTO ops.schema_snapshot
SELECT load_id, key, CASE key WHEN 'order_date' THEN 'date'
                              WHEN 'created_at' THEN 'timestamp' WHEN 'paid_at' THEN 'timestamp'
                              WHEN 'full_name' THEN 'text' WHEN 'name' THEN 'text'
                              WHEN 'city' THEN 'text' WHEN 'category' THEN 'text'
                              WHEN 'status' THEN 'text' WHEN 'method' THEN 'text'
                              ELSE 'integer' END,
       row_number() OVER (PARTITION BY load_id ORDER BY key)
FROM ops.load_history
JOIN (SELECT DISTINCT source_table, jsonb_object_keys(data) AS key
      FROM rows_to_load WHERE day = DATE '2025-01-01') AS columns USING (source_table);
