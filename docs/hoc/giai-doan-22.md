# Phần bổ sung: tài khoản thật

## Vấn đề

Trước đây ai mở được web cũng bấm "Điều tra" và duyệt được. Bấm điều tra là tốn tiền LLM, còn "đã xác nhận" mà không biết ai xác nhận thì không có giá trị. Phần này thêm tài khoản: đăng ký bằng mã gửi qua email, đăng nhập bằng mật khẩu hoặc Google, quên mật khẩu, và trang quản lý tài khoản.

**Xem thì vẫn tự do. Chỉ ba việc phải đăng nhập:** điều tra, duyệt, đóng sự cố. Phần sau thêm hai việc nữa: thay file và chạy pipeline (`giai-doan-23.md`).

## Luồng xử lý

### Đăng ký

```mermaid
sequenceDiagram
  actor N as Người đăng ký
  participant W as Trình duyệt
  participant A as API
  participant D as Database
  N->>W: điền thông tin
  W->>A: POST /signup
  A->>D: cất thông tin vào email_code, kèm mã đã băm
  A-->>N: thư có mã 6 số
  A-->>W: ticket (chưa có tài khoản nào)
  N->>W: gõ mã
  W->>A: ticket + mã
  A->>D: đúng thì xóa mã, tạo account và session
  A-->>W: cookie đăng nhập
```

Có hai mảnh: **mã** đi qua email, **ticket** nằm lại trong trình duyệt. Thiếu một trong hai thì không xong. Nhờ vậy người lạ đọc trộm được mã trên màn hình khóa điện thoại cũng không dùng được.

### Mỗi lần bấm một nút cần đăng nhập

1. Trình duyệt tự gửi kèm cookie, trong đó là một chuỗi ngẫu nhiên.
2. API băm chuỗi đó rồi tìm trong `auth.session`. Có dòng khớp và còn hạn thì biết là ai.
3. Hàm xử lý khai báo tham số kiểu `SignedIn`. FastAPI chạy bước 2 trước; không có ai thì trả 401 và hàm không chạy.

### Đăng nhập bằng Google

1. API tạo hai chuỗi ngẫu nhiên `state` và `nonce`, cất vào cookie, rồi đưa người dùng sang Google.
2. Google đưa họ về kèm `state` và một mã dùng một lần. API so `state` với cookie.
3. API gửi mã cùng *client secret* cho Google, nhận về ID token: một đoạn JSON cho biết email là gì, cấp cho ứng dụng nào, hết hạn khi nào.
4. API kiểm tra ID token rồi tìm tài khoản theo mã người dùng của Google. Chưa có thì tìm theo email, vẫn chưa có thì tạo mới.

## File nên đọc

Đọc theo thứ tự này:

1. `sql/002_auth.sql`: bốn bảng, mỗi cột có ghi chú
2. `src/datasteward/api/auth.py`: các đường dẫn, từ trên xuống là theo đúng trải nghiệm người dùng
3. `src/datasteward/auth/codes.py`: tạo mã, đếm số lần sai, giới hạn số thư
4. `src/datasteward/auth/sessions.py`, `passwords.py`: hai file ngắn, là phần hay bị hỏi khi phỏng vấn
5. `src/datasteward/auth/google.py`: ba bước ghi ở đầu file
6. `tests/test_auth.py`, `tests/test_google.py`: mỗi test là một cách phá

Ở web: `web/src/api/useSession.ts` cho biết ai đang đăng nhập, `web/src/account/SignupPage.tsx` là ba bước đăng ký.

## Lý do thiết kế

- **Chưa xác nhận thì chưa có tài khoản.** Nếu tạo tài khoản ngay rồi đánh dấu "chưa xác nhận", kẻ xấu có thể đăng ký trước bằng email của bạn, đặt sẵn mật khẩu, và chờ bạn vào bằng Google.
- **Email đã có tài khoản thì web vẫn trả lời y như bình thường.** Chỉ nội dung thư là khác. Nếu báo ngay trên web thì ai cũng dò được email nào đang dùng DataSteward.
- **Cookie chứa chuỗi ngẫu nhiên, không phải JWT.** JWT thì không cần hỏi database, nhưng đã phát ra là không thu lại được trước khi hết hạn. Ở đây cần đăng xuất từng thiết bị, và cả hệ thống chỉ có một database nên hỏi thêm một câu rất rẻ.
- **Kiểm tra ở API, web chỉ làm cho dễ dùng.** Ẩn nút trên web không ngăn được ai gọi thẳng API. Có test gọi thẳng cả ba việc khi chưa đăng nhập và nhận 401.
- **Agent không có quyền gì trên schema `auth`.** Role của agent chỉ được cấp quyền trên từng schema cần đọc, nên thêm schema mới là mặc định bị chặn. Vẫn có test canh.

Danh sách đầy đủ kèm cái giá của từng lựa chọn nằm ở [quyet-dinh.md](../quyet-dinh.md#tài-khoản-25122026).

## Hai cái bẫy khi đếm số lần sai

- **Thử song song thì lọt.** Đọc số lần sai, so sánh, rồi mới cộng thêm: gửi 20 mã cùng lúc thì cả 20 đều đọc thấy "chưa sai lần nào". Phải khóa dòng đó bằng `SELECT ... FOR UPDATE` để các lần thử xếp hàng. Có test gửi song song.
- **Ném lỗi làm mất luôn số đếm.** Báo "sai mã" bằng cách ném lỗi thì giao dịch bị hủy, kể cả câu cộng số lần sai. Phải `commit` trước khi ném lỗi.

## Hai lỗi thật đã gặp

- **Google báo sai địa chỉ quay về khi chạy qua Vite.** Vite mặc định đổi tên máy chủ trong yêu cầu, nên API tưởng mình đang ở cổng 18000. nginx cũng làm mất số cổng nếu dùng `$host`. Cả hai phải giữ nguyên `Host` mà trình duyệt gửi.
- **Xóa tài khoản xong email vẫn còn trong nhật ký đếm thư.** Phát hiện lúc viết tài liệu, khi so câu "xóa hết" với code. Giờ có test quét mọi bảng của `auth`.

## Chạy thử

Không cần khai báo gì cũng thử được: chưa có hộp thư thì mã nằm trong log của API.

```powershell
docker compose up -d --build
```

1. Mở http://localhost:18080/incidents, chọn một sự cố. Nút lớn ghi "Đăng nhập để điều tra".
2. Bấm vào, chọn đăng ký, điền ba bước. Xem mã bằng lệnh `docker compose logs --tail 20 api`.
3. Xong thì quay về đúng sự cố đó, nút đã là "Điều tra".
4. Mở cùng địa chỉ ở cửa sổ ẩn danh, đăng nhập lần nữa. Vào trang tài khoản sẽ thấy hai thiết bị, đăng xuất từ xa được.

Khai báo Gmail và Google: [tai-khoan.md](../tai-khoan.md).

```powershell
uv run pytest tests/test_auth.py tests/test_google.py tests/test_mail.py
```

## Giới hạn

- Đăng nhập bằng Google mới chạy với máy chủ giả trong test, chưa thử với Google thật. Gửi thư thì Gmail đã nhận một thư thử.
- Chưa phân quyền theo vai trò, chưa có xác minh 2 bước.
- Không đổi được email của tài khoản. Muốn đổi thì xóa rồi đăng ký lại.

## Câu hỏi phỏng vấn

1. **Lưu mật khẩu thế nào? Vì sao không dùng SHA-256?** Dùng Argon2id. SHA-256 được làm để chạy nhanh, một card đồ họa thử được hàng tỷ mật khẩu mỗi giây. Argon2id cố ý chậm và tốn 19 MiB bộ nhớ mỗi lần, nên dò hàng loạt rất đắt. Mỗi mật khẩu có một chuỗi muối riêng, hai người đặt giống nhau thì mã băm vẫn khác.
2. **Vì sao chuỗi trong cookie lại chỉ cần SHA-256?** Vì nó là 32 byte ngẫu nhiên, không ai đoán được dù thử nhanh tới đâu. Băm chậm chỉ cần cho thứ con người tự nghĩ ra, hoặc quá ngắn như mã 6 số.
3. **CSRF là gì, chống thế nào?** Một trang web khác khiến trình duyệt của bạn gửi lệnh tới DataSteward, và trình duyệt tự kèm cookie. API xem header `Sec-Fetch-Site` do trình duyệt đặt, trang web không giả được: lệnh ghi mà tới từ trang khác thì từ chối. `SameSite=Lax` là lớp thứ hai.
4. **`state` và `nonce` trong đăng nhập Google khác nhau chỗ nào?** `state` chứng minh lượt quay về này do chính trình duyệt này bắt đầu, để không ai gửi cho bạn một đường dẫn đăng nhập sẵn vào tài khoản của họ. `nonce` nằm trong ID token, chứng minh token được cấp cho đúng lượt này chứ không phải token cũ dùng lại.
5. **Hai người bấm "Điều tra" cùng một sự cố cùng lúc thì sao?** Database quyết định, không phải code. Chỉ một yêu cầu tạo được lần điều tra đang chạy, yêu cầu kia nhận 409. Tên người bấm lưu cùng dòng đó nên không lẫn được.
