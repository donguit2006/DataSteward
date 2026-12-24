-- Grain: một dòng hàng trong một đơn.
-- Left join để dòng hàng không có đơn tương ứng vẫn hiện ra (order_date là NULL).
-- Đơn và dòng hàng của nó luôn đến cùng ngày, nên chỉ nối trong cùng business_date.
{{ config(
    materialized='incremental',
    incremental_strategy='append',
    pre_hook='{{ delete_build_range() }}',
    indexes=[{'columns': ['business_date']}]
) }}
with items as (
    select stg.*, loads.business_date
    from {{ ref('stg_order_items') }} as stg
    inner join {{ source('ops', 'load_history') }} as loads using (load_id)
    where {{ in_build_range('loads.business_date') }}
),

orders as (
    select stg.*, loads.business_date
    from {{ ref('stg_orders') }} as stg
    inner join {{ source('ops', 'load_history') }} as loads using (load_id)
    where {{ in_build_range('loads.business_date') }}
)

select
    items.order_id,
    items.line_no,
    items.product_id,
    orders.customer_id,
    orders.order_date,
    orders.status,
    items.quantity,
    items.unit_price,
    items.quantity * items.unit_price as line_amount,
    items.business_date
from items
left join orders on orders.order_id = items.order_id and orders.business_date = items.business_date
