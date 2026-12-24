# API và Web

## REST API

| Method | Đường dẫn | Mô tả |
| --- | --- | --- |
| GET | `/api/health` | API còn sống |
| GET | `/api/overview` | trạng thái ngày mới nhất, số dòng theo ngày |
| GET | `/api/revenue?days=` | doanh thu và tiền đã thu theo ngày, mỗi ngày kèm độ tin cậy và sự cố |
| GET | `/api/incidents?status=&date=` | danh sách, có phân trang |
| GET | `/api/incidents/{id}` | chi tiết, luật lỗi, các lần điều tra |
| POST | `/api/incidents/{id}/investigations` | bắt đầu điều tra, trả 202; 409 nếu đang chạy, đã xác nhận hoặc đã xử lý |
| PUT | `/api/incidents/{id}/resolution` | tự đóng sự cố không cần sửa dữ liệu, bắt buộc có lý do |
| GET | `/api/investigations/{id}` | kết luận và các bước |
| GET | `/api/investigations/{id}/events` | SSE: `step`, `done`, `failed` |
| PUT | `/api/investigations/{id}/review` | duyệt kết luận |
| GET | `/api/lineage` | node và edge |
| GET | `/api/eval/runs` | danh sách lần đánh giá |
| GET | `/api/eval/runs/{id}` | kết quả từng kịch bản |

Lỗi trả về dạng `{"error": {"code": "...", "message": "..."}}`.
Ở `REPLAY_MODE`, các lệnh POST và PUT trả 403.

## Màn hình

| Đường dẫn | Nội dung |
| --- | --- |
| `/` | thẻ trạng thái, biểu đồ số dòng và kết quả kiểm tra theo ngày, mọi sự cố chưa `resolved` |
| `/revenue` | doanh thu theo ngày, đánh dấu ngày chưa tin được, đường dẫn tới sự cố |
| `/incidents` | bảng có lọc |
| `/incidents/:id` | luật lỗi, cách xử lý hoặc lý do đã đóng, nút Điều tra, dòng thời gian các bước, SQL có tô màu, kết luận, nút duyệt |
| `/lineage` | đồ thị React Flow, bảng lỗi tô đỏ, bấm để xem chi tiết |
| `/evaluation` | so sánh bốn phương pháp, bộ chính và bộ khó tách riêng, xem lại từng ca sai |

## Yêu cầu giao diện

- Trang chi tiết sự cố là trọng tâm demo, làm kỹ nhất.
- Mỗi trang có trạng thái đang tải, rỗng và lỗi.
- Type của API sinh từ OpenAPI, không viết tay hai lần.
- Chạy tốt trên màn hình laptop; mobile không thuộc MVP.
- Trạng thái thể hiện bằng cả màu và chữ.
