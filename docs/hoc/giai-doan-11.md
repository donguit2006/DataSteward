# Phần bổ sung: chuẩn bị trước khi chạy LLM thật

## Vấn đề

1. **Trần token cắt sai chỗ.** API của LLM không nhớ gì, nên mỗi lượt phải gửi lại toàn bộ lịch sử. Nếu mỗi lượt thêm 4.000 token thì tổng token vào sau 7 lượt đã là 4 + 8 + ... + 28 = 112 nghìn, vượt trần 100.000, dù nội dung mới chỉ có 28 nghìn. Agent bị cắt mà không được báo, và bị chấm là sai.
2. **Thiếu một đối chứng.** `rules` thua ở bộ khó vì không được đọc dữ liệu. Vậy nếu cho đọc dữ liệu mà không cần LLM thì sao?

## Luồng xử lý

**Trần token:** client tách `cache_read_tokens` khỏi `input_tokens` → vòng lặp cộng phần còn lại vào `new_tokens` → nếu lượt tới có thể chạm trần thì nhắc "lượt cuối" → hết lượt đó mà chưa kết luận thì `inconclusive`.

**`playbook`**, dừng ở dấu hiệu đầu tiên:

1. File đổi cấu trúc hoặc không có file?
2. Cùng một file nạp nhiều lần (trùng checksum)?
3. Đơn, dòng hàng và thanh toán có khớp nhau không? Mã đơn có bị đứt quãng không?
4. Đơn có trỏ tới khách không tồn tại không?
5. Không thấy gì: `not_an_error`.

## File nên đọc

- `src/datasteward/evaluation/playbook.py`: câu SQL `MISMATCHES` là phần chính
- `src/datasteward/agent/loop.py`: `run` và `_count_tokens`
- `tests/test_playbook.py`, và các test có chữ `token` trong `tests/test_agent_loop.py`

## Lý do thiết kế

- **Sửa trước khi có số.** Đổi cách đo sau khi thấy điểm thì không ai tin được điểm mới.
- **`playbook` dùng user của agent.** Nếu nó đọc được nhiều hơn thì so sánh không còn nghĩa.
- **Một câu `FULL JOIN` thay cho nhiều truy vấn.** Ba bảng cùng kể về một đơn hàng, nên thiếu ở đâu thì lộ ra ở đó.
- **Thứ tự xét quan trọng.** File đơn hàng sai thì các phép so phía sau lệch theo, nên phải xét đơn hàng trước.

## Chạy thử

`eval run` xóa dữ liệu trong `raw` và `ops`. `playbook` không cần API key.

```powershell
uv run datasteward eval run --suite hard --method playbook --split dev
```

## Câu hỏi phỏng vấn

1. **Vài câu SQL đã giải được thì cần agent làm gì?** `playbook` chỉ đúng với lỗi đã biết trước, vì người viết đã biết phải so cái gì. Điều cần đo là agent có tự tìm ra phép so đó không. Nếu lỗi luôn lặp lại đúng vài dạng thì nên dùng SQL: rẻ, nhanh, luôn cho cùng kết quả.
2. **Vậy agent phải đạt bao nhiêu thì đáng?** Trên hai bộ này `playbook` đã đúng 68/68, nên agent giỏi nhất cũng chỉ ngang điểm. Muốn thấy lợi thế thật thì phải thử loại lỗi mà `playbook` chưa được viết cho. Dự án chưa có bộ đề đó.
3. **Vì sao token cache không tính vào trần mà vẫn phải ghi lại?** Trần dùng để chặn việc kéo về quá nhiều nội dung mới. Còn khi tính tiền thì phần cache vẫn mất phí, chỉ là rẻ hơn, nên phải ghi riêng.
4. **Vì sao không bỏ trần token, chỉ giữ giới hạn số bước?** Một bước có thể trả về 100 dòng rất dài. Số bước không chặn được chi phí của trường hợp đó.
5. **Người viết `playbook` đã xem holdout thì điểm holdout còn nghĩa gì?** Chỉ cho biết câu SQL chạy đúng trên ca khác số liệu, không cho biết nó xử lý được dạng lỗi mới. Vì vậy phải ghi rõ khi báo cáo.
