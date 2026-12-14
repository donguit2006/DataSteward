-- Grain: một dòng hàng trong một đơn.
-- Left join để dòng hàng không có đơn tương ứng vẫn hiện ra (order_date là NULL).
select
    items.order_id,
    items.line_no,
    items.product_id,
    orders.customer_id,
    orders.order_date,
    orders.status,
    items.quantity,
    items.unit_price,
    items.quantity * items.unit_price as line_amount
from {{ ref('stg_order_items') }} as items
left join {{ ref('stg_orders') }} as orders on orders.order_id = items.order_id
