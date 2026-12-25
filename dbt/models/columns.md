{# Nghĩa của từng cột, viết một lần rồi dùng lại ở mọi bảng bằng doc("tên"). #}

{% docs load_id %}Lần nạp đã đưa dòng này vào, tra được ở nhật ký nạp.{% enddocs %}
{% docs row_num %}Dòng thứ mấy trong file, đếm từ 1.{% enddocs %}
{% docs business_date %}Ngày của file chứa dòng này. Khác ngày trong nội dung thì tin cột này.{% enddocs %}

{% docs customer_id %}Mã khách hàng.{% enddocs %}
{% docs full_name %}Họ tên khách.{% enddocs %}
{% docs city %}Thành phố khách đang ở. Khách chuyển nhà thì nguồn gửi lại dòng mới.{% enddocs %}
{% docs created_at %}Lúc khách tạo tài khoản mua hàng.{% enddocs %}

{% docs product_id %}Mã sản phẩm.{% enddocs %}
{% docs product_name %}Tên sản phẩm.{% enddocs %}
{% docs category %}Nhóm hàng, ví dụ Điện tử hay Gia dụng.{% enddocs %}
{% docs list_price %}Giá niêm yết, đồng. Đổi giá thì nguồn gửi lại dòng mới.{% enddocs %}

{% docs order_id %}Mã đơn hàng.{% enddocs %}
{% docs order_date %}Ngày khách đặt hàng.{% enddocs %}
{% docs status %}completed là đã xong, cancelled là đã hủy. Đơn hủy không tính doanh thu.{% enddocs %}
{% docs total_amount %}Tiền của cả đơn do hệ thống bán hàng ghi, đồng.{% enddocs %}

{% docs line_no %}Dòng hàng thứ mấy trong đơn.{% enddocs %}
{% docs quantity %}Số lượng mua.{% enddocs %}
{% docs sold_price %}Giá một món lúc bán, đồng.{% enddocs %}
{% docs line_amount %}Số lượng nhân với giá lúc bán, đồng.{% enddocs %}

{% docs payment_id %}Mã lần thanh toán.{% enddocs %}
{% docs paid_at %}Lúc khách trả tiền.{% enddocs %}
{% docs payment_method %}Cách trả: card, cod, ewallet hoặc bank_transfer.{% enddocs %}
{% docs amount %}Số tiền khách đã trả, đồng.{% enddocs %}

{% docs valid_from %}Phiên bản này có hiệu lực từ ngày nào.{% enddocs %}
{% docs valid_to %}Hết hiệu lực từ ngày nào. Trống nghĩa là vẫn đang dùng.{% enddocs %}
{% docs is_current %}Có phải phiên bản đang dùng không.{% enddocs %}
