# Phần bổ sung: trang doanh thu

## Vấn đề

Pipeline tính doanh thu từng ngày nhưng web không hiện ở đâu. Người cần báo cáo phải tự truy vấn, và không biết ngày nào đang có sự cố. Họ có thể lấy đúng con số đang sai.

## Luồng xử lý

1. dbt tính `mart.agg_daily_revenue`: mỗi ngày một dòng, gồm `revenue` (từ dòng hàng của đơn hoàn thành) và `paid_amount` (từ thanh toán).
2. `GET /api/revenue` lấy các ngày gần nhất, ghép với `ops.incident` và `ops.check_result` để gắn độ tin cậy:

   | `trust` | Khi nào |
   | --- | --- |
   | `suspect` | ngày đó có sự cố chưa `resolved` |
   | `unchecked` | không có sự cố, nhưng cũng chưa kiểm tra lần nào |
   | `ok` | đã kiểm tra, không có sự cố hoặc sự cố đã xử lý xong |

3. Trang web vẽ cột theo độ tin cậy và đường tiền đã thu. Tổng chỉ cộng các ngày `ok`.

## File nên đọc

- `dbt/models/mart/agg_daily_revenue.sql`
- `src/datasteward/api/main.py`: `get_revenue`
- `web/src/pages/RevenuePage.tsx`
- `web/src/components/charts.tsx`: `RevenueChart`
- `tests/test_api_overview.py`: các test `test_revenue_*`

## Lý do thiết kế

- **Hai nguồn độc lập cho cùng một số.** Lỗi ở một nguồn thường không xảy ra ở nguồn kia, nên đặt cạnh nhau là thấy. Nhưng đây chỉ là dấu hiệu: bằng nhau chưa chắc đúng.
- **Dựa vào sự cố, không dựa vào luật.** Luật chỉ biết số liệu lạ. Người phụ trách mới biết lạ vì sai hay vì xả kho thật.
- **Hiện số kèm cảnh báo thay vì giấu.** Người xem cần biết có chuyện gì và bấm được tới sự cố.
- **Không chỉ dựa vào màu.** Cột chưa tin được có nhãn bằng chữ, danh sách riêng, và có bảng số để đọc.

## Chạy thử

```powershell
uv run datasteward demo --yes
```

Lệnh này xóa dữ liệu trong `raw` và `ops` rồi nạp lại dữ liệu mẫu. Mở trang **Doanh thu**: bốn ngày 16, 21, 26 và 30/10 có cột màu cam. Sửa sự cố theo README rồi tải lại trang, bốn cột đó trở lại bình thường.

## Câu hỏi phỏng vấn

1. **Vì sao không lưu độ tin cậy vào bảng `mart`?** Trạng thái sự cố đổi bất cứ lúc nào, còn `mart` chỉ đổi khi dbt chạy. Lưu lại thì có lúc trang vẫn báo sai dù sự cố đã xử lý xong.
2. **Ngày 26/10 có sự cố nhưng doanh thu bằng tiền đã thu, vì sao?** Lỗi nằm ở cột `total_amount` của đơn hàng. Doanh thu được tính từ dòng hàng nên không bị ảnh hưởng. Trang vẫn đánh dấu, vì xét theo ngày chứ không theo cột.
3. **Muốn chính xác hơn thì làm gì?** Dùng lineage: chỉ đánh dấu doanh thu khi bảng hoặc cột bị lỗi nằm phía trước nó. Đổi lại phải có lineage tới mức cột, và bỏ sót một đường là báo "tin được" nhầm.
4. **Ghép với bảng sự cố có làm lặp dòng không?** Không, vì `ops.incident.business_date` là duy nhất. Nếu ghép thẳng với `ops.check_result` thì mỗi ngày sẽ lặp theo số luật, nên phần đó dùng `NOT EXISTS`.
5. **Vì sao cần dòng cho cả ngày không có đơn?** Ngày trống có thể là file không tới. Thiếu dòng thì biểu đồ nối thẳng qua và không ai thấy. `dim_date` tạo đủ mọi ngày từ đơn đầu tiên tới đơn cuối cùng. Riêng ngày mới nhất không có đơn thì nằm ngoài khoảng đó, nên API dùng `FULL JOIN` với sự cố để ngày đó vẫn hiện ra.
