# Chạy và chấm đánh giá

Mọi lệnh `eval run` **xóa** dữ liệu trong `raw` và `ops` trước mỗi kịch bản. Kết quả lưu ở `eval` nên không mất.

## Kết quả chính thức (25/12/2026)

Model `solar-pro-4` của Upstage, suy luận `medium`, tối đa 15 bước, prompt `investigate_v5` và `single_v3`, đã commit trước khi chạy holdout. Mỗi ca chạy **một lần**. Kết quả từng ca: [ket-qua/2026-12-25.csv](ket-qua/2026-12-25.csv).

| | `rules` | `playbook` | `llm_single` | `agent` |
| --- | :-: | :-: | :-: | :-: |
| **Bộ chính** (30 ca) | 30 | 30 | 24 | 28 |
| – dev (20) | 20 | 20 | 16 | 18 |
| – holdout (10) | 10 | 10 | 8 | 10 |
| **Bộ khó** (38 ca) | 22 | 38 | 21 | 30 |
| – dev (19) | 11 | 19 | 10 | 16 |
| – holdout (19) | 11 | 19 | 11 | 14 |
| – ca có lỗi thật (20) | 20 | 20 | 17 | 19 |
| – ca `not_an_error` (18) | 2 | 18 | 4 | 11 |
| **Cặp đúng cả hai** (16) | 0 | 16 | 2 | 8 |
| – cặp holdout (8) | 0 | 8 | 1 | 3 |
| Chỉ đúng ca lỗi thật | 16 | 0 | 11 | 7 |
| Chỉ đúng ca không phải lỗi | 0 | 0 | 0 | 1 |
| Số bước trung bình | 0 | 0 | 1 | 11 |
| Thời gian mỗi ca | dưới 0,1 giây | dưới 0,1 giây | 21 giây | 60 giây |
| Tiền mỗi ca (giá niêm yết) | 0 | 0 | 0,002 USD | 0,025 USD |

### Agent sai ở đâu

| Ca | Đáp án | Agent trả lời |
| --- | --- | --- |
| `s25`, `s28` | khóa mồ côi ở `raw.customers` | thiếu dữ liệu ở `raw.customers` |
| `h02`, `h05` | không phải lỗi | sai đơn vị ở `raw.order_items` |
| `h09`, `h10` | không phải lỗi | khóa mồ côi ở `raw.orders` |
| `h21` | không phải lỗi | thiếu dữ liệu ở `raw.order_items` |
| `h26`, `h30` | không phải lỗi | chưa kết luận được |
| `h16` | thiếu dữ liệu ở cả ba bảng giao dịch | không phải lỗi |

### Nói được gì và không nói được gì

- **Agent hơn `rules` và `llm_single` ở bộ khó.** So từng ca: 9 ca chỉ agent đúng, 1 ca chỉ `rules` đúng. Với `llm_single` là 11 và 2. Chênh như vậy khó do may rủi (kiểm định dấu, p khoảng 0,02 cho cả hai, nếu coi các ca là độc lập; thật ra 32 ca đi theo cặp nên hãy đọc con số này dè dặt).
- **Agent không hơn `rules` ở bộ chính,** và thua `playbook` ở cả hai bộ.
- **Nó mới phân biệt được một nửa số cặp.** Ở 7 cặp, nó đúng ca lỗi thật nhưng sai ca kinh doanh thật, tức vẫn nghiêng về đổ lỗi cho dữ liệu.
- **Kết quả dao động.** 39 ca dev được chạy hai lần với đúng cấu hình này: lần đầu đúng 37, lần sau đúng 34, và có 3 ca đổi kết quả. Bảng trên lấy lần sau, là lần chạy chính thức.
- **Độ tin cậy tự khai:** "cao" thì đúng 55/62, "trung bình" thì đúng 3/6.
- **Chưa đo:** chất lượng lời giải thích (cần người chấm tay, xem bên dưới), model khác, và dữ liệu thật. 17 trên 68 kết luận có lẫn từ tiếng Trung, Hàn hoặc Nga dù prompt yêu cầu tiếng Việt.

Các lần chỉnh trước đó trên phần dev nằm ở [hoc/giai-doan-19.md](hoc/giai-doan-19.md).

### Thứ tự đã làm

Mọi phương pháp đều chạy dev trước, commit luật và prompt, rồi mới chạy holdout một lần. Riêng `playbook`: người viết đã đọc tham số của các ca holdout từ trước, nên đừng gọi đây là kết quả trên ca chưa từng thấy.

Sau lượt này holdout đã lộ. Muốn chỉnh prompt tiếp thì vẫn chỉ được xem dev, và khi báo cáo phải nói rõ đây không còn là lần đầu chạy holdout.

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
- Nói rõ `rules` đạt 30/30 ở bộ chính, hơn agent, và `playbook` đạt tối đa ở cả hai bộ.
- Không viết "agent thắng" nếu chỉ hơn `rules`. So với `playbook`, agent giỏi nhất cũng chỉ ngang điểm; cái đáng nói là nó đạt được bao nhiêu khi không được chỉ trước cách so.
- Token có hai loại giá. Tính tiền bằng cả `tokens` và `cache_read_tokens`.
- Ở bộ chính mỗi loại chỉ có 6 ca, nên lệch một ca là 17 điểm phần trăm. Không kết luận mạnh từ chênh lệch nhỏ.
