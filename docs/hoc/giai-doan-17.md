# Phần bổ sung: lịch sử khách hàng và sản phẩm

## Vấn đề

Khách ở Huế mua hàng tháng 9, tháng 10 chuyển ra Hà Nội. Báo cáo "doanh thu theo thành phố" của tháng 9 phải tính đơn đó cho đâu?

Nếu bảng khách hàng chỉ giữ thông tin mới nhất thì đơn tháng 9 bỗng nhảy sang Hà Nội. Báo cáo cũ tự đổi số, dù không ai sửa đơn hàng nào.

Cách xử lý quen thuộc tên là **SCD loại 2** (*slowly changing dimension*): không ghi đè, mà thêm một dòng mới và ghi rõ mỗi dòng có hiệu lực từ ngày nào tới ngày nào.

| customer_id | city | valid_from | valid_to | is_current |
| --- | --- | --- | --- | --- |
| 7 | Huế | 01/09 | 12/10 | false |
| 7 | Hà Nội | 12/10 | | true |

`valid_to` là ngày **bắt đầu** của dòng sau, không tính ngày đó. Nhờ vậy hai dòng không bao giờ cùng hiệu lực trong một ngày.

## Luồng xử lý

1. File khách hàng và sản phẩm mỗi ngày gồm bản ghi mới và bản ghi vừa đổi. Tất cả nằm trong `raw`, không ghi đè.
2. `dim_customer_history` và `dim_product_history` xếp các bản ghi theo ngày, bỏ những lần gửi lại y như cũ, rồi tính ngày hết hiệu lực bằng hàm cửa sổ `lead`.
3. `dim_customer` và `dim_product` chỉ còn là các dòng `is_current`.
4. `agg_daily_sales` ghép mỗi dòng hàng với phiên bản đang có hiệu lực **vào ngày bán**, ra doanh thu theo ngày, thành phố và nhóm hàng.
5. Trang Doanh thu hiện hai biểu đồ này và danh sách sản phẩm vừa đổi giá, khách vừa chuyển nơi ở.

## File nên đọc

- `dbt/models/mart/dim_customer_history.sql`
- `dbt/models/mart/agg_daily_sales.sql`
- `dbt/macros/build_range.sql`: tham số `onward`
- `tests/test_dbt.py`: `test_sales_use_the_city_at_the_time_of_purchase`

## Lý do thiết kế

- **Không dùng `dbt snapshot`,** dù đó là tính năng dbt làm sẵn cho việc này. Snapshot ghi theo *lúc chạy lệnh*. Nạp bù file của tuần trước thì nó ghi là hôm nay mới đổi. Ở đây `raw` giữ đủ mọi bản ghi kèm ngày của file, nên tính lại từ đầu lúc nào cũng ra đúng.
- **Sửa một ngày thì phải tính lại cả các ngày sau.** Các bảng fact khác chỉ cần tính lại đúng ngày đó. Riêng `agg_daily_sales` thì không: sửa thành phố của khách ở ngày 2 làm đổi cả doanh thu ngày 4. Vì vậy nó tính từ ngày bắt đầu trở đi.
- **Bỏ bản ghi gửi lại y như cũ.** Nếu không, mỗi lần nguồn gửi lại là thêm một "phiên bản" không có gì khác.

## Chạy thử

```powershell
docker compose exec api datasteward demo --yes
```

Mở trang **Doanh thu**, kéo xuống phần "Khách vừa chuyển nơi ở". Xem lịch sử của những khách đã chuyển:

```sql
SELECT customer_id, city, valid_from, valid_to, is_current
FROM mart.dim_customer_history
WHERE customer_id IN (SELECT customer_id FROM mart.dim_customer_history WHERE NOT is_current)
ORDER BY customer_id, valid_from;
```

## Câu hỏi phỏng vấn

1. **SCD loại 1 và loại 2 khác nhau thế nào?** Loại 1 ghi đè, chỉ còn giá trị mới nhất. Loại 2 thêm dòng và giữ lịch sử. Dùng loại 1 khi giá trị cũ là sai (sửa lỗi chính tả), loại 2 khi giá trị cũ từng đúng (chuyển nhà, đổi giá).
2. **Vì sao điều kiện ghép là `>= valid_from` và `< valid_to`, không dùng `BETWEEN`?** `BETWEEN` tính cả hai đầu. Ngày chuyển nhà sẽ khớp cả dòng cũ và dòng mới, doanh thu ngày đó bị nhân đôi.
3. **Làm sao biết phép ghép không làm mất hay nhân đôi doanh thu?** So tổng của `agg_daily_sales` với `agg_daily_revenue` theo từng ngày. Test làm đúng việc này trên 14 ngày.
4. **Khi nào nên dùng `dbt snapshot`?** Khi nguồn ghi đè và mình không giữ bản cũ, ví dụ đọc thẳng bảng `customers` của ứng dụng. Lúc đó không chụp lại thì mất lịch sử.
5. **Trên dòng hàng đã có `unit_price`, sao còn cần lịch sử giá?** Giá trên dòng hàng là giá đã bán. Giá niêm yết có thể khác vì khuyến mãi. Có cả hai mới tính được đã giảm bao nhiêu.
