# Giai đoạn 0: khởi tạo

## Luồng xử lý

1. `docker compose up` tạo container PostgreSQL. Vì volume trống, image chạy lần lượt `sql/001_init.sql` (schema, bảng, role), `docker/002_agent_user.sh` (user đăng nhập của agent) và `sql/002_auth.sql` (bảng tài khoản, thêm ở [phần 22](giai-doan-22.md)).
2. Khi PostgreSQL khỏe, `dagster` và `api` khởi động từ **cùng một image** Python.
3. `web` là nginx: phục vụ file React đã build và chuyển `/api` sang `api`.

## File nên đọc

- `docker-compose.yml`: thứ tự khởi động nhờ `depends_on` + `healthcheck`
- `docker/002_agent_user.sh` và phần cuối `sql/001_init.sql`: phân quyền
- `src/datasteward/config.py`, `db.py`: cấu hình và hai loại kết nối
- `tests/conftest.py`, `tests/test_permissions.py`

## Lý do thiết kế

- **Role và user tách nhau.** `datasteward_agent_ro` là nhóm quyền (NOLOGIN) nằm trong SQL. User đăng nhập có mật khẩu lấy từ biến môi trường, nên mật khẩu không nằm trong git.
- **Hai lớp bảo vệ khi agent ghi dữ liệu.** Lớp 1: role không được cấp quyền ghi. Lớp 2: `default_transaction_read_only`. Lớp 2 có thể bị chính phiên đó tắt, nên lớp 1 mới là lớp quyết định. Có test riêng cho từng lớp.
- **`ALTER DEFAULT PRIVILEGES`.** dbt xóa và tạo lại bảng mỗi lần chạy; `GRANT` thường sẽ mất theo bảng cũ. Quyền mặc định tự áp dụng cho bảng mới, nhưng chỉ cho bảng do đúng user đó tạo.
- **Test trên PostgreSQL thật,** vì thứ cần kiểm tra chính là quyền của PostgreSQL.

## Chạy thử

```powershell
docker compose up -d --build
```
```powershell
uv run pytest tests/test_permissions.py -v
```

## Câu hỏi phỏng vấn

1. **Vì sao agent cần user riêng, kiểm tra câu SQL trong code chưa đủ sao?** Bộ lọc SQL trong code có thể sót trường hợp. Quyền ở database là ranh giới không phụ thuộc vào code ứng dụng. Nên có cả hai (defense in depth).
2. **`GRANT SELECT ON ALL TABLES` khác gì `ALTER DEFAULT PRIVILEGES`?** Câu đầu áp dụng cho bảng đang tồn tại, câu sau cho bảng sẽ tạo. dbt tạo lại bảng liên tục nên cần câu sau.
3. **`depends_on` có bảo đảm database sẵn sàng không?** Mặc định chỉ bảo đảm container đã chạy. Phải thêm `condition: service_healthy` và healthcheck.
4. **Sửa `001_init.sql` rồi `docker compose up` lại, vì sao không thấy thay đổi?** Script trong `docker-entrypoint-initdb.d` chỉ chạy khi thư mục dữ liệu trống. Dự án thật dùng công cụ migration.
5. **Lock file để làm gì?** Cố định phiên bản chính xác của mọi gói, kể cả gói gián tiếp, để máy khác và Docker cài giống hệt. `uv sync --locked` báo lỗi nếu lock lệch với `pyproject.toml`.
