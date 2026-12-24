# Chạy và chấm đánh giá

Mọi lệnh `eval run` **xóa** dữ liệu trong `raw` và `ops` trước mỗi kịch bản. Kết quả lưu ở `eval` nên không mất.

## Trạng thái

| Phương pháp | Bộ chính (30 ca) | Bộ khó (38 ca) |
| --- | --- | --- |
| `rules` | đã chạy thật: 30/30 | đã chạy thật: 22/38 (lỗi thật 20/20, không phải lỗi 2/18) |
| `playbook` | đã chạy thật: 30/30 | đã chạy thật: 38/38, đúng 16/16 cặp |
| `llm_single` | chưa chạy, cần API key | chưa chạy |
| `agent` | chưa chấm điểm, mới chạy thử vài ca dev | chưa chấm điểm, mới chạy thử vài ca dev |

`rules` ở bộ khó đạt 11/19 trên dev và 11/19 trên holdout. Chấm theo cặp: đúng cả hai ca ở **0/16** cặp. Phần dev được chạy trước; luật, prompt và kịch bản đã commit rồi mới chạy holdout.

`playbook` cũng chạy dev trước (20/20 và 19/19), commit, rồi chạy holdout một lần (10/10 và 19/19). Nhưng người viết đã đọc tham số của các ca holdout từ trước, nên đừng gọi đây là kết quả trên ca chưa từng thấy.

### Chạy thử với LLM thật (25/12/2026)

Model `solar-pro-4` của Upstage, prompt `investigate_v2`, bốn ca dev. Mục đích là kiểm tra vòng lặp, **không phải chấm điểm**: mỗi cấu hình chỉ chạy một lần, và vòng lặp được sửa giữa chừng.

| Ca | Đáp án | Không suy luận | Suy luận `medium` |
| --- | --- | --- | --- |
| `s01` | nạp trùng | đúng | đúng |
| `s14` | đổi cấu trúc | đúng | đúng |
| `h03` | sai đơn vị | không có kết luận | không có kết luận; chạy lại sau khi ép nộp thì đúng |
| `h01` | không phải lỗi | sai: đổ cho sai đơn vị | không có kết luận; chạy lại vẫn không |

- Trước đó `s01` trượt vì agent dùng hết 10 bước mà không nộp. Đó là lý do lượt cuối nay chỉ còn công cụ nộp kết luận.
- `h01` và `h03` là một cặp có cùng cảnh báo. Ở `h01`, agent không so tổng đơn với tổng dòng hàng, là phép so phân biệt được hai ca.
- Mỗi ca tốn khoảng 0,007 đến 0,023 USD theo giá niêm yết, mất 24 đến 73 giây.

## Thứ tự chạy

Khai báo LLM trong `.env` trước. Mức suy luận (`LLM_REASONING_EFFORT`) được ghi kèm tên model, nên hai mức khác nhau là hai lượt riêng. Mỗi lượt gọi LLM đều tốn tiền, nên bắt đầu bằng một sự cố và xem số token.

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

   Muốn chỉnh prompt thì tạo file mới (ví dụ `investigate_v6.md`) và đổi `PROMPT_VERSION`, không sửa file cũ, vì kết quả đã lưu gắn với phiên bản prompt.

3. Khi đã chốt prompt thì commit, rồi chạy lượt cuối với đủ ca của từng bộ, **một lần**. Xem kết quả holdout rồi mà còn sửa prompt thì holdout không còn giá trị.

   ```powershell
   uv run datasteward eval run --suite main --method agent --split all --repeat 3
   ```
   ```powershell
   uv run datasteward eval run --suite main --method llm_single --split all --repeat 3
   ```
   ```powershell
   uv run datasteward eval run --suite hard --method agent --split all --repeat 3
   ```
   ```powershell
   uv run datasteward eval run --suite hard --method llm_single --split all --repeat 3
   ```

`--repeat 3` chạy mỗi kịch bản ba lần vì LLM không trả lời giống hệt nhau mỗi lần. Chi phí cũng gấp ba: một lượt `agent` đủ hai bộ là 204 cuộc điều tra. Muốn tiết kiệm thì chạy `--repeat 1` trước, sau đó thêm lần lặp vào đúng lượt đó bằng `--repeat 3 --resume <mã lượt>`. Khi chỉnh prompt trên dev thì một lần là đủ. `rules` và `playbook` không cần lặp.

Bị ngắt giữa chừng (hết quota, mất mạng) thì thêm `--resume <mã lượt>` vào đúng lệnh đó. Lỗi API không bị tính là đoán sai. Lượt đã chạy với prompt cũ thì không chạy tiếp được bằng prompt mới.

`rules` và `playbook` không cần API key. Muốn chúng hiện trên web thì chạy trên database của bạn:

```powershell
uv run datasteward eval run --suite main --method playbook --split all
```
```powershell
uv run datasteward eval run --suite hard --method playbook --split all
```

Xem kết quả ở trang Đánh giá trên web, hoặc:

```powershell
uv run datasteward eval report 1
```

## Cách chấm tự động

- **Đúng loại:** trùng loại lỗi trong đáp án.
- **Đúng bảng:** trùng bảng `raw` gốc. Trả lời bảng `staging` tính là sai.
- **Lỗi kép:** nêu đúng một trong hai lỗi là đạt, nhưng loại và bảng phải thuộc cùng một lỗi.
- **Cảnh báo giả:** phải trả lời `not_an_error`. Trả lời `inconclusive` là sai, vì bằng chứng có đủ. Lỡ kèm tên bảng thì không trừ điểm.

### Chấm theo cặp (chỉ bộ khó)

Một cặp gồm ca lỗi thật và ca không phải lỗi có cùng cảnh báo, cùng thuộc dev hoặc cùng thuộc holdout: 8 nhóm, 16 cặp.

| Kết quả của cặp | Nghĩa là |
| --- | --- |
| đúng cả hai | phân biệt được hai nguyên nhân |
| chỉ đúng ca lỗi thật | có xu hướng đổ lỗi cho dữ liệu |
| chỉ đúng ca không phải lỗi | có xu hướng bỏ sót lỗi |
| sai cả hai | không tìm ra gì |

Khi chạy lặp, lần thứ n của ca này ghép với lần thứ n của ca kia. Ca khuyến mãi và ca hai lỗi không có cặp nên không tính ở đây.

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
- Ở bộ khó, luôn ghi riêng số ca lỗi thật và số ca `not_an_error`. Một phương pháp luôn đổ lỗi cho dữ liệu vẫn đúng khoảng một nửa số ca, nên con số chính của bộ khó là số cặp đúng cả hai.
- Các lần lặp của cùng một kịch bản không phải là kịch bản mới. 38 ca chạy 3 lần vẫn chỉ là 38 ca, không phải 114 ca độc lập.
- Nói rõ `rules` đã đạt 30/30 ở bộ chính, và `playbook` đạt tối đa ở cả hai bộ.
- Không viết "agent thắng" nếu chỉ hơn `rules`. So với `playbook`, agent giỏi nhất cũng chỉ ngang điểm; cái đáng nói là nó đạt được bao nhiêu khi không được chỉ trước cách so.
- Token có hai loại giá. Tính tiền bằng cả `tokens` và `cache_read_tokens`.
- Ở bộ chính mỗi loại chỉ có 6 ca, nên lệch một ca là 17 điểm phần trăm. Không kết luận mạnh từ chênh lệch nhỏ.
