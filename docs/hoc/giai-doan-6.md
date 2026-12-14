# Giai đoạn 6: API và trang sự cố

## Luồng xử lý

1. Web gọi `POST /api/incidents/{id}/investigations`. API tạo bản ghi `running`, trả 202 ngay, rồi chạy vòng lặp agent trong thread nền.
2. Web đọc `GET /api/investigations/{id}` để lấy các bước đã lưu trong database.
3. Người dùng duyệt bằng `PUT .../review`. Hệ thống chỉ ghi ý kiến và đổi trạng thái sự cố.

## File nên đọc

- `src/datasteward/api/main.py` và `models.py`
- `web/src/api/client.ts`: gọi API có kiểu
- `web/src/pages/IncidentDetailPage.tsx`, `web/src/components/StepTimeline.tsx`
- `tests/test_api.py`, `web/src/pages/IncidentDetailPage.test.tsx`

## Lý do thiết kế

- **202 thay vì 200.** Điều tra mất hàng chục giây; 202 nghĩa là "đã nhận, chưa xong".
- **Database là nguồn sự thật, không phải bộ nhớ của API.** Tải lại trang vẫn thấy đủ các bước.
- **API khởi động lại thì đóng các lần `running` bị bỏ dở.** Nếu không, index "chỉ một lần đang chạy" sẽ chặn sự cố đó mãi mãi.
- **Type của web sinh từ OpenAPI.** Đổi tên trường ở Python mà quên sửa web thì `tsc` báo lỗi. Có test kiểm tra file `openapi.json` không bị cũ.
- **Lỗi có một dạng duy nhất** `{"error": {"code", "message"}}`, và lỗi bất ngờ không lộ chi tiết ra ngoài.
- **Bộ lọc nằm trên URL,** nên gửi link hay tải lại trang vẫn giữ nguyên.

## Chạy thử

```powershell
uv run datasteward inject s14
```
Mở http://localhost:18080, chọn sự cố, bấm "Điều tra". Khi đổi model Pydantic, sinh lại type:

```powershell
npm --prefix web run api
```

## Câu hỏi phỏng vấn

1. **Hai người cùng bấm "Điều tra" thì sao?** Index một phần `one_running_investigation` chỉ cho một dòng `running` mỗi sự cố. Người sau nhận 409. Kiểm tra bằng `if` trong code là không đủ vì có race condition.
2. **Vì sao PUT cho review mà không phải POST?** Mỗi lần điều tra có tối đa một ý kiến, gửi lại cùng nội dung cho cùng kết quả, tức là idempotent.
3. **Nhược điểm của việc chạy nền trong chính tiến trình API?** API tắt thì việc đang chạy mất, và không chia tải được. Khi lớn hơn thì dùng hàng đợi như Celery hay chạy bằng Dagster.
4. **TanStack Query giải quyết gì so với `useEffect` và `fetch`?** Cache, trạng thái tải và lỗi, gọi lại, tránh ghi đè kết quả cũ lên mới.
5. **Vì sao tham số vào SQL dùng `%s` mà không ghép chuỗi?** Driver gửi giá trị tách khỏi câu lệnh nên không có SQL injection. Phần được ghép trong `list_incidents` là chuỗi cố định trong code.
