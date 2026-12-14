select distinct on (product_id)
    product_id,
    product_name,
    category,
    unit_price
from {{ ref('stg_products') }}
where product_id is not null
order by product_id, load_id desc, row_num desc
