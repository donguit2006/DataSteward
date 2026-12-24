# Yêu cầu và use case

## Mục tiêu

Khi số liệu sai, giúp data engineer tìm ra nguyên nhân: loại lỗi, bảng gốc, bằng chứng và cách sửa. Nếu số liệu lạ nhưng dữ liệu đúng (ví dụ khuyến mãi) thì phải nói được là không phải lỗi.

## Tác nhân

| Tác nhân | Vai trò |
| --- | --- |
| Data Engineer (DE) | vận hành pipeline, xử lý sự cố, chạy đánh giá |
| Data Analyst (DA) | xem dữ liệu hôm nay có tin được không |
| Scheduler | Dagster, chạy pipeline theo ngày |

MVP không có đăng nhập. Web chạy local hoặc ở chế độ phát lại (chỉ đọc).

```mermaid
flowchart LR
  DE((DE)) --> UC3 & UC5 & UC6 & UC7 & UC8 & UC9 & UC10
  DA((DA)) --> UC4 & UC5
  S((Scheduler)) --> UC1 & UC2
  UC1[UC1 Nạp dữ liệu]
  UC2[UC2 Biến đổi và kiểm tra]
  UC3[UC3 Cấy lỗi]
  UC4[UC4 Xem tổng quan]
  UC5[UC5 Xem sự cố]
  UC6[UC6 Điều tra bằng agent]
  UC7[UC7 Theo dõi điều tra]
  UC8[UC8 Duyệt kết luận]
  UC9[UC9 Xem lineage]
  UC10[UC10 Đánh giá]
```

## Đặc tả

### UC1. Nạp dữ liệu
- **Đầu vào:** `data/incoming/YYYY-MM-DD/{customers,products,orders,order_items,payments}.csv`
- **Luồng chính:** tính checksum, ghi `ops.load_history`, nạp vào `raw`, chụp `ops.schema_snapshot`.
- **Ngoại lệ:** checksum đã nạp thì bỏ qua và ghi trạng thái `skipped`. File có cột lạ hoặc thiếu cột vẫn nạp được. File hỏng thì trạng thái `failed`.
- **Chấp nhận:** nạp cùng một file hai lần (không `--force`) không tăng số dòng.

### UC2. Biến đổi và kiểm tra
- **Luồng chính:** dbt build staging và mart, chạy các luật kiểm tra, ghi `ops.check_result`. Luật không đạt thì tạo `ops.incident`.
- **Quy tắc:** các cảnh báo cùng `business_date` gộp vào một sự cố. Chạy lại không tạo sự cố trùng.
- **Chấp nhận:** dữ liệu sạch thì không có sự cố nào.

### UC3. Cấy lỗi
- **Luồng chính:** DE chạy CLI, chọn kịch bản; hệ thống tạo file lỗi, chạy UC1 và UC2, ghi đáp án vào `eval`.
- **Chấp nhận:** cùng `seed` cho cùng dữ liệu. Tên file và log không tiết lộ loại lỗi.

### UC4. Xem tổng quan
- DA thấy trạng thái ngày mới nhất: số luật đạt và lỗi, sự cố đang mở, số dòng nạp theo ngày.

### UC5. Xem sự cố
- Danh sách lọc theo trạng thái và ngày. Chi tiết gồm luật lỗi, giá trị đo, các lần điều tra.

### UC6. Điều tra bằng agent
- **Kích hoạt:** DE bấm "Điều tra" hoặc chạy CLI.
- **Luồng chính:** theo `04-agent-va-danh-gia.md`.
- **Ngoại lệ:** quá số bước hoặc token thì kết luận `inconclusive`. Lỗi API thì lần điều tra `failed` và được chạy lại. Một sự cố chỉ có một lần điều tra đang chạy.
- **Cảnh báo giả:** dữ liệu đúng, chỉ là kinh doanh khác ngày thường, thì kết luận `not_an_error`, không nêu bảng.
- **Chấp nhận:** mọi kết luận khác `inconclusive`, kể cả `not_an_error`, phải dẫn tới ít nhất một bước có thật.

### UC7. Theo dõi điều tra
- Web hiện từng bước ngay khi có (SSE). Tải lại trang không mất bước đã chạy.

### UC8. Duyệt kết luận
- DE chọn `confirmed` hoặc `rejected`, kèm ghi chú. Hệ thống không tự sửa dữ liệu.

### UC9. Xem lineage
- Đồ thị cấp bảng từ `manifest.json` của dbt; tô màu bảng đang có luật lỗi.

### UC10. Đánh giá
- DE chạy bộ kịch bản cho bốn phương pháp: `agent`, `llm_single`, `rules`, `playbook`. Web hiện bảng so sánh.
- Hai bộ kịch bản: `main` (30 ca, mỗi ca một lỗi) và `hard` (38 ca, cùng cảnh báo nhưng khác nguyên nhân). Báo cáo riêng, không cộng chung.

## Yêu cầu phi chức năng

- `docker compose up` là chạy được trên máy mới.
- Tối đa 10 bước mỗi lần điều tra, 10 giây mỗi truy vấn, 100 dòng mỗi kết quả.
- Mọi bước của agent đều được lưu.

## Ngoài phạm vi

Streaming và CDC, tự sửa dữ liệu, phân quyền nhiều người dùng, ML phát hiện bất thường, lineage cấp cột.
