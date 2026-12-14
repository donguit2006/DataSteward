{#-
  Lấy một trường trong JSONB và ép kiểu. Giá trị sai thành NULL thay vì làm câu lệnh lỗi.
  Regex chặn các giá trị PostgreSQL chấp nhận nhưng không phải dữ liệu thật ('now', 'NaN', '0x1F').
  pg_input_is_valid chặn phần còn lại (2026-02-30, số quá lớn).
-#}
{% macro safe_cast(field, type) -%}
    {%- set patterns = {
        'bigint': '^-?[0-9]+$',
        'numeric': '^-?[0-9]+(\.[0-9]+)?$',
        'date': '^[0-9]{4}-[0-9]{2}-[0-9]{2}$',
        'timestamp': '^[0-9]{4}-[0-9]{2}-[0-9]{2} [0-9]{2}:[0-9]{2}:[0-9]{2}$'
    } -%}
    {%- set value = "data ->> '" ~ field ~ "'" -%}
    case
        when {{ value }} ~ '{{ patterns[type] }}' and pg_input_is_valid({{ value }}, '{{ type }}')
        then ({{ value }})::{{ type }}
    end
{%- endmacro %}

{% macro text_field(field) -%}
    nullif(data ->> '{{ field }}', '')
{%- endmacro %}
