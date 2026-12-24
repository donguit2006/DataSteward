-- Dimension cần khóa duy nhất: nếu một khách có trong file của nhiều ngày thì lấy ngày mới nhất.
-- Không xếp theo load_id trước: nạp lại một ngày cũ sẽ có load_id lớn nhất.
select distinct on (customer_id)
    customer_id,
    full_name,
    city,
    created_at
from {{ ref('stg_customers') }}
inner join {{ source('ops', 'load_history') }} using (load_id)
where customer_id is not null
order by customer_id, business_date desc, load_id desc, row_num desc
