# Đưa bản demo lên mạng

Cả hai cách dưới đây đều chỉ xem được, không gọi LLM và không cần API key.

| | Cách A: GitHub Pages | Cách B: máy chủ riêng |
| --- | --- | --- |
| Chi phí | miễn phí | thuê máy chủ Linux |
| Chạy những gì | chỉ trang web, dữ liệu lưu sẵn trong file | web, API và PostgreSQL |
| Nên dùng khi | cần một link cho CV | muốn cho xem cả tài liệu API |

# Cách A: GitHub Pages

Dữ liệu demo đã nằm sẵn trong `web/demo`: 4 sự cố do LLM thật điều tra, kết quả chấm ngày 25/12/2026, và 5 lần chạy pipeline. Trong đó có một lần hỏng: mình cố ý gõ sai tên cột trong một model dbt để xem trang Lần chạy báo thế nào, rồi sửa lại và chạy tiếp.

1. Đẩy code lên `main`.
2. Trên GitHub, vào **Settings > Pages**, ở mục **Source** chọn **GitHub Actions**. Chỉ làm một lần.
3. Vào tab **Actions**, chọn **Demo online**, bấm **Run workflow**.
4. Chạy xong, mở https://donguit2006.github.io/DataSteward/.

Từ đó ai có link cũng xem được. Muốn gỡ thì vào **Settings > Pages**, chọn **Unpublish site**.

Repository đổi tên thì sửa `/DataSteward/` trong lệnh `build:demo` ở `web/package.json`.

**Đổi dữ liệu demo:** chuẩn bị dữ liệu như bước 1 của cách B, để API chạy ở cổng 18000, rồi:

```powershell
npm --prefix web run demo:save
```

Xem lại thay đổi trong `web/demo`, commit, đẩy lên và chạy lại workflow. Nếu còn lần điều tra bằng `scripted` thì test sẽ báo lỗi.

Workflow đã chạy trên GitHub ngày 25/12/2026.

# Cách B: máy chủ riêng

Các lệnh ở bước 1, 2 và việc nạp lại ở bước 4 đã được chạy thử trên máy cá nhân. Việc thuê máy chủ, tên miền và HTTPS chưa làm. API chạy ở `REPLAY_MODE=true`.

## 1. Chuẩn bị dữ liệu trên máy cá nhân

Đặt `LLM_PROVIDER` và `LLM_API_KEY` thật trong `.env` trước, để phần phát lại là kết quả của LLM.

```powershell
uv run datasteward demo --investigate
```

Lệnh này **xóa** `raw` và `ops`, không đụng kết quả trong `eval`. Muốn trang Đánh giá có đủ bốn phương pháp thì chạy `eval run` trước, rồi mới chạy `demo`.

Mở http://localhost:18080, đọc lại từng sự cố và duyệt kết luận.

## 2. Xuất database

Lệnh này chép database sang một bản tạm, xóa hết tài khoản và mã xác nhận trong bản tạm rồi mới xuất, nên email và số điện thoại không theo file ra ngoài. Database đang dùng giữ nguyên. Lệnh chạy trong container để tránh PowerShell làm hỏng file:

```powershell
docker compose exec postgres sh -c "createdb -U datasteward demo_copy && pg_dump -U datasteward datasteward | psql -q -U datasteward demo_copy > /dev/null && psql -q -U datasteward demo_copy -c 'DELETE FROM auth.account; DELETE FROM auth.email_code; DELETE FROM auth.attempt' && pg_dump -U datasteward --clean --if-exists --no-owner --no-privileges demo_copy > /tmp/demo.dump && dropdb -U datasteward demo_copy"
```

```powershell
docker compose cp postgres:/tmp/demo.dump demo.dump
```

File `*.dump` đã nằm trong `.gitignore`.

## 3. Trên máy chủ

Cần một máy Linux có Docker. Chép mã nguồn và `demo.dump` lên, tạo `.env` từ `.env.example` với:

- `REPLAY_MODE=true`
- mật khẩu database mới, dài và ngẫu nhiên; sửa cả trong `DATABASE_URL` và `AGENT_DATABASE_URL`
- `LLM_API_KEY`, các dòng `SMTP_` và `GOOGLE_` để trống: bản phát lại không gọi LLM và không có tài khoản

```bash
docker compose up -d --build postgres api web
```

Không cần chạy Dagster.

## 4. Nạp dữ liệu

```bash
docker compose exec -T postgres psql -v ON_ERROR_STOP=1 -U datasteward -d datasteward < demo.dump
```

Sau bước này user của agent không còn quyền đọc bảng, vì file xuất bỏ phần phân quyền. Bản phát lại không dùng tới agent nên không ảnh hưởng.

## 5. Mở ra ngoài

Các cổng chỉ nghe ở `127.0.0.1`. Đặt một reverse proxy có HTTPS (ví dụ Caddy) trỏ tới `127.0.0.1:18080`. Không mở cổng của PostgreSQL, Dagster và API ra Internet.

## 6. Kiểm tra

- `/api/health` trả `"replay_mode": true`.
- Trang sự cố không có nút "Điều tra", có nút "Phát lại từng bước".
- `POST /api/incidents/1/investigations` trả 403.
