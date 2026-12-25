# Yêu cầu và use case

## Mục tiêu

Khi số liệu sai, giúp data engineer tìm ra nguyên nhân: loại lỗi, bảng gốc, bằng chứng và cách sửa. Nếu số liệu lạ nhưng dữ liệu đúng (ví dụ khuyến mãi) thì phải nói được là không phải lỗi.

## Tác nhân

| Tác nhân | Vai trò |
| --- | --- |
| Khách | chưa đăng nhập: xem được mọi trang, không thay đổi được gì |
| Data Engineer (DE) | vận hành pipeline, xử lý sự cố, chạy đánh giá |
| Data Analyst (DA) | xem dữ liệu hôm nay có tin được không |
| Scheduler | Dagster, chạy pipeline theo ngày |

Xem thì không cần đăng nhập. Điều tra, duyệt và đóng sự cố trên web thì phải đăng nhập (UC13). Ai có tài khoản cũng làm được cả ba việc: DE và DA là hai cách dùng, chưa phải hai loại quyền. Chế độ phát lại chỉ đọc nên không có tài khoản.

```mermaid
flowchart LR
  DE((DE)) --> UC3 & UC5 & UC6 & UC7 & UC8 & UC9 & UC10 & UC11
  DA((DA)) --> UC4 & UC5 & UC12
  K((Khách)) --> UC13
  UC6 & UC8 & UC11 -.->|cần| UC13
  S((Scheduler)) --> UC1 & UC2
  UC1[UC1 Nạp dữ liệu]
  UC2[UC2 Biến đổi và kiểm tra]
  UC3[UC3 Cấy lỗi]
  UC4[UC4 Xem tổng quan]
  UC5[UC5 Xem sự cố]
  UC6[UC6 Điều tra bằng agent]
  UC7[UC7 Theo dõi điều tra]
  UC8[UC8 Duyệt kết luận]
  UC9[UC9 Xem lineage]
  UC10[UC10 Đánh giá]
  UC11[UC11 Xử lý xong sự cố]
  UC12[UC12 Xem doanh thu]
  UC13[UC13 Đăng ký, đăng nhập]
  UC14[UC14 Quản lý tài khoản]
  DE & DA --> UC14
```

## Đặc tả

### UC1. Nạp dữ liệu
- **Đầu vào:** `data/incoming/YYYY-MM-DD/{customers,products,orders,order_items,payments}.csv`
- **Luồng chính:** tính checksum, ghi `ops.load_history`, nạp vào `raw`, chụp `ops.schema_snapshot`.
- **File đã sửa:** mỗi bảng, mỗi ngày chỉ có một lần nạp còn hiệu lực. File khác nội dung thì thay lần nạp cũ, lần cũ chuyển sang `replaced`. Ngày bị nạp trùng thì nạp lại cũng thay hết các bản thừa.
- **Ngoại lệ:** checksum đã nạp thì bỏ qua và ghi trạng thái `skipped`. File có cột lạ hoặc thiếu cột vẫn nạp được. File hỏng thì trạng thái `failed`, dữ liệu đang có giữ nguyên. File không dùng được thì lưu lý do và mở sự cố ở UC2, kể cả khi bản cũ vẫn còn.
- **Chấp nhận:** nạp cùng một file hai lần (không `--force`) không tăng số dòng.

### UC2. Biến đổi và kiểm tra
- **Luồng chính:** dbt build staging và mart, chạy các luật kiểm tra, ghi `ops.check_result`. Luật không đạt thì tạo `ops.incident`.
- **Quy tắc:** các cảnh báo cùng `business_date` gộp vào một sự cố. Chạy lại không tạo sự cố trùng: cảnh báo như cũ thì giữ trạng thái, khác đi thì mở lại, đạt hết thì đóng (UC11).
- **Báo tin:** sự cố mới hoặc cảnh báo khác lần trước thì gửi một tin tới webhook, nếu đã khai báo. Gửi không được thì ghi cảnh báo vào log, pipeline vẫn chạy xong.
- **Chấp nhận:** dữ liệu sạch thì không có sự cố nào.

### UC3. Cấy lỗi
- **Luồng chính:** DE chạy CLI, chọn kịch bản; hệ thống tạo file lỗi, chạy UC1 và UC2, ghi đáp án vào `eval`.
- **Chấp nhận:** cùng `seed` cho cùng dữ liệu. Tên file và log không tiết lộ loại lỗi.

### UC4. Xem tổng quan
- DA thấy trạng thái ngày mới nhất: số luật đạt và lỗi, sự cố đang mở, số dòng nạp theo ngày.

### UC5. Xem sự cố
- Danh sách lọc theo trạng thái và ngày. Chi tiết gồm luật lỗi, giá trị đo, các bảng báo cáo bị kéo theo, các lần điều tra.
- Nếu trước đây có sự cố với đúng bộ luật không đạt này và kết luận đã được xác nhận, hiện tối đa ba sự cố gần nhất kèm nguyên nhân.

### UC6. Điều tra bằng agent
- **Kích hoạt:** DE đã đăng nhập bấm "Điều tra", hoặc chạy CLI. Sự cố ghi lại ai đã bấm.
- **Luồng chính:** theo `04-agent-va-danh-gia.md`.
- **Ngoại lệ:** quá số bước hoặc token thì kết luận `inconclusive`. Lỗi API thì lần điều tra `failed` và được chạy lại. Một sự cố chỉ có một lần điều tra đang chạy.
- **Cảnh báo giả:** dữ liệu đúng, chỉ là kinh doanh khác ngày thường, thì kết luận `not_an_error`, không nêu bảng.
- **Chấp nhận:** mọi kết luận khác `inconclusive`, kể cả `not_an_error`, phải dẫn tới ít nhất một bước có thật.

### UC7. Theo dõi điều tra
- Web hiện từng bước ngay khi có (SSE). Tải lại trang không mất bước đã chạy.

### UC8. Duyệt kết luận
- DE đã đăng nhập chọn `confirmed` hoặc `rejected`, kèm ghi chú. Tên người duyệt hiện cạnh ý kiến. Hệ thống không tự sửa dữ liệu.
- Chép được báo cáo dạng Markdown để gửi bên cung cấp dữ liệu. Báo cáo ghi rõ kết luận đã có người duyệt hay chưa.

### UC9. Xem lineage
- Đồ thị cấp bảng từ `manifest.json` của dbt; đánh dấu bảng đang có luật lỗi và các bảng lấy dữ liệu từ đó.

### UC10. Đánh giá
- DE chạy bộ kịch bản cho bốn phương pháp: `agent`, `llm_single`, `rules`, `playbook`. Web hiện bảng so sánh.
- Web cũng cho biết độ tin cậy agent tự khai có khớp thực tế không, và người duyệt đã đồng ý bao nhiêu lần trên sự cố thật.
- Hai bộ kịch bản: `main` (30 ca, mỗi ca một lỗi) và `hard` (38 ca, cùng cảnh báo nhưng khác nguyên nhân). Báo cáo riêng, không cộng chung.

### UC11. Xử lý xong sự cố
- **Dữ liệu hỏng:** DE đặt file đúng vào `data/incoming` rồi chạy lại ngày đó. Mọi luật đạt thì sự cố tự chuyển sang `resolved`.
- **Dữ liệu đúng:** cảnh báo sẽ không bao giờ hết, nên DE đã đăng nhập tự đóng trên web và phải ghi lý do.
- **Quy tắc:** `confirmed` chỉ là đã biết nguyên nhân, sự cố vẫn đang mở. Lỗi quay lại thì sự cố mở lại.
- **Chấp nhận:** sau khi nạp lại file đúng, không còn dòng trùng ở `raw`, `staging`, `mart` và sự cố của ngày đó đã đóng.

### UC12. Xem doanh thu
- DA xem doanh thu và tiền đã thu theo ngày. Mỗi ngày ghi rõ: tin được, chưa tin được, hoặc chưa kiểm tra.
- **Quy tắc:** ngày còn sự cố chưa `resolved` là chưa tin được, không cộng vào tổng, và có đường dẫn tới sự cố.
- **Theo thành phố và nhóm hàng:** đơn tính cho nơi khách ở lúc mua. Khách chuyển nhà thì đơn cũ vẫn thuộc thành phố cũ.
- **Chấp nhận:** ngày mới nhất không có file đơn hàng vẫn hiện ra và bị đánh dấu. Cộng doanh thu mọi thành phố trong một ngày bằng đúng doanh thu ngày đó.

### UC13. Đăng ký, đăng nhập
- **Đăng ký:** khách điền họ tên, nơi làm việc, công việc, số điện thoại, email, mật khẩu và đồng ý cho lưu. Hệ thống gửi mã 6 số tới email. Gõ đúng mã thì mới có tài khoản, và được đăng nhập luôn.
- **Đăng nhập:** bằng email và mật khẩu, hoặc bằng Google nếu máy chủ đã khai báo khóa. Xong thì về đúng trang đang xem.
- **Quên mật khẩu:** nhận mã qua email rồi đặt mật khẩu mới. Mọi thiết bị đang đăng nhập bị đăng xuất.
- **Quy tắc:** mã dùng một lần, trong 10 phút, gõ sai 5 lần thì hỏng. Sai mật khẩu 5 lần trong 15 phút thì phải chờ. Web không cho biết một email đã có tài khoản hay chưa; điều đó chỉ nằm trong thư gửi tới chính email đó.
- **Chấp nhận:** chưa đăng nhập mà gọi thẳng API để điều tra, duyệt hay đóng sự cố thì nhận lỗi 401.

### UC14. Quản lý tài khoản
- Sửa thông tin, đổi mật khẩu, xem các thiết bị đang đăng nhập và đăng xuất từng cái, xóa hẳn tài khoản.
- **Chấp nhận:** xóa tài khoản thì mọi thông tin của người đó mất khỏi database. Các lần điều tra, duyệt và đóng sự cố vẫn còn, chỉ không còn tên.

## Yêu cầu phi chức năng

- `docker compose up` là chạy được trên máy mới.
- Tối đa 15 bước mỗi lần điều tra (thêm một lượt nếu kết luận ở lượt cuối bị từ chối), 10 giây mỗi truy vấn, 100 dòng mỗi kết quả.
- Mọi bước của agent đều được lưu.

## Ngoài phạm vi

Streaming và CDC, tự sửa dữ liệu, phân quyền theo vai trò, ML phát hiện bất thường, lineage cấp cột.
