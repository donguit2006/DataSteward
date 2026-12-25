# Phần bổ sung: file không tới hoặc bị hỏng

## Vấn đề

Thử sáu tình huống trên code cũ, mỗi ngày một tình huống:

| Tình huống | Trước | Sau |
| --- | --- | --- |
| File sản phẩm không tới | có sự cố, không rõ lý do | "không tìm thấy file" |
| File sản phẩm hỏng | có sự cố, không rõ lý do | "dòng dữ liệu 1 có 1 ô, cần 2" |
| Gửi nhầm file đơn hàng hôm trước | có sự cố, không rõ lý do | "nội dung giống hệt file ngày 07/10/2026" |
| **Bản sửa của file đơn hàng bị hỏng** | **không có cảnh báo** | có sự cố, ghi rõ đang dùng bản cũ |
| File khách hàng chỉ có dòng tiêu đề | có sự cố, do đơn hàng trỏ tới khách không có | như cũ |
| File sản phẩm chỉ có dòng tiêu đề | không có cảnh báo về file sản phẩm | như cũ: ngày không có sản phẩm mới là bình thường |

## Luồng xử lý

1. `load_file` không dùng được file thì ghi một dòng `ops.load_history` với `status` và `error`. Dữ liệu đang có giữ nguyên.
2. Luật `file_loaded` lấy **lần nạp gần nhất** của từng file trong ngày. Lần đó lỗi thì không đạt, chi tiết gồm lý do và có đang dùng bản cũ không.
3. Sự cố mở ra như mọi luật khác. Agent đọc lý do qua `get_load_history`.
4. Nguồn gửi lại file đúng, chạy lại ngày đó, luật đạt và sự cố tự đóng.

## File nên đọc

- `src/datasteward/ingestion/loader.py`: `load_file`
- `src/datasteward/checks/rules.py`: `file_loaded`
- `src/datasteward/checks/runner.py`: `_alerts`
- `tests/test_checks.py`: các test có chữ `reason` và `test_broken_correction_...`

## Lý do thiết kế

- **File hỏng không xóa dữ liệu cũ, nhưng cũng không được im lặng.** Giữ bản cũ là đúng, vì có số gần đúng vẫn hơn mất trắng. Nhưng phải báo, vì nguồn gửi bản mới thường là do bản cũ sai.
- **Pipeline vẫn chạy tiếp.** Một file hỏng không cản bốn file còn lại, và run của Dagster không đỏ. Dữ liệu sai thì xử lý bằng sự cố.
- **Lý do nằm trong database, không chỉ trong log.** Log thì người vận hành đọc được, còn agent và web thì không.

## Chạy thử

Phá file đơn hàng của một ngày đã nạp, rồi chạy lại ngày đó:

```powershell
Set-Content data/incoming/2026-10-05/orders.csv "a,b`n1"
```
```powershell
uv run datasteward backfill --start 2026-10-05
```

Trang **Doanh thu** đánh dấu ngày 05/10 dù con số không đổi. Trang sự cố ghi file đó không nạp được kèm lý do, và cho biết vẫn đang dùng bản cũ. Bấm **Lấy lại file ở nguồn và chạy lại** là xong. Muốn làm bằng lệnh thì cho nguồn gửi lại file đúng:

```powershell
uv run datasteward generate --days 30
```
```powershell
uv run datasteward backfill --start 2026-10-05
```

## Câu hỏi phỏng vấn

1. **Vì sao kiểm tra "ngày này có dữ liệu không" là chưa đủ?** Vì dữ liệu có thể là bản cũ. Phải hỏi thêm: lần nhận gần nhất có dùng được không.
2. **File hỏng thì nên dừng pipeline hay chạy tiếp?** Tùy hậu quả. Ở đây chạy tiếp, vì các file còn lại vẫn có ích và ngày đó đã bị đánh dấu chưa tin được. Nếu số liệu được gửi thẳng cho khách hàng hay dùng để chuyển tiền thì nên dừng.
3. **Làm sao biết nguồn gửi nhầm file hôm trước?** So checksum với các lần nạp thành công. Giống hệt một ngày khác thì không nạp và ghi lại là ngày nào.
4. **Checksum bắt được mọi trường hợp gửi nhầm không?** Không. Chỉ cần đổi thứ tự dòng là checksum khác. Muốn chắc hơn thì so tập khóa chính, hoặc kiểm tra ngày trong dữ liệu có khớp ngày của file.
5. **Thêm cột vào bảng đang chạy thật cần lưu ý gì?** Cột cho phép NULL thì PostgreSQL thêm ngay, không phải ghi lại bảng. Phải thêm cột trước rồi mới chạy code mới, vì code cũ bỏ qua cột lạ còn code mới thì cần nó.
