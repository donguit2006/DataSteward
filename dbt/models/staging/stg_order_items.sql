-- Không khử trùng lặp ở đây: nếu khử, lỗi nạp trùng sẽ bị che mất.
select
    load_id,
    row_num,
    {{ safe_cast('order_id', 'bigint') }} as order_id,
    {{ safe_cast('line_no', 'bigint') }} as line_no,
    {{ safe_cast('product_id', 'bigint') }} as product_id,
    {{ safe_cast('quantity', 'bigint') }} as quantity,
    {{ safe_cast('unit_price', 'numeric') }} as unit_price
from {{ source('raw', 'order_items') }}
