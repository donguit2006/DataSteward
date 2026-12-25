# Giai đoạn 1: sinh dữ liệu và nạp vào `raw`

## Luồng xử lý

`generate` đóng vai cửa hàng, ghi `data/source/<ngày>/*.csv` → `ingest` chép file mới hơn về `data/incoming`, rồi đọc từng file (vì sao tách hai thư mục: `giai-doan-23.md`):

1. Đọc byte, tính SHA-256.
2. Trong một transaction: lấy khóa theo bảng, tìm checksum trong `ops.load_history`.
3. Đã nạp: ghi `skipped`. File hỏng: ghi `failed`. Còn lại: ghi `success`, `COPY` dòng vào `raw`, lưu tên và kiểu cột vào `ops.schema_snapshot`.

## File nên đọc

- `src/datasteward/generator/sales.py`: `generate_days`
- `src/datasteward/ingestion/loader.py`: `load_file` là hàm quan trọng nhất
- `src/datasteward/orchestration/definitions.py`: asset theo partition ngày
- `tests/test_ingestion.py`

## Lý do thiết kế

- **Idempotent nhờ checksum.** Chạy lại cùng file không tăng dòng. Checksum tính trên nội dung nên đổi tên file không đánh lừa được. File đã sửa thì thay bản cũ của cùng ngày, xem `giai-doan-12.md`.
- **Không đặt UNIQUE trên checksum,** vì `--force` phải mô phỏng được loader nạp trùng. Do đó cần `pg_advisory_xact_lock`: hai tiến trình cùng kiểm tra rồi cùng nạp là lỗi race condition.
- **Nhật ký và dữ liệu cùng transaction.** Không thể có "ghi success nhưng thiếu dòng".
- **JSONB ở `raw`.** Nguồn đổi tên cột thì vẫn nạp được, lỗi lộ ra ở bước kiểm tra với đầy đủ bằng chứng gốc.
- **Mọi giá trị giữ dạng chuỗi.** `raw` không diễn giải dữ liệu; ép kiểu là việc của staging.
- **`COPY` thay vì `INSERT`** vì nhanh hơn nhiều khi nạp hàng loạt.

## Chạy thử

```powershell
uv run datasteward generate
```
```powershell
uv run datasteward ingest
```
Chạy lại lệnh thứ hai: tất cả phải là `skipped`.

## Câu hỏi phỏng vấn

1. **Idempotent là gì, pipeline này đạt bằng cách nào?** Chạy nhiều lần cho cùng kết quả như chạy một lần. Ở đây dùng checksum nội dung cộng với khóa và transaction.
2. **Vì sao không ép kiểu ngay khi nạp?** Nếu nguồn đổi định dạng, bước nạp sẽ gãy và mất dữ liệu gốc. ELT giữ bản gốc rồi biến đổi sau, có thể chạy lại.
3. **Advisory lock khác row lock thế nào?** Nó khóa một con số do ứng dụng tự quy ước, không gắn với dòng nào. Phù hợp khi cần khóa "việc nạp bảng X" mà chưa có dòng nào để khóa.
4. **Partition trong Dagster để làm gì?** Mỗi ngày là một đơn vị chạy riêng, có trạng thái riêng, chạy lại một ngày không ảnh hưởng ngày khác.
5. **Nếu file nặng 10 GB thì sao?** Code hiện đọc cả file vào bộ nhớ. Cần tính checksum theo khối, đọc CSV dạng stream, và suy kiểu dần trong lúc đọc.
