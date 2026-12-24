-- Doanh thu mỗi ngày theo thành phố của khách và nhóm hàng, lấy theo thông tin LÚC MUA.
-- Khách chuyển nhà hôm nay thì đơn tháng trước vẫn tính cho thành phố cũ.
-- Sửa file khách hay sản phẩm của một ngày chỉ đổi các phiên bản từ ngày đó trở đi, nên phải tính lại
-- từ ngày đầu của khoảng build tới hết, không chỉ trong khoảng.
{{ config(
    materialized='incremental',
    incremental_strategy='append',
    pre_hook='{{ delete_build_range(onward=true) }}',
    indexes=[{'columns': ['business_date']}]
) }}
select
    lines.business_date,
    lines.order_date,
    coalesce(customers.city, 'Không rõ') as city,
    coalesce(products.category, 'Không rõ') as category,
    sum(lines.quantity) as quantity,
    sum(lines.line_amount) as revenue
from {{ ref('fct_order_line') }} as lines
left join {{ ref('dim_customer_history') }} as customers
    on
        customers.customer_id = lines.customer_id
        and lines.business_date >= customers.valid_from
        and (customers.valid_to is null or lines.business_date < customers.valid_to)
left join {{ ref('dim_product_history') }} as products
    on
        products.product_id = lines.product_id
        and lines.business_date >= products.valid_from
        and (products.valid_to is null or lines.business_date < products.valid_to)
where lines.status = 'completed' and {{ in_build_range('lines.business_date', onward=true) }}
group by 1, 2, 3, 4
