-- Thông tin hiện tại của mỗi khách, một dòng một khách.
select
    customer_id,
    full_name,
    city,
    created_at
from {{ ref('dim_customer_history') }}
where is_current
