-- Doanh thu theo ngày tính từ hai nguồn độc lập: dòng hàng của đơn hoàn thành và tiền đã thu.
-- Dữ liệu sạch thì hai số bằng nhau.
with lines as (
    select order_date, count(distinct order_id) as completed_orders, sum(line_amount) as revenue
    from {{ ref('fct_order_line') }}
    where status = 'completed'
    group by order_date
),

payments as (
    select paid_date, sum(amount) as paid_amount
    from {{ ref('fct_payment') }}
    group by paid_date
)

select
    dates.date_key as order_date,
    coalesce(lines.completed_orders, 0) as completed_orders,
    coalesce(lines.revenue, 0) as revenue,
    coalesce(payments.paid_amount, 0) as paid_amount
from {{ ref('dim_date') }} as dates
left join lines on lines.order_date = dates.date_key
left join payments on payments.paid_date = dates.date_key
