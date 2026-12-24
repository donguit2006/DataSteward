-- Mỗi dòng là một phiên bản của khách hàng, có hiệu lực từ valid_from tới trước valid_to.
-- Không dùng dbt snapshot: snapshot ghi theo lúc chạy, nên nạp bù hay sửa một ngày cũ sẽ cho lịch
-- sử sai. raw còn đủ mọi bản ghi, nên tính lại được từ đầu.
with daily as (
    -- Một ngày có nhiều bản ghi của cùng một khách thì lấy bản sau cùng.
    select distinct on (customer_id, business_date)
        customer_id,
        full_name,
        city,
        created_at,
        business_date
    from {{ ref('stg_customers') }}
    inner join {{ source('ops', 'load_history') }} using (load_id)
    where customer_id is not null
    order by customer_id, business_date, load_id desc, row_num desc
),

compared as (
    -- Nguồn gửi lại y như cũ thì không phải phiên bản mới.
    select
        *,
        lag(customer_id) over by_day is null
        or lag(full_name) over by_day is distinct from full_name
        or lag(city) over by_day is distinct from city as is_new_version
    from daily
    window by_day as (partition by customer_id order by business_date)
)

select
    customer_id,
    full_name,
    city,
    created_at,
    business_date as valid_from,
    lead(business_date) over by_day as valid_to,
    lead(business_date) over by_day is null as is_current
from compared
where is_new_version
window by_day as (partition by customer_id order by business_date)
