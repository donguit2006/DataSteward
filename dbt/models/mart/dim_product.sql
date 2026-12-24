-- Chọn bản ghi giống dim_customer.
select distinct on (product_id)
    product_id,
    product_name,
    category,
    unit_price
from {{ ref('stg_products') }}
inner join {{ source('ops', 'load_history') }} using (load_id)
where product_id is not null
order by product_id, business_date desc, load_id desc, row_num desc
