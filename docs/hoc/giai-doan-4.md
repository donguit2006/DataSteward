# Giai đoạn 4: công cụ và vòng lặp agent

## Luồng xử lý

1. `start_investigation` tạo bản ghi `running`. Index một phần ở database bảo đảm mỗi sự cố chỉ có một lần đang chạy.
2. `describe_incident` gom ngày, các luật không đạt, danh sách bảng và cột thành tin nhắn đầu tiên.
3. Mỗi bước: gọi LLM → kiểm tra tham số bằng Pydantic → chạy công cụ → ghi `agent_step` → nối kết quả vào lịch sử.
4. Dừng khi `submit_conclusion` hợp lệ, hoặc hết bước hay token (`inconclusive`). Lỗi API thì `failed` và sự cố mở lại.

## File nên đọc

- `src/datasteward/agent/loop.py`: class `Investigation`, hàm `run` chỉ khoảng 20 dòng
- `src/datasteward/agent/tools.py` và `sql_guard.py`
- `src/datasteward/agent/llm.py`: interface và hai nhà cung cấp
- `src/datasteward/agent/prompts/investigate_v5.md`
- `tests/test_agent_loop.py`

## Lý do thiết kế

- **Schema công cụ sinh từ Pydantic.** LLM thấy mô tả gì thì code kiểm tra đúng cái đó.
- **`hypothesis` là tham số bắt buộc của công cụ.** Nhờ vậy LLM luôn phải nêu giả thuyết, và ta lưu được nó mà không phải phân tích văn bản tự do.
- **Lỗi trả lại cho LLM, không làm hỏng lần điều tra.** SQL sai hay kết luận thiếu bằng chứng trở thành kết quả lỗi để LLM tự sửa. Chỉ lỗi API hoặc lỗi code mới là `failed`.
- **Bằng chứng phải trỏ tới bước đã chạy thành công.** Đây là cách chống bịa rẻ nhất: code kiểm tra được.
- **Ba lớp bảo vệ SQL:** `sqlglot` (thông báo rõ), giao dịch chỉ đọc kèm timeout, quyền của role. Lớp cuối là ranh giới thật.
- **Lịch sử chỉ nối thêm.** Sửa tin nhắn cũ làm mất cache và làm hỏng khối suy luận của các model mới.
- **Trần token chỉ đếm token mới.** Lịch sử gửi lại ở mỗi lượt được đọc từ cache, xem `docs/hoc/giai-doan-11.md`.
- **`autocommit` khi chạy.** Mỗi bước hiện ra ngay cho web.

## Chạy thử

Chưa có API key thì đặt `LLM_PROVIDER=scripted` trong `.env`. Đây là client đi theo kịch bản viết sẵn, không phải LLM.

```powershell
uv run datasteward inject s01
```
```powershell
uv run datasteward investigate 1
```

## Câu hỏi phỏng vấn

1. **Agent khác một lần gọi LLM ở điểm nào?** LLM tự chọn bước tiếp theo dựa trên kết quả bước trước. Đổi lại tốn token hơn và cần giới hạn số bước.
2. **Prompt injection có thể xảy ra ở đâu?** Ở dữ liệu agent đọc, ví dụ tên khách hàng chứa câu lệnh. Prompt có nhắc, nhưng bảo vệ thật là agent chỉ có quyền đọc và kết luận phải do người duyệt.
3. **Vì sao không dùng LangChain?** Vòng lặp ngắn, tự viết thì hiểu rõ từng bước, dễ test và dễ lưu vết. Framework có ích khi cần nhiều tích hợp.
4. **Kiểm tra SQL bằng regex có được không?** Không đáng tin: chú thích, chuỗi, CTE chứa `DELETE` đều qua mặt được. Phân tích thành cây cú pháp chính xác hơn, nhưng vẫn cần quyền ở database.
5. **Test agent thế nào khi LLM không cho kết quả cố định?** Tách hai phần. Vòng lặp được test bằng LLM giả, cho kết quả cố định. Chất lượng của LLM thật đo bằng bộ đánh giá ở giai đoạn 5.
