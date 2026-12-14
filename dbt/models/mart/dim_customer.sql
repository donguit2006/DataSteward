-- Dimension cần khóa duy nhất: nếu một khách xuất hiện ở nhiều lần nạp thì lấy lần mới nhất.
select distinct on (customer_id)
    customer_id,
    full_name,
    city,
    created_at
from {{ ref('stg_customers') }}
where customer_id is not null
order by customer_id, load_id desc, row_num desc
