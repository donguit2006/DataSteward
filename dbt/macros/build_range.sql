{#-
  Build theo khoảng ngày. Hai bảng fact giữ cột business_date (ngày của file). Khi truyền biến
  start_date và end_date, chúng chỉ xóa rồi tính lại các ngày đó; --full-refresh thì tính lại hết.

  Mỗi ngày của fact chỉ phụ thuộc file của chính ngày đó, nên thay một ngày cho kết quả giống hệt
  build lại toàn bộ. Bảng dùng lịch sử khách và sản phẩm thì một ngày sửa ảnh hưởng cả các ngày sau:
  onward=true tính từ start_date trở đi.
-#}
{% macro in_build_range(column='business_date', onward=false) -%}
    {%- if is_incremental() and onward -%}
        {{ column }} >= {{ build_start() }}
    {%- elif is_incremental() -%}
        {{ column }} between {{ build_range() }}
    {%- else -%}
        true
    {%- endif -%}
{%- endmacro %}

{#- Dùng làm pre_hook: dbt chạy nó trong cùng transaction với lệnh insert phía sau. -#}
{% macro delete_build_range(onward=false) -%}
    {%- if is_incremental() -%}
        delete from {{ this }} where {{ in_build_range(onward=onward) }}
    {%- endif -%}
{%- endmacro %}

{% macro build_start() -%}
    {%- if not var('start_date', none) or not var('end_date', none) -%}
        {{ exceptions.raise_compiler_error('Cần biến start_date và end_date, hoặc --full-refresh') }}
    {%- endif -%}
    '{{ var("start_date") }}'::date
{%- endmacro %}

{% macro build_range() -%}
    {{ build_start() }} and '{{ var("end_date") }}'::date
{%- endmacro %}

{#-
  Ghi đè macro có sẵn của dbt, nơi mọi data test lấy bảng cần kiểm tra. Build vài ngày thì chỉ kiểm
  tra dòng của các ngày đó. Dimension và bảng tổng hợp nhỏ và được build lại hết nên kiểm tra hết.
-#}
{% macro get_where_subquery(relation) -%}
    {%- if not var('start_date', none) -%}
        {% do return(relation) %}
    {%- elif relation.schema == 'staging' -%}
        {% do return(
            '(select * from ' ~ relation ~ ' where load_id in (select load_id from ops.load_history'
            ~ ' where business_date between ' ~ build_range() ~ ')) as built_days'
        ) %}
    {%- elif relation.identifier.startswith('fct_') -%}
        {% do return(
            '(select * from ' ~ relation ~ ' where business_date between ' ~ build_range()
            ~ ') as built_days'
        ) %}
    {%- else -%}
        {% do return(relation) %}
    {%- endif -%}
{%- endmacro %}
