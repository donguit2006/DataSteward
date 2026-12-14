-- Không khử trùng lặp ở đây: nếu khử, lỗi nạp trùng sẽ bị che mất.
select
    load_id,
    row_num,
    {{ safe_cast('product_id', 'bigint') }} as product_id,
    {{ text_field('name') }} as product_name,
    {{ text_field('category') }} as category,
    {{ safe_cast('unit_price', 'numeric') }} as unit_price
from {{ source('raw', 'products') }}
