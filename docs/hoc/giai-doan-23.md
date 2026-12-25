# Phần bổ sung: lần chạy, sửa trên web, chất lượng và danh mục

## Vấn đề

Bốn câu hỏi mà web chưa trả lời được:

| Câu hỏi | Trước | Giờ |
| --- | --- | --- |
| Hôm nay pipeline chạy chưa, hỏng ở đâu? | Mở Dagster. Chạy bằng lệnh thì không lưu lại ở đâu | Trang **Lần chạy**, và có tin báo khi hỏng |
| Biết file sai rồi, sửa thế nào? | Vào máy chủ chép file rồi gõ lệnh | Phần **Sửa dữ liệu** ở cuối trang sự cố |
| Cả tháng nay dữ liệu tốt hay xấu? | Phải mở từng ngày | Trang **Chất lượng** |
| Cột này nghĩa là gì? | Đọc code dbt | Trang **Các bảng** |

Thêm nữa, ai muốn thì bật nhận thư khi có sự cố mới ở trang Tài khoản.

## Luồng xử lý

### Một lần chạy

```mermaid
sequenceDiagram
  participant A as Web, lệnh hoặc Dagster
  participant D as Database
  A->>D: pipeline_run: đang chạy
  loop nạp file, dựng bảng, kiểm tra
    A->>D: lấy khóa, đợi nếu bước khác đang chạy
    A->>D: pipeline_step: đang chạy
    A->>A: làm việc của bước đó
    A->>D: pipeline_step: xong hoặc hỏng, kèm số liệu
    A->>D: trả khóa
  end
  A->>D: pipeline_run: xong hoặc hỏng
```

Phần ghi nhật ký nằm gọn trong một hàm, cả ba nơi dùng chung:

```python
with record_step(run_id, "ingest") as details:
    ...  # việc của bước này
    details |= {"rows": 1443}
```

Ra khỏi `with` bình thường thì bước được ghi là xong. Có lỗi thì ghi là hỏng kèm lý do, rồi lỗi đi tiếp như chưa có gì chặn nó.

### Sửa một sự cố trên web

1. `GET /api/files/{ngày}` so từng file pipeline đã nhận với bản ở nguồn: thiếu dòng, khác nội dung, bị nạp hai lần, hay không đọc được.
2. Người dùng lấy lại bản ở nguồn, hoặc tải file đúng từ máy lên. Bản bị thay được cất đi.
3. `POST /api/runs` ghi một dòng `pipeline_run`, trả về 202 kèm mã lần chạy, rồi chạy ba bước ở luồng nền.
4. Trong lúc đó web hỏi lại `GET /api/runs/{mã}` mỗi giây để hiện từng bước.
5. Mọi luật đạt thì bước kiểm tra đóng sự cố (`giai-doan-12.md`), và trang đổi theo.

### Ba thư mục file

| Thư mục | Trả lời câu | Ai ghi vào |
| --- | --- | --- |
| `data/source` | Cửa hàng đã gửi gì? | lệnh `generate`, đóng vai cửa hàng |
| `data/incoming` | Pipeline đã nhận được gì? | bước nạp file, và người tải file lên |
| `data/archive` | Trước khi thay thì file ra sao? | tự cất khi có file bị thay |

### Trang Chất lượng và trang Các bảng

- **Chất lượng:** một ngày có thể được kiểm tra nhiều lần. Câu SQL đánh số các lần đó rồi dùng hai lần: lần đầu cho biết nguồn gửi đúng hay sai, lần mới nhất cho biết giờ đã ổn chưa.
- **Các bảng:** mỗi lần chạy, dbt ghi ra `manifest.json`, trong đó có mọi bảng, cột, mô tả và test. API đọc file này rồi ghép với kiểu cột và số dòng hỏi từ database.

## File nên đọc

1. `sql/003_pipeline.sql`: hai bảng mới và một cột
2. `src/datasteward/pipeline.py`: `record_step`, `close_dead_runs`, `run_pipeline`. Đây là file quan trọng nhất
3. `src/datasteward/ingestion/source.py`: `fetch_day` và `save_file`
4. `src/datasteward/api/runs.py`: `create_run`
5. `src/datasteward/api/quality.py`: câu SQL ở đầu file
6. `tests/test_pipeline.py`, `tests/test_source.py`: mỗi test là một cách hỏng

Ở web: `web/src/incident/FixData.tsx`, rồi các trang `RunsPage`, `QualityPage`, `TablesPage` trong `web/src/pages`.

## Lý do thiết kế

- **Khóa nằm ở PostgreSQL và gắn với kết nối.** Dùng một cột "đang chạy" để làm khóa thì tiến trình chết giữa chừng là cột đó kẹt mãi. Khóa gắn với kết nối thì kết nối đứt, khóa tự mở.
- **Khóa từng bước, không khóa cả lần chạy.** Dagster chạy mỗi bước trong một tiến trình riêng, nên không có kết nối nào sống suốt cả lần để giữ khóa. Hai lần chạy có thể xen kẽ, nhưng bước nào chạy lại cũng ra cùng kết quả nên không sao.
- **Nhật ký dùng kết nối riêng, ghi câu nào lưu ngay câu đó.** Ghi chung giao dịch với dữ liệu thì lúc bước hỏng, dòng nói nó hỏng cũng bị hủy theo.
- **So giờ ghi file để biết bản nào mới.** File vừa tải lên mới hơn bản ở nguồn nên không bị đè. Muốn bỏ nó để lấy lại bản ở nguồn thì phải bấm nút khác.
- **Chỉ thay cả file, không cho sửa từng dòng.** Sửa tay một dòng trong database thì lần nạp sau sẽ mất, và không ai biết số đó từ đâu ra.
- **Dữ liệu sai và pipeline hỏng vẫn là hai chuyện.** Kiểm tra không đạt thì lần chạy vẫn là "xong" và có sự cố. "Hỏng" chỉ dành cho lỗi của chính pipeline.

Danh sách đầy đủ kèm cái giá: [quyet-dinh.md](../quyet-dinh.md#nhật-ký-lần-chạy-và-sửa-dữ-liệu-trên-web-25122026).

## Ba lỗi thật đã gặp

- **Thông báo lỗi của dbt không đọc nổi.** Test dùng lỗi giả nên vẫn đạt. Cố ý gõ sai một tên cột rồi chạy thật mới thấy: lỗi lưu lại có lẫn mã màu của terminal, bắt đầu ở giữa câu, còn tin báo thì trích đúng phần cuối vô nghĩa. Giờ chỉ giữ phần tổng kết của dbt.
- **File hỏng bị coi là file vừa tải lên.** Cả hai đều là "đã nhận mà chưa nạp", nên trang mời chạy lại, và chạy lại thì hỏng tiếp. Phát hiện lúc viết hướng dẫn chạy thử. Giờ API trả thêm lý do lần trước file không nạp được.
- **Chạy lại từ bước hỏng thì nhật ký ghi sai.** Nút "Re-execute from failure" của Dagster chỉ chạy các bước còn lại, nhưng nhật ký vẫn ghi là định chạy cả ba, nên trang hiện bước nạp file là "Không chạy tới" dù mọi thứ đã xong. Dagster cho biết các bước được chọn ở hai chỗ khác nhau, mà code chỉ đọc một. Thấy được khi đọc lại code trước lúc lưu.

## Chạy thử

```powershell
docker compose exec api datasteward demo --yes
```

1. Đăng nhập, mở sự cố ngày 21/10, kéo xuống phần **Sửa dữ liệu**. File món hàng ghi "Đang dùng 242 dòng, bản ở nguồn có 604 dòng".
2. Bấm **Lấy lại file ở nguồn và chạy lại**. Ba bước hiện dần, khoảng 10 giây sau sự cố tự đóng.
3. Vào **Dữ liệu > Lần chạy**: lần vừa rồi đứng đầu, có tên bạn.
4. Vào **Chất lượng**: ô của ngày 21 đã đổi, nhưng số ngày sạch ngay lần đầu vẫn là 26 trên 30.

Muốn xem pipeline hỏng thì trông thế nào: sửa sai một tên cột trong `dbt/models/mart/agg_daily_revenue.sql`, chạy lệnh dưới, mở trang Lần chạy, rồi trả file về như cũ. Bước này cần chạy thẳng trên máy, không qua Docker.

```powershell
uv run datasteward backfill --start 2026-10-29
```

Chạy test của phần này:

```powershell
uv run pytest tests/test_pipeline.py tests/test_source.py tests/test_api_runs.py tests/test_api_quality.py tests/test_api_catalog.py
```

## Giới hạn

- Máy tắt hẳn hoặc không vào được database thì không ai được báo. Muốn biết thì cần một chương trình khác đứng ngoài canh.
- Nút trên web chạy ngay trong API. Khởi động lại API giữa chừng thì lần đó hỏng, phải bấm lại.
- Thư báo sự cố mới thử với hộp thư giả.
- `data/archive` không tự dọn.

## Câu hỏi phỏng vấn

1. **Làm sao để hai lần chạy không cùng sửa một bảng?** Mỗi bước phải giữ một khóa của PostgreSQL (`pg_advisory_lock`) mới được chạy, bước sau tự đợi. Khóa này không khóa bảng nào, chỉ là một con số mà mọi nơi cùng thỏa thuận dùng. Nơi nào quên gọi thì không được bảo vệ, nên phần lấy khóa được đặt trong hàm dùng chung.
2. **Tiến trình bị tắt đột ngột thì ai ghi là "hỏng"?** Không ai kịp ghi, nên phải suy ra: bước ghi "đang chạy" mà khóa lại trống nghĩa là tiến trình của nó đã chết. Cách phổ biến khác là *heartbeat*: tiến trình ghi giờ đều đặn, im lặng quá lâu thì coi là chết.
3. **Vì sao bấm chạy lại thì API trả 202 chứ không đợi xong rồi trả 200?** Một ngày mất khoảng 10 giây, nhiều ngày thì cả phút. Giữ kết nối lâu như vậy dễ bị cắt giữa đường, và tải lại trang là mất dấu. 202 nghĩa là "đã nhận, đang làm", kèm mã để hỏi lại.
4. **"Sạch ngay lần đầu" khác gì "đang sạch"?** Con số đầu cho biết nguồn có đáng tin không, con số sau cho biết báo cáo hôm nay dùng được chưa. Chỉ nhìn con số sau thì sửa xong là 100%, không ai thấy nguồn gửi sai đều đều.
5. **Vì sao mô tả cột nằm trong code dbt chứ không nhập trên web?** Mô tả được sửa cùng lúc với cột, được xem lại cùng một lượt, và có test bắt nếu thiếu. Nhập trên web thì tiện cho người không viết code, nhưng dễ lệch dần so với bảng thật.
