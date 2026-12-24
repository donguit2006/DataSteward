# Giai đoạn 2: model dbt

## Luồng xử lý

`raw.*` (JSONB) → `staging.stg_*` (view, ép kiểu an toàn) → `mart.dim_*`, `fct_*` (bảng) → `mart.agg_daily_revenue`.

`dbt build` chạy model và test theo đúng thứ tự phụ thuộc mà `ref()` và `source()` khai báo. Sau khi chạy, `dbt/target/manifest.json` chứa toàn bộ đồ thị, dùng lại cho lineage ở giai đoạn 4 và 7.

## File nên đọc

- `dbt/macros/safe_cast.sql`: ép kiểu không gây lỗi
- `dbt/models/staging/stg_orders.sql`, `dbt/models/mart/fct_order_line.sql`, `agg_daily_revenue.sql`
- `dbt/macros/generate_schema_name.sql`
- `src/datasteward/dbt_runner.py`

## Lý do thiết kế

- **Staging là view:** luôn phản ánh `raw` hiện tại, không tốn chỗ. Mart là bảng vì được đọc nhiều và có join.
- **Staging không khử trùng lặp.** Dimension thì có, vì khóa dimension phải duy nhất.
- **`fct_order_line` dùng left join:** đơn bị thiếu thì dòng hàng vẫn còn, `order_date` là NULL. Inner join sẽ âm thầm làm mất doanh thu.
- **Doanh thu tính từ hai nguồn** (dòng hàng và thanh toán). Hai số lệch nhau là dấu hiệu dữ liệu có vấn đề.
- **dbt test để mức `warn`.** Nếu để `error`, dữ liệu lỗi sẽ làm dbt bỏ qua các model phía sau, mà ta lại cần chúng để điều tra.

## Chạy thử

```powershell
uv run datasteward transform
```

## Câu hỏi phỏng vấn

1. **Grain của bảng fact là gì, vì sao phải xác định trước?** Là ý nghĩa của một dòng. `fct_order_line` là một dòng hàng. Sai grain dẫn tới cộng trùng khi join.
2. **`ref()` hơn viết thẳng tên bảng ở điểm nào?** dbt biết phụ thuộc để sắp thứ tự, vẽ lineage, và đổi schema theo môi trường.
3. **Nạp trùng `orders` vì sao làm doanh thu gấp đôi?** Join `order_items` với hai bản của cùng đơn nhân đôi số dòng (fan-out). Test `test_duplicate_load_is_visible_in_mart` chứng minh.
4. **Vì sao cần cả regex lẫn `pg_input_is_valid`?** PostgreSQL chấp nhận `'now'` là ngày và `'NaN'` là số. Regex chặn chúng, còn `pg_input_is_valid` chặn giá trị đúng dạng nhưng sai như `2026-02-30`.
5. **Khi nào chuyển sang incremental model?** Khi build lại toàn bộ quá lâu. Đổi lại phải xử lý dữ liệu đến muộn và sửa dữ liệu cũ. Hai bảng fact sau này đã chuyển sang build theo ngày, xem [giai-doan-13.md](giai-doan-13.md).
