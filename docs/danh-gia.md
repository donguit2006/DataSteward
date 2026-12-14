# Chạy và chấm đánh giá

Mọi lệnh `eval run` **xóa** dữ liệu trong `raw` và `ops` trước mỗi kịch bản. Kết quả lưu ở `eval` nên không mất.

## Trạng thái

| Phương pháp | Bộ chính (30 ca) | Bộ khó (38 ca) |
| --- | --- | --- |
| `rules` | đã chạy thật: 30/30 | đã chạy thật: 22/38 (lỗi thật 20/20, không phải lỗi 2/18) |
| `llm_single` | chưa chạy, cần API key | chưa chạy |
| `agent` | chưa chạy, cần API key | chưa chạy |

`rules` ở bộ khó đạt 11/19 trên dev và 11/19 trên holdout. Phần dev được chạy trước; luật, prompt và kịch bản đã commit rồi mới chạy holdout.

## Thứ tự chạy

Khai báo LLM trong `.env` trước. Mỗi lượt gọi LLM đều tốn tiền, nên bắt đầu bằng một sự cố và xem số token.

1. Thử một ca:

   ```powershell
   uv run datasteward inject s01 --yes
   ```
   ```powershell
   uv run datasteward investigate 1
   ```

2. Chạy nhóm được phép dùng khi chỉnh prompt (bộ chính 20 ca, bộ khó 19 ca):

   ```powershell
   uv run datasteward eval run --suite main --method agent --split dev
   ```
   ```powershell
   uv run datasteward eval run --suite hard --method agent --split dev
   ```

   Muốn chỉnh prompt thì tạo file mới (`investigate_v3.md`) và đổi `PROMPT_VERSION`, không sửa file cũ, vì kết quả đã lưu gắn với phiên bản prompt.

3. Khi đã chốt prompt thì commit, rồi chạy lượt cuối với đủ ca của từng bộ, **một lần**. Xem kết quả holdout rồi mà còn sửa prompt thì holdout không còn giá trị.

   ```powershell
   uv run datasteward eval run --suite main --method agent --split all
   ```
   ```powershell
   uv run datasteward eval run --suite main --method llm_single --split all
   ```
   ```powershell
   uv run datasteward eval run --suite hard --method agent --split all
   ```
   ```powershell
   uv run datasteward eval run --suite hard --method llm_single --split all
   ```

Bị ngắt giữa chừng (hết quota, mất mạng) thì thêm `--resume <mã lượt>` vào đúng lệnh đó. Lỗi API không bị tính là đoán sai.

Xem kết quả ở trang Đánh giá trên web, hoặc:

```powershell
uv run datasteward eval report 1
```

## Cách chấm tự động

- **Đúng loại:** trùng loại lỗi trong đáp án.
- **Đúng bảng:** trùng bảng `raw` gốc. Trả lời bảng `staging` tính là sai.
- **Lỗi kép:** nêu đúng một trong hai lỗi là đạt, nhưng loại và bảng phải thuộc cùng một lỗi.
- **Cảnh báo giả:** phải trả lời `not_an_error`. Trả lời `inconclusive` là sai, vì bằng chứng có đủ. Lỡ kèm tên bảng thì không trừ điểm.

## Chấm tay chất lượng bằng chứng

Việc này phải do người làm. Đọc từng ca trên web, cho điểm ba mục:

| Mục | 0 | 1 | 2 |
| --- | --- | --- | --- |
| Bằng chứng có thật | số liệu không có trong bước được dẫn | đúng một phần | đúng hết |
| Bằng chứng đủ | không chứng minh được kết luận | còn cách giải thích khác | loại được cách giải thích khác |
| Cách sửa | sai hoặc chung chung | đúng hướng | làm theo được ngay |

Ghi điểm vào cột ghi chú khi duyệt, hoặc một bảng riêng. Với lỗi kép, ghi thêm agent có nhắc đủ hai lỗi không.

## Khi viết kết quả

- Ghi tên model, phiên bản prompt, ngày chạy.
- Báo cáo riêng bộ chính và bộ khó, riêng nhóm holdout, không cộng chung.
- Ở bộ khó, luôn ghi riêng số ca lỗi thật và số ca `not_an_error`. Một phương pháp luôn đổ lỗi cho dữ liệu vẫn đúng khoảng một nửa số ca.
- Nói rõ `rules` đã đạt 30/30 ở bộ chính.
- Ở bộ chính mỗi loại chỉ có 6 ca, nên lệch một ca là 17 điểm phần trăm. Không kết luận mạnh từ chênh lệch nhỏ.
