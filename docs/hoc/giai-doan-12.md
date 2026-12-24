# Phần bổ sung: khép vòng sự cố

## Vấn đề

Trước đây luồng dừng ở "biết nguyên nhân":

1. Nạp file đã sửa thì `raw` có cả bản cũ lẫn bản mới, lỗi này đẻ ra lỗi nạp trùng.
2. Dữ liệu sửa xong, sự cố vẫn nằm ở `confirmed`. Không ai biết cái nào đã xử lý.

## Luồng xử lý

**Nạp lại** (`load_file`), trong một transaction có khóa theo bảng:

1. Tìm các lần nạp `success` của cùng bảng, cùng ngày.
2. Đã có đúng một bản và trùng checksum: `skipped`.
3. Đọc file mới. Hỏng thì `failed`, dừng, không đụng dữ liệu cũ.
4. Xóa dòng cũ trong `raw`, đổi các lần nạp cũ sang `replaced`, chèn dòng mới.

**Kiểm tra lại** (`run_checks`):

- Mọi luật đạt: sự cố của ngày đó thành `resolved`.
- Có luật không đạt, cảnh báo như lần trước: giữ trạng thái.
- Có luật không đạt, cảnh báo khác lần trước: về `open`.

## File nên đọc

- `src/datasteward/ingestion/loader.py`: `load_file`
- `src/datasteward/checks/runner.py`: `_resolve_incident` và `_record_incident`
- `tests/test_checks.py`: từ `test_reloading_the_correct_file_resolves_the_incident` trở xuống
- `web/src/components/ResolutionCard.tsx`

## Lý do thiết kế

- **Thay cả ngày thay vì sửa từng dòng.** Nguồn gửi file theo ngày, nên ngày là đơn vị nhỏ nhất có thể thay trọn vẹn. Không cần biết dòng nào sai. Cách này thường gọi là delete-insert hoặc ghi đè partition.
- **Xóa và chèn trong một transaction.** Người đọc thấy bản cũ hoặc bản mới, không bao giờ thấy ngày đó trống.
- **Đóng sự cố bằng kết quả kiểm tra, không bằng lời khai.** Người vận hành nói "sửa rồi" chưa đủ. Ngoại lệ là cảnh báo giả: luật sẽ không bao giờ đạt nên người dùng phải tự đóng và ghi lý do.
- **Tách "biết nguyên nhân" khỏi "đã sửa".** `confirmed` nói về kết luận, `resolved` nói về dữ liệu.

## Chạy thử

Sau khi chạy `datasteward demo` (bốn sự cố), giả làm bên cung cấp gửi lại file đúng. Lệnh đầu ghi đè file CSV của 30 ngày trong `data/incoming`:

```powershell
docker compose exec api datasteward generate --days 30
```
```powershell
docker compose exec api datasteward ingest --days 30
```
```powershell
docker compose exec api datasteward transform
```
```powershell
docker compose exec api datasteward check --days 30
```

Lệnh `ingest` báo 4 file được thay, còn lại `skipped`. Lệnh `check` báo cả bốn sự cố đã xử lý xong. Với một ngày thì có thể chạy lại partition đó của `daily_pipeline` trong Dagster.

## Câu hỏi phỏng vấn

1. **Checksum đã làm pipeline idempotent rồi, vì sao còn phải thay theo ngày?** Checksum chỉ chặn được đúng file cũ. File đã sửa có checksum khác nên vẫn được chèn thêm. Thay theo ngày bảo đảm kết quả chỉ phụ thuộc file mới nhất, dù đã nạp bao nhiêu lần.
2. **Vì sao không dùng MERGE hay upsert theo khóa?** Upsert không xóa được dòng thừa ở bản cũ, và bản cũ có thể sai cả khóa. `raw` cũng cố ý không có khóa nghiệp vụ. Upsert hợp hơn khi nguồn gửi từng thay đổi.
3. **Xóa dòng trong `raw` có trái nguyên tắc "raw là bất biến" không?** Có đánh đổi. Bất biến giúp xem lại quá khứ, nhưng mọi nơi đọc phải lọc bản còn hiệu lực. Hệ thống lớn thường giữ mọi phiên bản file ở kho đối tượng, còn bảng chỉ giữ bản mới nhất.
4. **Sửa ngày 16 thì ngày 17 có bị ảnh hưởng không?** Có thể. `schema_match` so với lần nạp trước, `row_count_daily` so với 7 ngày trước, và khách thiếu ở ngày 16 làm đơn ngày 17 mồ côi. Vì vậy nên kiểm tra lại cả các ngày sau.
5. **Vì sao phải mở lại sự cố khi cảnh báo đổi?** Một ngày có thể có hai lỗi. Sửa lỗi thứ nhất thì cảnh báo đổi, và kết luận đã duyệt không nói gì về lỗi thứ hai. Giữ `confirmed` sẽ che lỗi đó và chặn việc điều tra lại.
