# Kiến trúc

```mermaid
flowchart LR
  CSV[File CSV theo ngày] --> RAW[(raw)]
  RAW --> STG[(staging)]
  STG --> MART[(mart)]
  RAW & STG & MART --> CHK[Kiểm tra chất lượng]
  CHK --> INC[(ops.incident)]
  INC --> AGENT[Agent điều tra]
  AGENT -->|chỉ đọc| RAW & STG & MART
  AGENT --> OPS[(ops.investigation, agent_step)]
  OPS --> API[FastAPI] --> WEB[React]
```

## Thành phần

| Thành phần | Trách nhiệm |
| --- | --- |
| Dagster | lịch chạy, thứ tự nạp, dbt, kiểm tra |
| dbt | staging, mart (build hết hoặc theo khoảng ngày), test, `manifest.json` cho lineage |
| `checks` | luật Python/SQL, ghi `check_result`, mở và đóng `incident`, báo tin qua webhook |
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
├── sql/               # 001_init.sql, 002_auth.sql (tài khoản)
├── docs/
├── src/datasteward/
│   ├── config.py
│   ├── db.py
│   ├── generator/     # sinh dữ liệu sạch
│   ├── faults/        # cấy lỗi
│   ├── ingestion/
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
| `ALERT_WEBHOOK_URL` | webhook kiểu Slack nhận tin khi có sự cố mới; để trống thì không gửi |
| `WEB_URL` | địa chỉ web, để đặt đường dẫn vào tin. Bắt đầu bằng `https://` thì cookie đăng nhập chỉ đi qua HTTPS |
| `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASSWORD`, `MAIL_FROM` | hộp thư gửi mã đăng ký và đổi mật khẩu; để trống thì mã hiện trong log của API |
| `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` | bật nút "Tiếp tục với Google" |

Cách lấy các khóa ở hai dòng cuối: [tai-khoan.md](tai-khoan.md). Trong Docker chỉ dịch vụ `api` nhận chúng.

## Quyết định chính

- **`raw` lưu mỗi dòng dạng JSONB.** Nguồn đổi schema không làm việc nạp bị gãy, và lỗi lộ ra ở bước kiểm tra.
- **`staging` không tự khử trùng lặp** và ép kiểu an toàn (giá trị sai thành NULL). Nếu không, lỗi bị che mất hoặc dbt dừng giữa chừng.
- **Đáp án nằm ở schema `eval`,** agent không có quyền truy cập.
- **Một PostgreSQL cho tất cả,** đủ cho quy mô đồ án.
