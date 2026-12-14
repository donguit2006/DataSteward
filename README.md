# DataSteward

Pipeline ELT cho dữ liệu bán hàng, kiểm tra chất lượng dữ liệu, và agent LLM điều tra nguyên nhân sự cố.

## Chạy bằng Docker

Chỉ cần Docker. Trong thư mục dự án:

```powershell
docker compose up -d --build
```

| Dịch vụ | Địa chỉ |
| --- | --- |
| Web | http://localhost:18080 |
| API | http://localhost:18000/docs |
| Dagster | http://localhost:13000 |
| PostgreSQL | `127.0.0.1:15432` |

Muốn đổi cổng hoặc mật khẩu: sao chép `.env.example` thành `.env` rồi sửa **trước** lần chạy đầu. PostgreSQL chỉ tạo user khi volume còn trống.

## Phát triển và chạy test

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

Test Python dùng database riêng `datasteward_test` trên cùng PostgreSQL, không đụng dữ liệu đang có.
