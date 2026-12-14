-- Mọi ngày từ đơn đầu tiên đến đơn cuối cùng, kể cả ngày không có đơn.
select
    day::date as date_key,
    extract(year from day)::int as year,
    extract(month from day)::int as month,
    extract(isodow from day)::int as iso_weekday,
    extract(isodow from day) >= 6 as is_weekend
from (select min(order_date) as first_day, max(order_date) as last_day from {{ ref('stg_orders') }}) as bounds
cross join lateral generate_series(first_day, last_day, interval '1 day') as day
