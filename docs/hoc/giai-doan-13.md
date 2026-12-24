# Phần bổ sung: build theo khoảng ngày và backfill

## Vấn đề

Trước đây mỗi lần chạy, `dbt build` tính lại toàn bộ lịch sử. Thêm một ngày dữ liệu vẫn phải đọc lại mọi ngày cũ, nên thời gian tăng theo lịch sử chứ không theo lượng dữ liệu mới.

## Luồng xử lý

1. Dagster hoặc CLI biết mình vừa nạp ngày nào, truyền `start_date` và `end_date` cho dbt.
2. Với `fct_order_line` và `fct_payment`, trong một transaction: xóa dòng của các ngày đó, đọc `staging` của đúng các ngày đó, chèn lại.
3. Dimension, `dim_date` và `agg_daily_revenue` build lại hết vì nhỏ.
4. dbt test chỉ xét các ngày vừa build. Sau đó `run_checks` chạy cho từng ngày, cũ trước mới sau.

`datasteward transform` không kèm ngày vẫn tính lại toàn bộ (`--full-refresh`).

## File nên đọc

- `dbt/macros/build_range.sql`: lọc ngày, xóa ngày cũ, thu hẹp phạm vi test
- `dbt/models/mart/fct_order_line.sql`
- `src/datasteward/dbt_runner.py`: `build`
- `src/datasteward/orchestration/definitions.py`: `partition_days` và `one_run`
- `tests/test_dbt.py`: từ `test_building_some_days_equals_building_everything` trở xuống; `tests/test_backfill.py`
- `benchmarks/run.py`

## Lý do thiết kế

- **Một ngày của fact chỉ phụ thuộc file của ngày đó.** Đây là điều kiện để thay từng ngày mà vẫn ra đúng kết quả như build toàn bộ. Test so từng dòng của cả 6 bảng mart giữa hai cách.
- **Xóa rồi chèn, không ghi đè theo khóa.** Nạp trùng phải hiện ra thành dòng trùng. File sửa lại có ít dòng hơn thì dòng thừa phải biến mất.
- **Quên truyền ngày là lỗi, không phải mặc định.** Mart thiếu dữ liệu mà không ai biết thì tệ hơn một lần chạy thất bại.
- **Incremental có trạng thái.** Build toàn bộ luôn đúng vì tính từ đầu. Build theo ngày chỉ đúng nếu các ngày còn lại đã đúng sẵn. Nghi ngờ thì chạy `datasteward transform`.

## Kết quả đo

Đo ngày 25/12/2026 bằng `benchmarks/run.py` với dữ liệu tổng hợp, PostgreSQL 16 trong Docker trên máy cá nhân, cấu hình mặc định. Mỗi số là trung vị của 3 lần đo xen kẽ. "Model và test" là phần dbt thực sự chạy, không kể khởi động.

| | 90 ngày, 1,1 triệu dòng `raw` | 365 ngày, 4,4 triệu dòng `raw` |
| --- | --- | --- |
| **Trước:** build toàn bộ, cả lệnh | 12,9 s | 23,5 s |
| **Sau:** build 1 ngày, cả lệnh | 11,6 s | 13,6 s |
| Sau: build 30 ngày, cả lệnh | 13,4 s | 17,5 s |
| Sau: build toàn bộ, cả lệnh | 15,0 s | 28,8 s |
| **Trước:** build toàn bộ, model và test | 4,7 s | 15,2 s |
| **Sau:** build 1 ngày, model và test | 2,2 s | 3,2 s |

Đọc bảng này thế nào:

- Dữ liệu tăng 4 lần thì build toàn bộ của bản cũ tăng từ 4,7 lên 15,2 giây, còn build 1 ngày chỉ từ 2,2 lên 3,2 giây. Phần còn tăng là `dim_date` và `agg_daily_revenue`, hai bảng vẫn đọc cả lịch sử.
- Khởi động dbt mất khoảng 8 đến 10 giây ở mọi trường hợp. Vì vậy cả lệnh chỉ giảm 42% ở 4,4 triệu dòng, và gần như không đáng kể ở 1,1 triệu dòng.
- Build toàn bộ **chậm hơn** bản cũ khoảng 5 giây ở 4,4 triệu dòng, vì phải nối thêm nhật ký nạp và tạo index cho `business_date`. Đây là cái giá, trả khi chạy `transform` không kèm ngày.
- Dữ liệu demo chỉ có vài chục nghìn dòng nên không thấy khác biệt.

## Chạy thử

Chạy lại ba ngày:

```powershell
uv run datasteward backfill --start 2026-10-05 --days 3
```

Trong Dagster: mở job `daily_pipeline`, chọn Materialize, chọn một khoảng partition. Mỗi khoảng ngày liền nhau là một run.

Đo lại (tạo database tạm rồi tự xóa, cần khoảng 5 GB trống):

```powershell
uv run python benchmarks/run.py --days 365 --orders 2740
```

## Câu hỏi phỏng vấn

1. **Vì sao build theo ngày cho kết quả giống build toàn bộ?** Vì mỗi dòng fact chỉ tính từ file của một ngày và mang `business_date` của ngày đó. Nếu một dòng cần dữ liệu nhiều ngày, ví dụ doanh thu lũy kế, thì sửa một ngày phải tính lại cả các ngày sau.
2. **Vì sao không dùng `max(updated_at)` hay `load_id` lớn nhất để tìm dữ liệu mới?** Cách đó chỉ thấy dòng thêm vào. Nó bỏ sót dòng bị xóa và ngày cũ được nạp lại. Ở đây pipeline chạy theo partition nên đã biết chính xác ngày nào đổi.
3. **Đang build thì lỗi giữa chừng, mart ra sao?** Lệnh xóa và lệnh chèn của một bảng nằm trong một transaction nên bảng đó giữ dòng cũ. Nhưng mỗi model là một transaction riêng: `fct_payment` có thể đã mới trong khi `fct_order_line` còn cũ. Chạy lại đúng khoảng ngày đó là hết lệch.
4. **Incremental có làm lệnh chạy nhanh lên tương ứng không?** Không. Phần tính trong database giảm nhiều, nhưng khởi động dbt thì không đổi. Dữ liệu nhỏ thì build toàn bộ vẫn hợp lý hơn vì đơn giản và luôn đúng.
5. **Backfill một năm nên chạy một run hay 365 run?** Một run thì chỉ khởi động dbt một lần, nhưng lỗi thì chạy lại cả khoảng. Nhiều run thì cô lập lỗi và chạy song song được, nếu các run không ghi chung bảng. Ở đây dimension và bảng tổng hợp là bảng chung nên chọn một run.
