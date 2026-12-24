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
| GET | `/api/eval/runs/{id}` | kết quả từng kịch bản |

Lỗi trả về dạng `{"error": {"code": "...", "message": "..."}}`.
Ở `REPLAY_MODE`, các lệnh POST và PUT trả 403.

## Màn hình

| Đường dẫn | Nội dung |
| --- | --- |
| `/` | ngày mới nhất có tin được không, dải 30 ngày, biểu đồ số dòng, mọi sự cố chưa `resolved` |
| `/revenue` | doanh thu theo ngày, theo thành phố và nhóm hàng, đánh dấu ngày chưa tin được, thay đổi giá và nơi ở gần đây |
| `/incidents` | bảng có lọc |
| `/incidents/:id` | luật lỗi, các bảng báo cáo không nên dùng, cảnh báo giống hệt từng gặp, cách xử lý hoặc lý do đã đóng, nút Điều tra, dòng thời gian các bước, SQL có tô màu, kết luận, nút duyệt, nút chép báo cáo |
| `/lineage` | đồ thị React Flow, bảng lỗi có gạch chéo, bảng bị kéo theo có viền đứt, bấm để xem chi tiết |
| `/evaluation` | so sánh bốn phương pháp, bộ chính và bộ khó tách riêng, độ tin cậy agent tự khai so với thực tế, xem lại từng ca sai, số lần người duyệt đồng ý |

## Yêu cầu giao diện

- Trang chi tiết sự cố là trọng tâm demo, làm kỹ nhất.
- Mỗi trang có trạng thái đang tải, rỗng và lỗi.
- Type của API sinh từ OpenAPI, không viết tay hai lần.
- Chạy tốt trên màn hình laptop; mobile không thuộc MVP.
- Trạng thái thể hiện bằng cả màu và chữ.
