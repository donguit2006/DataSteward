# Kiến trúc

```mermaid
flowchart LR
  SRC[Nơi cửa hàng để file] --> CSV[File đã nhận] --> RAW[(raw)]
  RAW --> STG[(staging)]
  STG --> MART[(mart)]
  RAW & STG & MART --> CHK[Kiểm tra chất lượng]
  CHK --> INC[(ops.incident)]
  INC --> AGENT[Agent điều tra]
  AGENT -->|chỉ đọc| RAW & STG & MART
  AGENT --> OPS[(ops.investigation, agent_step)]
  OPS --> API[FastAPI] --> WEB[React]
  WEB -.->|thay file, chạy lại| CSV
```

## Thành phần

| Thành phần | Trách nhiệm |
| --- | --- |
| Dagster | lịch chạy, thứ tự nạp, dbt, kiểm tra |
| dbt | staging, mart (build hết hoặc theo khoảng ngày), test, `manifest.json` cho lineage |
| `ingestion` | chép file mới từ nguồn về, nạp vào `raw`, thay bản cũ của cùng ngày |
| `checks` | luật Python/SQL, ghi `check_result`, mở và đóng `incident`, báo tin qua webhook và thư |
| `pipeline` | ghi nhật ký từng lần chạy, giữ khóa để mỗi lúc chỉ một bước chạy, chạy trọn một lần khi bấm trên web |
| `agent` | vòng lặp, công cụ, gọi LLM |
| `auth` | mật khẩu, mã gửi qua email, phiên đăng nhập, đăng nhập bằng Google |
| `api` | REST và SSE; kiểm tra đã đăng nhập trước mọi thao tác làm thay đổi sự cố |
| `web` | giao diện |

## Cấu trúc thư mục

```
datasteward/
├── docker-compose.yml
├── .env.example
├── .github/workflows/ # CI
├── sql/               # 001_init.sql, 002_auth.sql (tài khoản), 003_pipeline.sql (nhật ký lần chạy)
├── docs/
├── src/datasteward/
│   ├── config.py
│   ├── db.py
│   ├── pipeline.py    # nhật ký lần chạy
│   ├── generator/     # sinh dữ liệu sạch
│   ├── faults/        # cấy lỗi
│   ├── ingestion/     # source.py lấy file về, loader.py nạp vào raw
│   ├── checks/
│   ├── agent/         # loop.py, tools.py, llm.py, schemas.py
│   ├── evaluation/
│   ├── auth/          # passwords.py, codes.py, mail.py, sessions.py, google.py
│   ├── api/
│   └── orchestration/ # Dagster
├── dbt/
├── web/
├── benchmarks/        # đo thời gian build với hàng triệu dòng
└── tests/
```

## Dịch vụ Docker Compose

`postgres`, `dagster`, `api`, `web`.

## Biến môi trường

| Biến | Ý nghĩa |
| --- | --- |
| `DATABASE_URL` | user của pipeline và API |
| `AGENT_DATABASE_URL` | user chỉ đọc của agent |
| `LLM_PROVIDER`, `LLM_MODEL`, `LLM_API_KEY`, `LLM_BASE_URL` | cấu hình LLM |
| `LLM_REASONING_EFFORT` | mức suy luận, chỉ dùng với `LLM_PROVIDER=openai` |
| `AGENT_MAX_STEPS` | mặc định 15 |
| `AGENT_MAX_TOKENS` | trần token mỗi lần điều tra, không tính phần đọc lại từ cache |
| `REPLAY_MODE` | `true` thì API chỉ đọc, không gọi LLM |
| `SOURCE_DIR`, `INCOMING_DIR`, `ARCHIVE_DIR` | nơi cửa hàng để file, file pipeline đã nhận, các bản đã bị thay. Mặc định là `source`, `incoming`, `archive` trong `data/` |
| `ALERT_WEBHOOK_URL` | webhook kiểu Slack nhận tin khi có sự cố mới hoặc pipeline hỏng; để trống thì không gửi |
| `WEB_URL` | địa chỉ web, để đặt đường dẫn vào tin. Bắt đầu bằng `https://` thì cookie đăng nhập chỉ đi qua HTTPS |
| `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASSWORD`, `MAIL_FROM` | hộp thư gửi mã đăng ký, mã đổi mật khẩu và thư báo sự cố; để trống thì mã hiện trong log của API, còn thư báo không gửi |
| `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` | bật nút "Tiếp tục với Google" |

Cách lấy các khóa ở hai dòng cuối: [tai-khoan.md](tai-khoan.md). Trong Docker, khóa Google chỉ có dịch vụ `api` nhận được.

## Quyết định chính

- **`raw` lưu mỗi dòng dạng JSONB.** Nguồn đổi schema không làm việc nạp bị gãy, và lỗi lộ ra ở bước kiểm tra.
- **`staging` không tự khử trùng lặp** và ép kiểu an toàn (giá trị sai thành NULL). Nếu không, lỗi bị che mất hoặc dbt dừng giữa chừng.
- **Nơi cửa hàng để file tách khỏi file đã nhận.** So hai bên là biết file hỏng từ nguồn hay hỏng trên đường đi, và lấy lại được bản đúng.
- **Lần chạy nào cũng ghi vào `ops.pipeline_run`,** dù bấm từ Dagster, gõ lệnh hay bấm trên web.
- **Đáp án nằm ở schema `eval`,** agent không có quyền truy cập.
- **Một PostgreSQL cho tất cả,** đủ cho quy mô đồ án.
