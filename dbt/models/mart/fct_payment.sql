-- Grain: một lần thanh toán.
{{ config(
    materialized='incremental',
    incremental_strategy='append',
    pre_hook='{{ delete_build_range() }}',
    indexes=[{'columns': ['business_date']}]
) }}
select
    payments.payment_id,
    payments.order_id,
    payments.paid_at,
    payments.paid_at::date as paid_date,
    payments.payment_method,
    payments.amount,
    loads.business_date
from {{ ref('stg_payments') }} as payments
inner join {{ source('ops', 'load_history') }} as loads using (load_id)
where {{ in_build_range('loads.business_date') }}
