{#- Mặc định dbt ghép thành "staging_mart". Ở đây dùng đúng tên schema đã khai báo. -#}
{% macro generate_schema_name(custom_schema_name, node) -%}
    {{ custom_schema_name or target.schema }}
{%- endmacro %}
