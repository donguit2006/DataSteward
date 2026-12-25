# Database

DDL đầy đủ nằm ở `sql/001_init.sql`, phần tài khoản ở `sql/002_auth.sql`, nhật ký lần chạy ở `sql/003_pipeline.sql`. File này giải thích và mô tả dữ liệu nghiệp vụ.

## Các schema

| Schema | Nội dung | Ai ghi | Agent đọc |
| --- | --- | --- | --- |
| `raw` | dòng gốc dạng JSONB | ingestion | có |
| `staging` | đã ép kiểu, đổi tên | dbt | có |
| `mart` | fact và dimension | dbt | có |
| `ops` | nhật ký nạp và lần chạy, sự cố, log agent | pipeline, API, agent loop | chỉ `load_history`, `schema_snapshot`, `check_result` |
| `eval` | đáp án, kết quả | evaluation | không |
| `auth` | tài khoản, phiên đăng nhập, mã gửi qua email | API | không |

Vòng lặp agent ghi log bằng kết nối của ứng dụng. Chỉ các công cụ truy vấn dùng kết nối chỉ đọc.

## Kết luận và đáp án

`ops.investigation.root_cause_type` nhận bảy giá trị: năm loại lỗi, và hai giá trị không kèm bảng:

- `not_an_error`: đã kiểm tra, dữ liệu đúng, số liệu lạ vì kinh doanh thật.
- `inconclusive`: chưa đủ bằng chứng để nói gì.

`eval.scenario.suite` là `main` hoặc `hard`. `root_cause_table` là NULL khi đáp án là `not_an_error`.

`eval.result` có một dòng cho mỗi lần chạy: khóa là `(run_id, scenario_id, attempt)`.

## Trạng thái lần nạp và sự cố

`ops.load_history.status`: `success` là lần nạp đang có dòng trong `raw`. `replaced` là lần nạp từng thành công nhưng đã bị thay, không còn dòng nào trong `raw`; nhật ký và `schema_snapshot` của nó vẫn giữ. `skipped` và `failed` chưa từng ghi vào `raw`.

`ops.load_history.error` là lý do file không dùng được: không tìm thấy, đọc không ra bảng, hoặc nội dung giống hệt file của ngày khác. File đã nạp rồi nên bỏ qua thì `error` là NULL.

```mermaid
stateDiagram-v2
  [*] --> open: có luật không đạt
  open --> investigating: bấm Điều tra
  investigating --> awaiting_review: có kết luận
  investigating --> open: điều tra thất bại
  awaiting_review --> confirmed: xác nhận
  awaiting_review --> rejected: bác bỏ
  rejected --> investigating: điều tra lại
  confirmed --> resolved: sửa dữ liệu, mọi luật đạt
  resolved --> open: lỗi quay lại
```

Sơ đồ chỉ vẽ đường chính. Mọi trạng thái đều chuyển sang `resolved` khi kiểm tra lại đạt hết, và về `open` khi cảnh báo khác lần kiểm tra trước (trừ lúc đang điều tra). `resolution_note` là lý do người dùng tự đóng, NULL nếu bước kiểm tra tự đóng.

## ERD phần ops

```mermaid
erDiagram
  load_history ||--o{ schema_snapshot : has
  incident ||--o{ incident_check : groups
  check_result ||--o{ incident_check : in
  incident ||--o{ investigation : has
  investigation ||--o{ agent_step : logs
  investigation ||--o| review : gets
```

## Nhật ký lần chạy

```mermaid
erDiagram
  pipeline_run ||--o{ pipeline_step : "có từ một tới ba bước"
  pipeline_run |o--o{ load_history : "đã nạp các file"
  account |o--o{ pipeline_run : "bấm chạy trên web"
```

- **`ops.pipeline_run`:** mỗi lần chạy một dòng: xử lý từ ngày nào tới ngày nào, bắt đầu từ đâu (`schedule`, `dagster`, `command`, `web`), gồm những bước nào, đang chạy, xong hay hỏng.
- **`ops.pipeline_step`:** mỗi bước một dòng: `ingest`, `transform`, `check`. `details` là các con số của bước đó, `error` là lý do khi hỏng. Bước chưa chạy tới thì chưa có dòng.
- **Dữ liệu sai không làm lần chạy hỏng.** Có luật không đạt thì lần chạy vẫn là `done`, và có sự cố. `failed` nghĩa là chính pipeline bị lỗi, ví dụ dbt báo sai SQL.
- **`load_history.dagster_run_id`** giữ mã của lần chạy đã nạp file đó, kể cả khi không chạy từ Dagster. Không đặt khóa ngoại, vì các file nạp từ trước khi có nhật ký mang mã không nằm trong `pipeline_run`. Lệnh `ingest` nạp file mà không tạo lần chạy, nên để NULL.

## Tài khoản

```mermaid
erDiagram
  account ||--o{ session : "đăng nhập từ"
  account |o--o{ investigation : "bấm điều tra"
  account |o--o{ review : "duyệt"
  account |o--o{ incident : "tự đóng"
  email_code
  attempt
```

- **`auth.account`:** mỗi người một dòng. `password_hash` là NULL nếu chỉ vào bằng Google, `google_id` là NULL nếu chỉ dùng mật khẩu. Không được thiếu cả hai. `alert_email` là có muốn nhận thư báo sự cố không, mặc định là không.
- **`auth.session`:** mỗi thiết bị đang đăng nhập một dòng. Cookie giữ một chuỗi ngẫu nhiên, bảng này chỉ giữ mã băm của chuỗi đó.
- **`auth.email_code`:** mỗi lần xin mã một dòng. Thông tin đăng ký nằm chờ ở cột `signup` cho tới khi gõ đúng mã, nên chưa xác nhận thì chưa có tài khoản nào.
- **`auth.attempt`:** nhật ký để đếm số lần gõ sai mật khẩu và số thư đã gửi. Dòng cũ hơn một ngày bị xóa.
- **`started_by`, `reviewed_by`, `resolved_by`** trong `ops` cho biết ai đã làm. NULL khi chạy bằng lệnh, hoặc khi người đó đã xóa tài khoản (`ON DELETE SET NULL`).

## Dữ liệu nguồn (cột trong CSV)

| File | Cột |
| --- | --- |
| customers | `customer_id, full_name, city, created_at` |
| products | `product_id, name, category, unit_price` |
| orders | `order_id, customer_id, order_date, status, total_amount` |
| order_items | `order_id, line_no, product_id, quantity, unit_price` |
| payments | `payment_id, order_id, paid_at, method, amount` |

- Tiền tệ là VND, số nguyên.
- Mỗi ngày, `customers` và `products` chứa bản ghi mới và bản ghi vừa đổi (khách chuyển thành phố, sản phẩm đổi giá); ba file còn lại chứa giao dịch trong ngày.
- Lịch sử nền: 14 ngày, khoảng 200–300 đơn mỗi ngày.

## Model dbt

- `staging`: `stg_customers`, `stg_products`, `stg_orders`, `stg_order_items`, `stg_payments`. Giữ cột `load_id` để truy vết. Ép kiểu bằng macro an toàn.
- `mart`: `dim_customer`, `dim_product`, `dim_date`, `fct_order_line` (grain: một dòng hàng), `fct_payment`, `agg_daily_revenue`.
- Lịch sử (SCD loại 2): `dim_customer_history` và `dim_product_history`, mỗi phiên bản một dòng, có hiệu lực từ `valid_from` tới trước `valid_to`. `dim_customer` và `dim_product` là các dòng đang hiệu lực.
- `agg_daily_sales`: doanh thu theo ngày, thành phố và nhóm hàng, lấy theo thông tin **lúc mua**.
- Hai bảng fact có cột `business_date` (ngày của file) và build được theo khoảng ngày: xóa các ngày đó rồi chèn lại, trong một transaction. `agg_daily_sales` thì tính lại từ ngày bắt đầu trở đi, vì sửa thông tin khách ở một ngày ảnh hưởng cả các ngày sau. Các bảng mart còn lại nhỏ nên luôn build lại hết.

## Luật kiểm tra

| Tên | Bảng | Điều kiện đạt |
| --- | --- | --- |
| `file_loaded` | các bảng raw | file gửi gần nhất trong ngày nạp được, hoặc đã nạp rồi |
| `unique_order_id` | stg_orders | không trùng `order_id` |
| `not_null_keys` | các bảng staging | khóa và số tiền không NULL |
| `fk_order_customer` | stg_orders | mọi `customer_id` tồn tại |
| `row_count_daily` | orders, order_items, payments | lệch không quá 40% so với trung vị 7 ngày trước |
| `avg_amount_daily` | stg_orders | trung bình trong khoảng 0,2–5 lần trung vị 7 ngày trước |
| `schema_match` | các bảng raw | cột và kiểu giống lần nạp trước |

Ngưỡng đặt trong file cấu hình, không viết cứng trong code.

## Database tạo từ trước

PostgreSQL chỉ chạy các file trong `sql/` khi database còn trống. Database đang có dữ liệu thì chạy thêm từng file còn thiếu, mỗi file một lần, theo thứ tự. Các file này chỉ thêm bảng và cột mới, không sửa dòng nào. Sao lưu trước cho chắc.

Tài khoản và đăng nhập:

```powershell
docker compose cp sql/002_auth.sql postgres:/tmp/002_auth.sql
```
```powershell
docker compose exec postgres sh -c "psql -v ON_ERROR_STOP=1 -U datasteward -d datasteward -f /tmp/002_auth.sql"
```

Nhật ký lần chạy và thư báo sự cố:

```powershell
docker compose cp sql/003_pipeline.sql postgres:/tmp/003_pipeline.sql
```
```powershell
docker compose exec postgres sh -c "psql -v ON_ERROR_STOP=1 -U datasteward -d datasteward -f /tmp/003_pipeline.sql"
```

Chạy nhầm lần thứ hai thì lệnh báo bảng đã có rồi dừng, không đổi gì.

Còn hai việc tùy trường hợp:

- **Chạy thẳng trên máy, không qua Docker:** chạy `uv run datasteward transform` một lần, để trang Các bảng có mô tả của từng cột.
- **Dữ liệu demo tạo bằng bản cũ:** chưa có `data/source` nên phần Sửa dữ liệu không có gì để so. Chạy lại `datasteward demo --yes` thì có, nhưng lệnh này xóa dữ liệu và sự cố đang có.

## Lưu ý khi cấu hình dbt

Ghi đè macro `generate_schema_name` để model nằm đúng schema `staging` và `mart`, và chạy dbt bằng cùng user đã chạy `001_init.sql` để quyền đọc mặc định có hiệu lực.
