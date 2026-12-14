-- Grain: một lần thanh toán.
select
    payment_id,
    order_id,
    paid_at,
    paid_at::date as paid_date,
    payment_method,
    amount
from {{ ref('stg_payments') }}
