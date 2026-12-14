-- Không khử trùng lặp ở đây: nếu khử, lỗi nạp trùng sẽ bị che mất.
select
    load_id,
    row_num,
    {{ safe_cast('payment_id', 'bigint') }} as payment_id,
    {{ safe_cast('order_id', 'bigint') }} as order_id,
    {{ safe_cast('paid_at', 'timestamp') }} as paid_at,
    {{ text_field('method') }} as payment_method,
    {{ safe_cast('amount', 'numeric') }} as amount
from {{ source('raw', 'payments') }}
