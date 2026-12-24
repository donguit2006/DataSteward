-- Mỗi dòng là một phiên bản của sản phẩm. Cách tính giống dim_customer_history.
with daily as (
    select distinct on (product_id, business_date)
        product_id,
        product_name,
        category,
        unit_price,
        business_date
    from {{ ref('stg_products') }}
    inner join {{ source('ops', 'load_history') }} using (load_id)
    where product_id is not null
    order by product_id, business_date, load_id desc, row_num desc
),

compared as (
    select
        *,
        lag(product_id) over by_day is null
        or lag(product_name) over by_day is distinct from product_name
        or lag(category) over by_day is distinct from category
        or lag(unit_price) over by_day is distinct from unit_price as is_new_version
    from daily
    window by_day as (partition by product_id order by business_date)
)

select
    product_id,
    product_name,
    category,
    unit_price,
    business_date as valid_from,
    lead(business_date) over by_day as valid_to,
    lead(business_date) over by_day is null as is_current
from compared
where is_new_version
window by_day as (partition by product_id order by business_date)
