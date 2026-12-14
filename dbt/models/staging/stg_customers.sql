-- Không khử trùng lặp ở đây: nếu khử, lỗi nạp trùng sẽ bị che mất.
select
    load_id,
    row_num,
    {{ safe_cast('customer_id', 'bigint') }} as customer_id,
    {{ text_field('full_name') }} as full_name,
    {{ text_field('city') }} as city,
    {{ safe_cast('created_at', 'timestamp') }} as created_at
from {{ source('raw', 'customers') }}
