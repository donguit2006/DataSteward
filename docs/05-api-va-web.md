# API và Web

## REST API

| Method | Đường dẫn | Mô tả |
| --- | --- | --- |
| GET | `/api/health` | API còn sống |
| GET | `/api/overview` | trạng thái ngày mới nhất, số dòng theo ngày |
| GET | `/api/revenue?days=` | doanh thu và tiền đã thu theo ngày, mỗi ngày kèm độ tin cậy và sự cố; phần chia theo thành phố và nhóm hàng chỉ cộng các ngày tin được |
| GET | `/api/changes?limit=` | sản phẩm vừa đổi giá và khách vừa chuyển thành phố |
| GET | `/api/incidents?status=&date=` | danh sách, có phân trang |
| GET | `/api/incidents/{id}` | chi tiết, luật lỗi, các bảng báo cáo bị ảnh hưởng, các sự cố đã xác nhận có cùng cảnh báo (`similar`), các lần điều tra |
| POST | `/api/incidents/{id}/investigations` | bắt đầu điều tra, trả 202; 409 nếu đang chạy, đã xác nhận hoặc đã xử lý |
| PUT | `/api/incidents/{id}/resolution` | tự đóng sự cố không cần sửa dữ liệu, bắt buộc có lý do |
| GET | `/api/investigations/{id}` | kết luận và các bước |
| GET | `/api/investigations/{id}/events` | SSE: `step`, `done`, `failed` |
| PUT | `/api/investigations/{id}/review` | duyệt kết luận |
| GET | `/api/reviews/totals` | số lần người duyệt đồng ý và bác bỏ, theo model và phiên bản prompt |
| GET | `/api/lineage` | node và edge |
| GET | `/api/eval/runs` | danh sách lần đánh giá |
| GET | `/api/eval/runs/{id}` | kết quả từng kịch bản, kèm một câu kể chuyện đã thật sự xảy ra (`story`) |

Lỗi trả về dạng `{"error": {"code": "...", "message": "..."}}`.
Ở `REPLAY_MODE`, các lệnh POST và PUT trả 403.

## Màn hình

| Đường dẫn | Nội dung |
| --- | --- |
| `/` | trang đầu: câu chuyện tháng 10 bằng cảnh 3D cuộn được, câu đố hai ngày cùng cảnh báo, xem lại một lần điều tra thật, kết quả 38 ca khó, đường đi của dữ liệu, tốc độ tính lại, hỏi đáp |
| `/about` | hệ thống theo từng tầng, mỗi tầng có đường dẫn tới code; các lựa chọn và cái giá; những gì chưa làm được |
| `/login`, `/signup` | giao diện tài khoản. **Chưa nối với máy chủ**, không gửi hay lưu gì, và trang nói rõ điều đó |
| `/overview` | ngày mới nhất có tin được không, 30 ngày dựng thành 30 tháp đơn hàng, mọi sự cố chưa `resolved`, số dòng từng file |
| `/revenue` | doanh thu theo ngày, theo thành phố và nhóm hàng, đánh dấu ngày chưa tin được, thay đổi giá và nơi ở gần đây |
| `/incidents` | mỗi sự cố đang ở chặng nào, bảng có lọc |
| `/incidents/:id` | mỗi luật lỗi một hình, các bảng báo cáo không nên dùng, nút Điều tra, các bước theo thời gian, SQL có tô màu, kết luận, nút duyệt, cách xử lý hoặc lý do đã đóng, nút chép báo cáo, cảnh báo giống hệt từng gặp |
| `/lineage` | bản đồ các bảng (React Flow), bảng lỗi màu cam, nét đứt dẫn tới bảng bị kéo theo, bấm để xem chi tiết |
| `/evaluation` | so sánh bốn phương pháp, bộ chính và bộ khó tách riêng, xem lại từng ca, độ tin cậy agent tự khai so với thực tế, số lần người duyệt đồng ý |
| khác | báo không có trang này và chỉ lối ra |

## Yêu cầu giao diện

- Trang chi tiết sự cố là trọng tâm demo, làm kỹ nhất.
- Mỗi trang có trạng thái đang tải, rỗng và lỗi.
- Type của API sinh từ OpenAPI, không viết tay hai lần.
- Chạy tốt trên màn hình laptop, đọc được trên điện thoại.
- Một khối là một thứ đếm được. Khối cam là sai hoặc chưa tin được, và luôn đi kèm chữ.
- Dùng được bằng bàn phím. Người tắt chuyển động trong hệ điều hành thì trang không có hoạt ảnh.
- Trang đầu đọc được trọn vẹn khi máy không có WebGL.
