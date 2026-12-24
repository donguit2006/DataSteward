# Giai đoạn 3: luật kiểm tra, sự cố, cấy lỗi

## Luồng xử lý

1. `run_checks(ngày)` chạy 7 luật, cho 22 kết quả (một luật có thể áp dụng cho nhiều bảng). Luật `file_loaded` được thêm sau, xem `giai-doan-16.md`.
2. Mọi kết quả ghi vào `ops.check_result`. Có luật không đạt thì tạo hoặc cập nhật một dòng `ops.incident` cho ngày đó và nối với các cảnh báo.
3. `inject s01`: xóa dữ liệu vận hành → sinh 14 ngày sạch và 1 ngày lỗi → nạp → dbt → kiểm tra → ghi đáp án vào `eval.scenario`.

## File nên đọc

- `src/datasteward/checks/rules.toml` rồi `rules.py`
- `src/datasteward/checks/runner.py`
- `src/datasteward/faults/scenarios.py` và `inject.py`
- `tests/test_checks.py`

## Lý do thiết kế

- **So với trung vị, không phải trung bình.** Một ngày lỗi trong 7 ngày trước làm trung bình lệch mạnh nhưng hầu như không đổi trung vị.
- **Mỗi luật chỉ xét một ngày.** Lỗi hôm qua không làm hôm nay bị báo lại.
- **Ngày lấy từ lần nạp, không lấy từ cột trong dữ liệu,** vì chính cột đó có thể sai.
- **Trung bình không tính được thì coi là không đạt.** Mọi giá trị NULL là dấu hiệu xấu, không phải "không có lỗi".
- **Không để lộ đáp án.** Tên file giữ nguyên, mã kịch bản là `s01`, `run_id` là chuỗi ngẫu nhiên. Có test quét các bảng agent đọc được.

## Chạy thử

```powershell
uv run datasteward inject s01
```

## Câu hỏi phỏng vấn

1. **Vì sao gộp nhiều cảnh báo vào một sự cố?** Một nguyên nhân thường làm nhiều luật báo cùng lúc. Đổi tên `total_amount` làm hỏng cả `schema_match`, `not_null_keys` và `avg_amount_daily`.
2. **Làm sao chạy lại không tạo sự cố trùng?** `UNIQUE (business_date)` cộng với `INSERT ... ON CONFLICT DO UPDATE`. Ràng buộc ở database đúng cả khi hai tiến trình chạy song song.
3. **Ngưỡng 40% chọn thế nào, rủi ro gì?** Số đơn sạch dao động 210–290 nên không bao giờ vượt. Dữ liệu thật có mùa vụ, ngưỡng cố định sẽ báo giả; khi đó nên so với cùng thứ trong tuần.
4. **Luật nào bỏ sót được lỗi?** Giảm 30% số dòng thì `row_count_daily` không báo. Chia 1000 ở 50% số đơn thì trung bình còn khoảng 0,5 lần, vẫn trong khoảng cho phép.
5. **Vì sao cần seed cố định?** Để ba phương pháp được chấm trên đúng cùng dữ liệu, và để tái hiện được ca sai.
