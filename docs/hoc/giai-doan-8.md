# Giai đoạn 8: tổng quan, đánh giá, bản phát lại

## Luồng xử lý

1. `GET /api/overview` lấy lần kiểm tra mới nhất của từng ngày, ghép với số dòng đã nạp.
2. Trang Đánh giá chọn cho mỗi phương pháp lượt chạy đầy đủ nhất, so theo loại lỗi và liệt kê ca sai.
3. `REPLAY_MODE=true`: mọi lệnh không phải GET trả 403. Web hỏi `/api/health` để ẩn nút ghi.
4. "Phát lại từng bước" chạy hoàn toàn ở trình duyệt, trên các bước đã lưu.

## File nên đọc

- `get_overview` và `forbid_writes_in_replay` trong `src/datasteward/api/main.py`
- `src/datasteward/evaluation/report.py`
- `src/datasteward/faults/demo.py`
- `web/src/pages/OverviewPage.tsx`, `web/src/pages/EvaluationPage.tsx`, `web/src/components/charts.tsx`

## Lý do thiết kế

- **`DISTINCT ON (business_date)`** lấy một dòng mới nhất cho mỗi ngày. Nếu cộng tất cả lần chạy, kiểm tra lại một ngày sẽ làm số luật tăng gấp đôi.
- **Mỗi bảng một biểu đồ nhỏ.** `order_items` nhiều gấp 50 lần `customers`; vẽ chung một trục thì bảng nhỏ thành đường thẳng.
- **Luật đạt màu xám, không đạt màu đỏ.** Cặp đỏ và xanh lá khó phân biệt với người mù màu.
- **Chặn ghi ở server, ẩn nút chỉ là phụ.** Ai cũng gọi được API mà không qua web.
- **Trang Đánh giá nói rõ phương pháp nào chưa chạy,** thay vì để trống hoặc hiện 0%.
- **Dữ liệu demo tách khỏi kịch bản đánh giá,** không ghi gì vào `eval`.

## Chạy thử

```powershell
uv run datasteward demo --investigate
```
Mở http://localhost:18080. Cách đưa lên mạng ở `docs/demo-online.md`.

## Câu hỏi phỏng vấn

1. **Làm sao bảo đảm bản demo công khai an toàn?** Chặn mọi phương thức ghi ở một chỗ (dependency chung của FastAPI), không đặt API key trên máy chủ, database không mở ra ngoài.
2. **`DISTINCT ON` khác `GROUP BY` thế nào?** `GROUP BY` gộp và tính tổng hợp; `DISTINCT ON` giữ nguyên dòng đầu tiên của mỗi nhóm theo `ORDER BY`. Đây là cú pháp riêng của PostgreSQL, cách chuẩn là `row_number()`.
3. **Vì sao không đặt hai đại lượng vào một biểu đồ có hai trục?** Chỗ hai đường cắt nhau phụ thuộc cách chọn tỉ lệ, dễ gây hiểu sai.
4. **So sánh hai lượt đánh giá khác số kịch bản có đúng không?** Không. Web hiện cảnh báo khi các lượt không cùng số kịch bản.
5. **Vì sao các trang có biểu đồ được tải riêng (`lazy`)?** Thư viện biểu đồ khoảng 440 KB. Người chỉ xem sự cố không phải tải nó.
