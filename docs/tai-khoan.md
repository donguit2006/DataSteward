# Tài khoản: khai báo hộp thư và Google

Xem thì ai cũng xem được. Muốn điều tra, duyệt, đóng sự cố, thay file hay chạy pipeline thì phải đăng nhập. Phần này chỉ cách khai báo hai thứ:

| | Để làm gì | Chưa khai báo thì sao |
| --- | --- | --- |
| Hộp thư gửi | gửi mã 6 số khi đăng ký và quên mật khẩu, và thư báo sự cố cho ai đã bật ở trang Tài khoản | mã hiện trong log của API, vẫn đăng ký được; không có thư báo sự cố |
| Khóa Google | nút "Tiếp tục với Google" | không có nút này, vẫn dùng email và mật khẩu |

Cả hai đều miễn phí. Mọi khóa điền vào file `.env` ở thư mục gốc của dự án. File này không bao giờ được đưa lên GitHub.

## 1. Hộp thư gửi, dùng Gmail

Google không cho chương trình đăng nhập bằng mật khẩu Gmail thường. Bạn tạo một **mật khẩu ứng dụng** gồm 16 chữ, chỉ dùng để gửi thư, xóa đi lúc nào cũng được.

1. Mở https://myaccount.google.com/security, đăng nhập đúng tài khoản Gmail sẽ dùng để gửi, bật **Xác minh 2 bước**.
2. Mở https://myaccount.google.com/apppasswords, gõ tên `DataSteward`, bấm **Tạo**.
3. Google hiện 16 chữ, **chỉ hiện một lần**. Chép vào `.env`, để nguyên khoảng trắng cũng được:

   ```
   SMTP_USER=ten-cua-ban@gmail.com
   SMTP_PASSWORD=abcd efgh ijkl mnop
   ```

   `SMTP_USER` là địa chỉ đầy đủ, có cả `@gmail.com`. Các dòng `SMTP_HOST` và `SMTP_PORT` đã điền sẵn cho Gmail.
4. Gửi một thư thử, thay địa chỉ bằng email của bạn:

   ```powershell
   uv run datasteward test-mail ten-cua-ban@gmail.com
   ```

   Chạy bằng Docker thì:

   ```powershell
   docker compose exec api datasteward test-mail ten-cua-ban@gmail.com
   ```

| Lệnh báo | Cách sửa |
| --- | --- |
| Đã gửi thư thử | Xong. Không thấy thư thì tìm trong mục Thư rác |
| chưa điền SMTP_HOST và SMTP_USER | Dòng `SMTP_USER` còn trống, hoặc chưa lưu file `.env` |
| máy chủ mail từ chối SMTP_USER hoặc SMTP_PASSWORD | Đang dùng mật khẩu Gmail thường, hoặc mật khẩu ứng dụng thuộc tài khoản khác. Đổi mật khẩu Google cũng làm mất mật khẩu ứng dụng cũ, phải tạo lại |
| không nói chuyện được với máy chủ mail | Mất mạng, hoặc mạng đang chặn cổng 587. Thử `SMTP_PORT=465` |

Không thấy mục mật khẩu ứng dụng: tài khoản chưa bật xác minh 2 bước, chỉ dùng khóa bảo mật, hoặc là email do trường, công ty quản lý.

Gmail cá nhân gửi được khoảng 500 thư mỗi ngày. DataSteward tự dừng ở 300 thư mã. Thư báo sự cố không tính vào số đó: mỗi lần chạy có sự cố mới thì mỗi người đã bật nhận một thư.

## 2. Đăng nhập bằng Google

1. Mở https://console.cloud.google.com/projectcreate, tạo một project tên `DataSteward`.
2. Mở https://console.cloud.google.com/auth/overview, bấm **Get started** rồi điền: tên ứng dụng `DataSteward`, email hỗ trợ là email của bạn, **Audience** chọn **External**, email liên hệ là email của bạn. Đồng ý điều khoản, bấm **Create**.
3. Vào **Clients**, bấm **Create client**, chọn **Web application**.
4. Ở **Authorized redirect URIs**, thêm địa chỉ này. Phải giống từng chữ:

   ```
   http://localhost:18080/api/auth/google/callback
   ```

   Khi phát triển web ở cổng khác thì thêm một dòng cho mỗi cổng.
5. Bấm **Create**. Google hiện **Client ID** và **Client secret**. Secret chỉ hiện lúc này, chép ngay vào `.env`:

   ```
   GOOGLE_CLIENT_ID=...apps.googleusercontent.com
   GOOGLE_CLIENT_SECRET=...
   ```

Không cần duyệt ứng dụng hay thêm người dùng thử, vì DataSteward chỉ xin tên và email.

| Gặp phải | Cách sửa |
| --- | --- |
| Google báo `redirect_uri_mismatch` | Địa chỉ ở bước 4 chưa khớp. Mở web bằng `localhost`, không phải `127.0.0.1`, và đúng số cổng đã khai báo. Vừa khai báo xong thì đợi từ 5 phút tới vài giờ |
| Quay về trang đăng nhập, báo chưa xong | Xem log của API, dòng "Đăng nhập bằng Google không xong" có ghi lý do, ví dụ secret chưa đúng |

## 3. Áp dụng

`.env` chỉ được đọc lúc chương trình khởi động, nên sửa xong phải chạy lại. Với Docker thì chạy lại cả API lẫn Dagster, vì cả hai đều gửi thư báo sự cố:

```powershell
docker compose up -d api dagster
```

Chạy trực tiếp trên máy thì tắt API rồi bật lại. Web lúc đó mở ở cổng 18081, nên thêm `WEB_URL=http://localhost:18081` vào `.env` để link trong thư báo sự cố mở đúng trang.

## Chưa có hộp thư mà muốn thử

Đăng ký như bình thường. Thư không gửi đi mà nằm trong log của API, mã 6 số ở dòng riêng:

```powershell
docker compose logs --tail 20 api
```

## Database tạo từ trước khi có tài khoản

Phải thêm bảng một lần, dữ liệu đang có giữ nguyên. Các lệnh nằm ở [Database tạo từ trước](03-database.md#database-tạo-từ-trước).

## Khi đưa lên mạng thật

- Đặt `WEB_URL=https://ten-mien-cua-ban`. Khi đó cookie đăng nhập chỉ đi qua HTTPS, và địa chỉ khai báo với Google cũng phải là `https://ten-mien-cua-ban/api/auth/google/callback`.
- nginx giới hạn 30 lệnh tài khoản mỗi phút cho mỗi địa chỉ IP. Nếu trước nginx còn một proxy nữa thì nginx thấy mọi người chung một địa chỉ, phải khai báo thêm `set_real_ip_from` và `real_ip_header`.
- Phần này mới thử trên máy cá nhân, chưa chạy với tên miền thật.
