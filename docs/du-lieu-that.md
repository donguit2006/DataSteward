# Chạy với dữ liệu bán hàng thật

Mặc định dự án dùng dữ liệu tự sinh. Tài liệu này hướng dẫn chạy với **Brazilian E-Commerce Public Dataset by Olist**: khoảng 100 nghìn đơn hàng thật đã ẩn danh, từ 2016 đến 2018.

> **Trạng thái:** bộ nhập đã có test bằng vài đơn tự soạn đúng dạng file gốc. **Chưa chạy với bộ dữ liệu đầy đủ.**

## 1. Tải dữ liệu

Tải ở [trang Kaggle của Olist](https://www.kaggle.com/datasets/olistbr/brazilian-ecommerce) (cần tài khoản Kaggle) rồi giải nén vào `data/olist`. Thư mục này không bị đưa lên GitHub.

Giấy phép CC BY-NC-SA 4.0: phải ghi nguồn và không dùng cho mục đích thương mại.

Cần sáu file: `olist_customers_dataset.csv`, `olist_orders_dataset.csv`, `olist_order_items_dataset.csv`, `olist_order_payments_dataset.csv`, `olist_products_dataset.csv`, `product_category_name_translation.csv`.

## 2. Dùng một database riêng

Mã khách và mã sản phẩm của hai bộ dữ liệu đều đánh số từ 1, nạp chung sẽ lẫn vào nhau. Tạo một bản riêng, không đụng tới dữ liệu đang có:

```powershell
$env:POSTGRES_PORT = "15433"
```
```powershell
docker compose -p datasteward-olist up -d --wait postgres
```
```powershell
$env:DATABASE_URL = "postgresql://datasteward:<mật khẩu trong .env>@127.0.0.1:15433/datasteward"
```
```powershell
$env:AGENT_DATABASE_URL = "postgresql://datasteward_agent:<mật khẩu agent trong .env>@127.0.0.1:15433/datasteward"
```
```powershell
$env:SOURCE_DIR = "data/source-olist"
```
```powershell
$env:INCOMING_DIR = "data/incoming-olist"
```
```powershell
$env:ARCHIVE_DIR = "data/archive-olist"
```

Các biến này chỉ có hiệu lực trong cửa sổ PowerShell đang mở.

## 3. Chia file theo ngày và chạy pipeline

```powershell
uv run datasteward import-olist data/olist --start 2018-01-01 --days 60
```
```powershell
uv run datasteward backfill --start 2018-01-01 --days 60
```

Xem trên web: chạy API rồi mở trang ở một cửa sổ khác. Cửa sổ chạy API phải là cửa sổ đã đặt các biến ở bước 2.

```powershell
uv run uvicorn datasteward.api.main:app --port 18000
```
```powershell
npm --prefix web run dev
```

Nếu hệ thống chính đang bật thì cổng 18000 đã có người dùng. Tắt nó trước bằng `docker compose stop api`.

## Đã quy đổi những gì

- **Mã:** chuỗi 32 ký tự thành số thứ tự, theo lần xuất hiện đầu tiên trong khoảng đã chọn.
- **Tên khách:** bộ dữ liệu không có, nên ghi "Khách 1", "Khách 2"…
- **Tiền:** nhân 6.000 VND cho một real. Đây là số cố định cho dễ đọc, không phải tỷ giá từng ngày. Đổi bằng `--rate`.
- **Phí vận chuyển:** thành một dòng hàng riêng, vì tiền khách trả đã gồm phí này.
- **Đơn hủy** (`canceled`, `unavailable`)**:** bỏ thanh toán, coi như đã hoàn tiền. Mọi trạng thái khác tính là hoàn thành, kể cả đơn đang giao.

## Đọc kết quả thế nào

Dữ liệu thật dao động mạnh hơn dữ liệu sinh ra, nên có thể có nhiều cảnh báo ở những ngày kinh doanh bình thường. Đó là điều cần tìm hiểu, không phải lỗi của bộ nhập. Muốn nới ngưỡng thì sửa `src/datasteward/checks/rules.toml`, và ghi lại lý do.
