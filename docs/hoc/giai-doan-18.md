# Phần bổ sung: lỗi lan tới đâu và dữ liệu thật

Phần giao diện từng viết ở đây đã được làm lại từ đầu, xem [giai-doan-21.md](giai-doan-21.md). Ý chính vẫn giữ: người mở trang chỉ có một câu hỏi, **số hôm nay dùng được không?**

## Lỗi lan tới đâu

Thanh toán bị sai thì `fct_payment` và `agg_daily_revenue` sai theo, dù hai bảng đó không có luật nào báo. API đi ngược sơ đồ của dbt từ mỗi bảng: gặp một bảng đang lỗi ở phía trước thì bảng này bị ảnh hưởng.

- Trang Đường đi: bảng lỗi là khối cam, nét đứt màu cam dẫn tới các bảng bị kéo theo.
- Trang sự cố: ghi thẳng các bảng báo cáo không nên dùng số của ngày đó.

File nên đọc: `src/datasteward/lineage.py` (`upstream_of`), `src/datasteward/api/main.py` (`_mart_tables_after`).

## Dữ liệu thật: bộ nhập Olist

Dữ liệu sinh ra bằng code luôn "ngoan": ngày nào cũng 210 đến 290 đơn. Muốn biết các ngưỡng cảnh báo có hợp lý không thì phải thử với dữ liệu thật.

`src/datasteward/generator/olist.py` đọc bộ dữ liệu bán hàng của Olist rồi chia thành file mỗi ngày, đúng dạng mà pipeline đang nhận. Từ bước nạp trở đi không phải sửa gì. Cách tải và chạy: [docs/du-lieu-that.md](../du-lieu-that.md).

Những chỗ dữ liệu thật khác dữ liệu sinh ra:

| Olist | Dự án cần | Cách đổi |
| --- | --- | --- |
| Mã là chuỗi 32 ký tự | Mã là số | Đánh số theo lần xuất hiện đầu tiên |
| Mỗi đơn một `customer_id` | Một người một mã | Dùng `customer_unique_id` |
| Mỗi món một dòng | Có cột số lượng | Gộp các món giống nhau trong đơn |
| Tiền khách trả gồm phí vận chuyển | Tổng đơn bằng tổng dòng hàng | Thêm một dòng "Phí vận chuyển" |
| Tiền real Brazil | VND | Nhân một tỷ giá cố định |

## Câu hỏi phỏng vấn

1. **Vì sao đổi dữ liệu Olist sang dạng có sẵn mà không viết pipeline riêng?** Mọi bước sau chỉ biết một dạng đầu vào. Thêm nguồn mới thì chỉ thêm một bộ chuyển đổi, phần còn lại không phải test lại.
2. **Nếu dùng nhầm `customer_id` của Olist thì sao?** Không có lỗi nào hiện ra, nhưng khách nào cũng chỉ mua một lần. Số khách quay lại bằng 0, là dấu hiệu để nghi ngờ.
3. **Vì sao thêm dòng phí vận chuyển thay vì trừ phí khỏi thanh toán?** Trừ đi là sửa số tiền khách đã trả. Thêm dòng thì giữ nguyên số gốc, và vẫn tách được phí ra khi xem theo nhóm hàng.
4. **Test bộ nhập thế nào khi chưa có file thật?** Tự soạn vài đơn đúng dạng gốc, mỗi đơn một tình huống: khách chuyển nhà, đơn hủy, mua hai món giống nhau, trả bằng hai cách, đơn nằm ngoài khoảng ngày.
5. **Vì sao không chỉ dùng màu để báo trạng thái?** Khoảng 8% nam giới khó phân biệt đỏ và xanh lá. Vì vậy trạng thái luôn đi kèm chữ.
