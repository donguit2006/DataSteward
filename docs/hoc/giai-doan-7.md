# Giai đoạn 7: xem agent chạy trực tiếp và lineage

## Luồng xử lý

1. Trang sự cố tải lần điều tra bằng GET. Nếu còn `running`, nó mở `EventSource` tới `/events`.
2. API hỏi database mỗi 0,5 giây, gửi bước mới dưới dạng sự kiện `step`, cuối cùng là `done` hoặc `failed`.
3. Web thêm bước vào cache theo `step_no`. Nhận `done` thì đóng kết nối và tải lại bản đầy đủ có kết luận.
4. Trang lineage đọc quan hệ giữa các bảng từ manifest của dbt, rồi ghép với các luật không đạt của lần kiểm tra mới nhất.

## File nên đọc

- `_event_stream` và `_new_steps` trong `src/datasteward/api/main.py`
- `web/src/api/useInvestigation.ts`
- `web/src/lib/layout.ts`, `web/src/pages/LineagePage.tsx`
- `tests/test_api_events.py`

## Lý do thiết kế

- **SSE thay vì WebSocket.** Dữ liệu chỉ đi một chiều. SSE là HTTP thường, trình duyệt tự kết nối lại.
- **Hỏi database định kỳ thay vì hàng đợi trong bộ nhớ.** Thấy được cả lần chạy bằng CLI, và API khởi động lại vẫn phát tiếp được. Cái giá là trễ tối đa 0,5 giây và thêm truy vấn.
- **`id:` của sự kiện là `step_no`.** Khi nối lại, trình duyệt gửi `Last-Event-ID`, server phát tiếp từ đó.
- **Đọc trạng thái trước, đọc bước sau.** Làm ngược lại thì agent có thể ghi bước cuối rồi chuyển sang `done` ở giữa hai câu truy vấn, và bước đó bị mất.
- **Generator bất đồng bộ, truy vấn trong thread pool.** Mỗi người xem không chiếm giữ một thread suốt lúc chờ.
- **Tắt đệm ở nginx** (`proxy_buffering off`). Nếu không, các bước sẽ đến cùng lúc khi kết nối đóng.

## Chạy thử

Đặt `LLM_PROVIDER=scripted` trong `.env` để xem giao diện khi chưa có API key, rồi:

```powershell
docker compose up -d
```

```powershell
uv run datasteward inject s14
```
Mở sự cố và bấm "Điều tra". Các bước hiện ra cách nhau khoảng một giây. Tải lại trang giữa chừng vẫn đủ bước.

## Câu hỏi phỏng vấn

1. **SSE khác WebSocket và polling thế nào?** Polling gọi lại nhiều lần; SSE giữ một kết nối, server đẩy một chiều; WebSocket hai chiều và là giao thức riêng.
2. **Mất mạng giữa chừng thì sao?** Trình duyệt nối lại kèm `Last-Event-ID`. Nếu server trả lỗi hẳn, `EventSource` dừng và web chuyển sang hỏi mỗi 2 giây.
3. **100 người cùng xem thì sao?** Mỗi người tạo 2 truy vấn mỗi 0,5 giây. Khi đó nên dùng `LISTEN/NOTIFY` của PostgreSQL hoặc gom về một vòng hỏi chung.
4. **Lineage giúp gì khi có sự cố?** Đi ngược từ bảng báo lỗi về nguồn để khoanh vùng, đi xuôi để biết báo cáo nào bị ảnh hưởng.
5. **Vì sao lấy lineage từ manifest của dbt?** dbt đã biết quan hệ qua `ref()` và `source()`. Viết tay sẽ lệch khỏi code.
