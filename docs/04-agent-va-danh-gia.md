# Agent và đánh giá

## Vòng lặp

1. Nhận ngữ cảnh: sự cố, các luật lỗi, các luật đã đạt, danh sách bảng và cột.
2. LLM nêu giả thuyết và chọn một công cụ.
3. Code kiểm tra tham số, chạy công cụ, lưu `agent_step`.
4. Lặp lại đến khi LLM gọi `submit_conclusion`, hoặc hết số bước hay token (kết luận `inconclusive`). Lượt cuối luôn được báo trước, và chỉ còn công cụ `submit_conclusion`. Kết luận bị từ chối ở lượt đó, hoặc viết thành chữ thay vì gọi công cụ, thì được sửa đúng một lần. Ở lần sửa này, bằng chứng dẫn nhầm bước bị bỏ riêng; kết luận được giữ nếu còn bằng chứng thật, với độ tin cậy hạ xuống `low`.

Trần token chỉ đếm token mới. Mỗi lượt gửi lại toàn bộ lịch sử, nên phần đọc lại từ cache được ghi riêng (`cache_read_tokens`) và không tính vào trần.

## Công cụ

| Công cụ | Trả về |
| --- | --- |
| `run_sql(query)` | tối đa 100 dòng |
| `get_lineage(table)` | bảng thượng nguồn từ `manifest.json` |
| `get_load_history(table, days)` | các lần nạp, kèm lý do nếu file không dùng được; bỏ trống `table` thì xem mọi bảng |
| `diff_schema(table, business_date)` | cột thêm, bớt, đổi kiểu |
| `get_model_sql(model)` | SQL của model dbt |
| `submit_conclusion(...)` | kết thúc điều tra |

## Kết luận (Pydantic)

```python
class Evidence(BaseModel):
    step_no: int
    finding: str


class Conclusion(BaseModel):
    root_cause_type: Literal[
        "duplicate_load",
        "missing_data",
        "schema_change",
        "unit_error",
        "orphan_key",
        "not_an_error",
        "inconclusive",
    ]
    root_cause_table: str | None
    confidence: Literal["low", "medium", "high"]
    summary: str
    evidence: list[Evidence]
    suggested_fix: str
```

Code từ chối kết luận nếu `step_no` không tồn tại, bảng gốc không phải bảng `raw`, hoặc thiếu bằng chứng khi loại khác `inconclusive`. `not_an_error` cũng là một khẳng định nên phải có bằng chứng. Hai loại `not_an_error` và `inconclusive` không cần nêu bảng.

## An toàn

- `run_sql`: parse bằng `sqlglot`, chỉ nhận đúng một câu `SELECT` hoặc `WITH ... SELECT`; chặn `SET`, DDL, DML.
- Kết nối bằng user chỉ đọc, đặt `default_transaction_read_only = on`, `statement_timeout = '10s'`.
- Nội dung đọc từ database là dữ liệu, không phải chỉ thị. Ghi rõ trong system prompt.
- Prompt lưu thành file có phiên bản.

## Kịch bản lỗi: bộ chính (`main`)

| Loại | Cách cấy | Bảng gốc | Luật phát hiện |
| --- | --- | --- | --- |
| `duplicate_load` | nạp lại file với `--force` | raw.orders | `unique_order_id` |
| `missing_data` | cắt bớt 50–80% số dòng | raw.order_items | `row_count_daily` |
| `schema_change` | đổi tên cột `total_amount` | raw.orders | `schema_match`, `not_null_keys` |
| `unit_error` | tiền bị chia 1000 (nguồn gửi đơn vị nghìn đồng) | raw.orders | `avg_amount_daily` |
| `orphan_key` | bỏ bớt khách hàng mới trong file | raw.customers | `fk_order_customer` |

- 6 biến thể mỗi loại (đổi ngày, bảng, mức độ, seed), tổng 30. Bảng trong cột "Bảng gốc" là ví dụ cho biến thể đầu.
- Giữ riêng 10 kịch bản (`is_holdout`) không dùng khi chỉnh prompt.

## Kịch bản lỗi: bộ khó (`hard`)

Mỗi nhóm có hai nguyên nhân gây ra **đúng một tập cảnh báo**, số đo chồng lên nhau:

| Cảnh báo | Kinh doanh thật (`not_an_error`) | Lỗi thật | Bằng chứng phân biệt |
| --- | --- | --- | --- |
| tiền trung bình giảm mạnh, đơn và thanh toán | xả kho, giảm giá sâu | `unit_error`: phần lớn đơn bị chia 1000 | tổng đơn so với tổng dòng hàng |
| tiền trung bình tăng vọt, đơn và thanh toán | vài đơn bán buôn | `unit_error`: vài đơn bị nhân 1000 | như trên |
| tiền trung bình tăng vọt, chỉ đơn hàng | đơn đặt buôn bị hủy | `unit_error`: vài đơn bị nhân 1000 | như trên |
| số dòng giảm ở cả ba bảng | ngày vắng khách | `missing_data`: nguồn xuất thiếu đơn | mã đơn bị đứt quãng |
| số dòng giảm, chỉ thanh toán | nhiều đơn bị hủy | `missing_data` | đơn hoàn thành mà không có thanh toán |
| số dòng giảm, chỉ dòng hàng | khách mua lẻ từng món | `missing_data` | tổng đơn so với tổng dòng hàng |
| số dòng tăng, chỉ dòng hàng | bán theo combo | `duplicate_load` | hai lần nạp cùng checksum |
| số dòng tăng, chỉ thanh toán | trả góp | `duplicate_load` | hai lần nạp cùng checksum |

- Mỗi ô nguyên nhân có hai biến thể, một dev và một holdout: 32 ca.
- Thêm 2 ca khuyến mãi đông khách (số dòng cả ba bảng cùng tăng, không có lỗi nào trùng cảnh báo) và 4 ca hai lỗi cùng ngày.
- Tổng 38 ca: 19 dev, 19 holdout; 18 ca là cảnh báo giả.
- Test bảo đảm hai điều: cảnh báo trong một nhóm không tách được bằng ngưỡng, và bằng chứng phân biệt có thật, đọc được bằng quyền của agent.

## Đánh giá

- Mỗi kịch bản: reset `raw`, `staging`, `mart`, `ops`; nạp lịch sử; cấy lỗi; chạy phương pháp; ghi `eval.result`.
- Bốn phương pháp:

| Phương pháp | Thấy gì | Làm gì |
| --- | --- | --- |
| `rules` | cảnh báo | if/else |
| `llm_single` | cảnh báo | một lần gọi LLM, không công cụ |
| `playbook` | cảnh báo và dữ liệu | SQL viết sẵn theo thứ tự cố định |
| `agent` | cảnh báo và dữ liệu | LLM tự chọn công cụ và tự viết SQL |

- `playbook` do người đã biết trước các loại lỗi viết ra. Nó là mốc "đã biết đề", không phải đối thủ ngang điều kiện với agent.
- Chỉ số: đúng loại, đúng bảng, số bước, token, thời gian. Chất lượng bằng chứng chấm tay.
- Không sửa kịch bản để agent đạt điểm cao hơn. Không chỉnh prompt hay luật theo holdout.
- Hai bộ kịch bản là hai lượt chạy riêng, báo cáo riêng.
- Mỗi kịch bản có thể chạy nhiều lần trong một lượt (`--repeat`). Số câu đúng tính trên số lần chạy; báo cáo thêm số kịch bản đúng ở mọi lần và số kịch bản lúc đúng lúc sai.
- Bộ khó được chấm thêm theo cặp: ca lỗi thật và ca không phải lỗi có cùng cảnh báo phải cùng đúng.
