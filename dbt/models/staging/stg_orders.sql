-- Không khử trùng lặp ở đây: nếu khử, lỗi nạp trùng sẽ bị che mất.
select
    load_id,
    row_num,
    {{ safe_cast('order_id', 'bigint') }} as order_id,
    {{ safe_cast('customer_id', 'bigint') }} as customer_id,
    {{ safe_cast('order_date', 'date') }} as order_date,
    {{ text_field('status') }} as status,
    {{ safe_cast('total_amount', 'numeric') }} as total_amount
from {{ source('raw', 'orders') }}
