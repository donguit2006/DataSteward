# Quyết định khi xây dựng

Ghi lại những chỗ tài liệu thiếu, mâu thuẫn hoặc có nhiều cách làm.

## Giai đoạn 0

- **Cổng:** máy đang có container khác giữ 5173, 5174, 5433, 3002 nên dự án dùng 15432 (PostgreSQL), 13000 (Dagster), 18000 (API), 18080 (web), 18081 (Vite dev). Tất cả chỉ mở ở `127.0.0.1`.
- **Sửa `001_init.sql`:** `CREATE ROLE datasteward_agent_ro` chỉ chạy khi role chưa có. Role thuộc cả cụm PostgreSQL, nên nếu không sửa thì database test (cùng cụm) không khởi tạo được bằng chính file này.
- **Database test riêng** (`datasteward_test`) trên cùng server, thay vì thêm container thứ hai.
- **TypeScript 5.x** thay vì 7.x: `openapi-typescript` (sinh type từ OpenAPI) chưa hỗ trợ bản 7.
- **dbt-core 1.12** thay vì 2.0: bản 2.0 vẫn là release candidate.
- **`127.0.0.1` thay cho `localhost` trong URL database:** trên Windows `localhost` thử IPv6 trước, mỗi kết nối chậm thêm khoảng 2 giây.
- **Có giá trị mặc định trong compose** để máy mới chạy được ngay không cần `.env`. Mật khẩu mặc định chỉ dùng cho máy cá nhân.
