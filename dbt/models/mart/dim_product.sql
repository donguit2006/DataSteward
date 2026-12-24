-- Thông tin hiện tại của mỗi sản phẩm, một dòng một sản phẩm.
select
    product_id,
    product_name,
    category,
    unit_price
from {{ ref('dim_product_history') }}
where is_current
