# DataSteward

Pipeline ELT cho dữ liệu bán hàng, có kiểm tra chất lượng và một agent LLM điều tra nguyên nhân khi số liệu sai.

Khi một ngày có cảnh báo, agent tự truy vấn database (chỉ đọc), xem lịch sử nạp, so cấu trúc file và đi ngược lineage, rồi nộp kết luận: loại lỗi, bảng gốc, bằng chứng, cách sửa, hoặc "không phải lỗi" khi số liệu lạ là do kinh doanh thật. Người phụ trách xem từng bước trên web và duyệt hoặc bác bỏ.

```mermaid
flowchart LR
  CSV[CSV theo ngày] --> RAW[(raw<br/>JSONB)] -->|dbt| STG[(staging)] -->|dbt| MART[(mart)]
  RAW & STG --> CHK[Luật kiểm tra] --> INC[(Sự cố)]
  INC --> AGENT[Agent LLM]
  AGENT -->|SQL chỉ đọc| RAW & STG & MART
  AGENT --> API[FastAPI] -->|REST, SSE| WEB[React]
```

**Công nghệ:** Python 3.12, PostgreSQL 16, Dagster, dbt, FastAPI, React, TypeScript, Docker Compose.

## Điểm chính

- **Nạp dữ liệu chạy lại được:** file cùng checksum không bị nạp hai lần, file đã sửa thay hẳn bản cũ của ngày đó. Nguồn đổi cột vẫn nạp được, lỗi lộ ra ở bước kiểm tra.
- **Khép kín vòng xử lý:** phát hiện, báo tin, điều tra, duyệt, nạp lại, kiểm tra lại. Sự cố tự đóng khi mọi luật đạt và mở lại nếu lỗi quay lại.
- **Build theo ngày và backfill:** hai bảng fact chỉ tính lại các ngày vừa nạp. Với 4,4 triệu dòng, thêm một ngày mất 3,2 giây chạy model và test thay vì 15,2 giây; tính cả khởi động dbt là 13,6 giây thay vì 23,5 giây. [Cách đo và cái giá](docs/hoc/giai-doan-13.md#kết-quả-đo).
- **Agent tự viết, không dùng framework:** sáu công cụ, tối đa 10 bước, mọi kết luận phải dẫn tới bước có thật.
- **Giới hạn quyền ở nhiều lớp:** SQL được phân tích cú pháp và chỉ nhận `SELECT`; agent dùng user PostgreSQL chỉ đọc; đáp án đánh giá nằm ở schema mà user đó không đọc được.
- **Đánh giá có đối chứng:** agent so với luật if/else, SQL viết sẵn và một lần gọi LLM không công cụ, trên hai bộ kịch bản báo cáo riêng. Ở bộ khó, cùng một cảnh báo có thể do lỗi dữ liệu hoặc do kinh doanh thật.

## Kết quả đánh giá

Số ca đúng cả loại lỗi và bảng gốc. Hai bộ báo cáo riêng, không cộng chung.

**Bộ chính:** 30 ca, mỗi ca một lỗi có dấu vết riêng.

| | Luật if/else | SQL viết sẵn | LLM gọi một lần | Agent |
| --- | --- | --- | --- | --- |
| Dev | 20/20 | 20/20 | chưa chạy | chưa chạy |
| Holdout | 10/10 | 10/10 | chưa chạy | chưa chạy |

**Bộ khó:** 38 ca. Cùng một cảnh báo có thể do lỗi dữ liệu hoặc do kinh doanh thật, ví dụ tiền trung bình giảm vì xả kho hoặc vì sai đơn vị.

| | Luật if/else | SQL viết sẵn | LLM gọi một lần | Agent |
| --- | --- | --- | --- | --- |
| Dev | 11/19 | 19/19 | chưa chạy | chưa chạy |
| Holdout | 11/19 | 19/19 | chưa chạy | chưa chạy |
| Đúng cả hai ca trong cặp cùng cảnh báo | 0/16 | 16/16 | chưa chạy | chưa chạy |
| Chia theo đáp án: lỗi thật | 20/20 | 20/20 | chưa chạy | chưa chạy |
| Chia theo đáp án: không phải lỗi | 2/18 | 18/18 | chưa chạy | chưa chạy |

Hai cột LLM cần API key nên chưa có số liệu. Cách chạy ở [docs/danh-gia.md](docs/danh-gia.md).

Bộ chính không phân biệt được các phương pháp vì luật if/else đã đúng hết. Ở bộ khó, luật tìm ra mọi lỗi thật nhưng đổ lỗi cho dữ liệu ở 16/18 cảnh báo giả, vì nó chỉ thấy cảnh báo. Trong 16 cặp "một ca lỗi thật, một ca không phải lỗi, cùng cảnh báo", nó không đúng trọn cặp nào.

SQL viết sẵn đúng hết cả hai bộ, nhưng người viết đã biết trước các loại lỗi và đã đọc code cấy lỗi, kể cả phần holdout. Con số này cho biết bằng chứng trong dữ liệu là đủ, và **agent không thể hơn nó về độ chính xác trên hai bộ này**. Điều còn phải đo là agent có tự tìm ra các phép so đó khi không được chỉ hay không. Câu trả lời là **chưa biết** cho tới khi chạy với LLM thật.

## Chạy thử

Cần Docker. Trong thư mục dự án:

```powershell
docker compose up -d --build
```

Nạp một tháng dữ liệu có bốn sự cố:

```powershell
docker compose exec api datasteward demo --yes
```

| Dịch vụ | Địa chỉ |
| --- | --- |
| Web | http://localhost:18080 |
| API | http://localhost:18000/docs |
| Dagster | http://localhost:13000 |
| PostgreSQL | `127.0.0.1:15432` |

### Sửa sự cố

Giả làm bên cung cấp gửi lại file đúng, rồi nạp lại. Lệnh đầu ghi đè file CSV trong `data/incoming`.

```powershell
docker compose exec api datasteward generate --days 30
```
```powershell
docker compose exec api datasteward backfill --start 2026-10-01 --days 30
```

`backfill` nạp các file đã đổi, build lại đúng khoảng ngày đó rồi kiểm tra từng ngày. Cả bốn sự cố chuyển sang "Đã xử lý". Chạy lại `datasteward demo` để có lại bốn sự cố.

### Bật agent

Sao chép `.env.example` thành `.env`, rồi đặt:

| Biến | Giá trị |
| --- | --- |
| `LLM_PROVIDER` | `anthropic`, hoặc `openai` cho mọi API tương thích OpenAI |
| `LLM_API_KEY` | khóa của bạn |
| `LLM_MODEL` | tên model; để trống với `anthropic` thì dùng `claude-opus-5-5` |

Chưa có khóa thì đặt `LLM_PROVIDER=scripted` để xem giao diện. Chế độ này đi theo kịch bản viết sẵn, **không phải LLM**, và web có ghi chú rõ.

Sau khi sửa `.env`, chạy lại `docker compose up -d`. Muốn đổi cổng hay mật khẩu database thì phải sửa trước lần chạy đầu tiên, vì PostgreSQL chỉ tạo user khi volume còn trống.

### Nhận cảnh báo

Tạo một webhook ở Slack, đặt địa chỉ vào `ALERT_WEBHOOK_URL` trong `.env`, chạy lại `docker compose up -d`, rồi gửi tin thử:

```powershell
docker compose exec api datasteward test-alert
```

Discord thì thêm `/slack` vào cuối địa chỉ webhook. Tin chỉ gửi khi pipeline thấy sự cố mới hoặc cảnh báo đã đổi. `demo`, `inject` và phần đánh giá cố ý cấy lỗi nên không gửi.

## Phát triển

Cần thêm `uv` và Node 24.

```powershell
Copy-Item .env.example .env
```
```powershell
uv sync
```
```powershell
uv run pytest
```
```powershell
npm --prefix web ci
```
```powershell
npm --prefix web test
```

Test Python dùng database riêng `datasteward_test`, không đụng dữ liệu đang có và không gọi LLM thật. Cần PostgreSQL của Docker Compose đang chạy.

Muốn chạy nhiều phần của bộ test Python cùng lúc thì mỗi phần cần `TEST_DB_SUFFIX`, `DBT_DIR` (một bản sao của `dbt/`) và `--basetemp` riêng.

GitHub Actions chạy các kiểm tra này khi đẩy lên `main` hoặc mở pull request: test Python chia năm phần song song, định dạng code, test và build web, kiểu dữ liệu web khớp với API. Xem [ci.yml](.github/workflows/ci.yml).

Các lệnh của pipeline:

```powershell
uv run datasteward --help
```

Đo thời gian build với hàng triệu dòng, trên một database tạm tự tạo và tự xóa:

```powershell
uv run python benchmarks/run.py
```

## Tài liệu

- [Yêu cầu](docs/01-yeu-cau-va-usecase.md), [kiến trúc](docs/02-kien-truc.md), [database](docs/03-database.md), [agent](docs/04-agent-va-danh-gia.md), [API và web](docs/05-api-va-web.md)
- [Các quyết định khi xây dựng](docs/quyet-dinh.md)
- [Chạy và chấm đánh giá](docs/danh-gia.md), [đưa demo lên mạng](docs/demo-online.md)
- `docs/hoc/`: giải thích từng giai đoạn và bộ khó, kèm câu hỏi phỏng vấn

## Giới hạn

- Dữ liệu và lỗi đều là tổng hợp. Kết quả không nói lên độ chính xác trên dữ liệu thật.
- Chưa chạy thật: agent với LLM thật, và gửi cảnh báo tới Slack hay Discord. Hai phần này mới thử với máy chủ giả trong test.
- Chỉ có năm loại lỗi. Không có đăng nhập, không streaming, không tự sửa dữ liệu.
