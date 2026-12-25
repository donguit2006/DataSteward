# Phần bổ sung: cảnh báo và CI

## Vấn đề

1. Sự cố chỉ hiện trên web. Không mở web thì không biết dữ liệu hôm nay sai.
2. Test chỉ chạy khi có người nhớ chạy, trên đúng một máy Windows.

## Luồng xử lý

**Cảnh báo:**

1. `run_checks` ghi kết quả, mở sự cố, và đánh dấu `alerts_changed` nếu sự cố mới hoặc cảnh báo khác lần trước.
2. Dagster hoặc CLI commit xong rồi gọi `send_alerts` với mọi ngày của lần chạy.
3. `send_alerts` gộp các sự cố mới thành một tin, gửi tới webhook, thử lại khi lỗi tạm thời.
4. Vẫn không gửi được thì ghi log. Pipeline vẫn thành công.

Chính pipeline hỏng thì không có sự cố nào để báo. Phần đó, và thư báo tới từng người, nằm ở `giai-doan-23.md`.

**CI** (`.github/workflows/ci.yml`), khi đẩy lên `main` hoặc mở pull request:

- `python`: năm máy song song, mỗi máy bật PostgreSQL bằng `docker-compose.yml` rồi chạy một phần test.
- `lint`: ruff kiểm tra lỗi và định dạng.
- `web`: lint, test, build, rồi sinh lại kiểu dữ liệu từ API và so với bản đã commit.

## File nên đọc

- `src/datasteward/checks/alert.py`
- `src/datasteward/checks/runner.py`: `_record_incident`, chỗ tính `changed`
- `tests/test_alert.py`
- `.github/workflows/ci.yml`

## Lý do thiết kế

- **Báo khi có thay đổi, không báo theo lịch.** Tin lặp lại mỗi ngày cho cùng một lỗi làm người nhận quen tay bỏ qua.
- **Dữ liệu sai và pipeline hỏng là hai chuyện.** Dữ liệu sai thì run vẫn thành công và có sự cố. Gửi tin hỏng cũng không được biến run thành thất bại, vì dữ liệu đã nạp và kiểm tra xong.
- **CI dùng đúng file cấu hình của môi trường thật.** Sai file SQL khởi tạo hay quyền của user agent thì CI đỏ, dù code Python không đổi.

## Chạy thử

Đặt `ALERT_WEBHOOK_URL` trong `.env` rồi gửi tin thử:

```powershell
uv run datasteward test-alert
```

CI chỉ chạy sau khi code có trên GitHub. Kết quả ở tab Actions của repository.

## Câu hỏi phỏng vấn

1. **Vì sao phải gửi tin sau khi commit?** Gửi tin là việc không hoàn tác được. Gửi trước mà transaction hỏng thì người nhận mở một sự cố không tồn tại. Đổi lại, nếu tiến trình chết ngay sau commit thì mất tin.
2. **Làm sao để không bao giờ mất tin?** Ghi tin cần gửi vào một bảng trong cùng transaction với sự cố, rồi một tiến trình khác đọc bảng đó và gửi đến khi thành công. Cách này gọi là outbox. Đổi lại có thể gửi trùng, và phải vận hành thêm một tiến trình.
3. **Lỗi nào nên thử lại, lỗi nào không?** Lỗi mạng, 429 và 5xx thường tự hết nên thử lại, có khoảng nghỉ tăng dần. 403 hay 404 nghĩa là sai địa chỉ hoặc thiếu quyền, thử lại chỉ tốn thời gian.
4. **Vì sao địa chỉ webhook phải giữ kín?** Nó chứa luôn mã xác thực: ai có địa chỉ là gửi tin vào kênh được. Vì vậy nó nằm trong `.env`, và thông báo lỗi chỉ ghi loại lỗi chứ không ghi địa chỉ.
5. **CI khác gì với tự chạy test trên máy?** CI bắt đầu từ bản sạch, nên lộ ra file quên commit, thư viện cài tay, hay khác biệt Windows và Linux. Nó cũng chạy cho mọi thay đổi, không phụ thuộc trí nhớ của ai.
