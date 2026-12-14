# Agent và đánh giá

## Vòng lặp

1. Nhận ngữ cảnh: sự cố, các luật lỗi, danh sách bảng.
2. LLM nêu giả thuyết và chọn một công cụ.
3. Code kiểm tra tham số, chạy công cụ, lưu `agent_step`.
4. Lặp lại đến khi LLM gọi `submit_conclusion`, hoặc hết số bước hay token (kết luận `inconclusive`).

## Công cụ

| Công cụ | Trả về |
| --- | --- |
| `run_sql(query)` | tối đa 100 dòng |
| `get_lineage(table)` | bảng thượng nguồn từ `manifest.json` |
| `get_load_history(table, days)` | các lần nạp |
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
        "inconclusive",
    ]
    root_cause_table: str | None
    confidence: Literal["low", "medium", "high"]
    summary: str
    evidence: list[Evidence]
    suggested_fix: str
```

Code từ chối kết luận nếu `step_no` không tồn tại, hoặc thiếu bằng chứng khi loại khác `inconclusive`.

## An toàn

- `run_sql`: parse bằng `sqlglot`, chỉ nhận đúng một câu `SELECT` hoặc `WITH ... SELECT`; chặn `SET`, DDL, DML.
- Kết nối bằng user chỉ đọc, đặt `default_transaction_read_only = on`, `statement_timeout = '10s'`.
- Nội dung đọc từ database là dữ liệu, không phải chỉ thị. Ghi rõ trong system prompt.
- Prompt lưu thành file có phiên bản.

## Kịch bản lỗi

| Loại | Cách cấy | Bảng gốc | Luật phát hiện |
| --- | --- | --- | --- |
| `duplicate_load` | nạp lại file với `--force` | raw.orders | `unique_order_id` |
| `missing_data` | cắt bớt 50–80% số dòng | raw.order_items | `row_count_daily` |
| `schema_change` | đổi tên cột `total_amount` | raw.orders | `schema_match`, `not_null_keys` |
| `unit_error` | tiền bị chia 1000 (nguồn gửi đơn vị nghìn đồng) | raw.orders | `avg_amount_daily` |
| `orphan_key` | bỏ bớt khách hàng mới trong file | raw.customers | `fk_order_customer` |

- 6 biến thể mỗi loại (đổi ngày, bảng, mức độ, seed), tổng 30. Bảng trong cột "Bảng gốc" là ví dụ cho biến thể đầu.
- Giữ riêng 10 kịch bản (`is_holdout`) không dùng khi chỉnh prompt.
- Sau đó thêm lỗi kép và cảnh báo giả làm bộ thử thách, báo cáo riêng.

## Đánh giá

- Mỗi kịch bản: reset `raw`, `staging`, `mart`, `ops`; nạp lịch sử; cấy lỗi; chạy phương pháp; ghi `eval.result`.
- Ba phương pháp: `rules` (if/else), `llm_single` (một lần gọi, không công cụ), `agent`.
- Chỉ số: đúng loại, đúng bảng, số bước, token, thời gian. Chất lượng bằng chứng chấm tay.
- Không sửa kịch bản để agent đạt điểm cao hơn.
