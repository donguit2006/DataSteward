# Phần bổ sung: chấm agent bằng LLM thật

## Vấn đề

Trước đây agent mới chạy với LLM giả. Chạy thật thì cần trả lời hai câu: nó đúng bao nhiêu, và khi nào thì **không** nên tin nó.

## Vì sao lần đầu nó sai

Đọc lại từng bước của các ca dev bị sai thì thấy bốn nguyên nhân, và chỉ một nguyên nhân nằm ở câu chữ của prompt:

| Thấy gì trong các bước | Sửa ở đâu |
| --- | --- |
| Mất 3 đến 5 bước chỉ để xem lịch sử nạp từng bảng, rồi hết lượt | Công cụ: `get_load_history` xem được mọi bảng trong một lần gọi |
| Kiểm tra lại những điều luật đã kiểm tra | Ngữ cảnh: gửi kèm danh sách luật **đã đạt** |
| Kết luận đúng nhưng trích nhầm một bước lỗi, hoặc viết kết luận thành chữ thường, nên bị bỏ cả cuộc điều tra | Vòng lặp: cho sửa một lần, bỏ riêng bằng chứng trỏ sai |
| Tìm ra đúng file thiếu khách hàng nhưng gọi là "thiếu dữ liệu" thay vì "khóa mồ côi" | Prompt: định nghĩa lại từng loại cho khỏi chồng nhau |

Sau đó mới thử bật suy luận (`LLM_REASONING_EFFORT=medium`): model nghĩ trước khi chọn công cụ.

## Kết quả khi chỉnh, trên 39 ca dev

Mỗi cấu hình chạy một lần, cùng model `solar-pro-4`:

| Cấu hình | Đúng | Bộ chính | Bộ khó, lỗi thật | Bộ khó, không phải lỗi | Thời gian mỗi ca | Tiền mỗi ca |
| --- | :-: | :-: | :-: | :-: | :-: | :-: |
| Prompt v2, 10 bước | 27/39 | 15/20 | 10/10 | 2/9 | 23 giây | 0,012 USD |
| Prompt v3, 10 bước | 24/39 | 11/20 | 7/10 | 6/9 | 26 giây | 0,012 USD |
| Prompt v4, 10 bước, công cụ và vòng lặp mới | 26/39 | 14/20 | 8/10 | 4/9 | 27 giây | 0,014 USD |
| Như trên, 15 bước | 29/39 | 16/20 | 7/10 | 6/9 | 38 giây | 0,023 USD |
| Như trên, bật suy luận `medium` | 35/39 | 18/20 | 10/10 | 7/9 | 67 giây | 0,026 USD |
| **Prompt v5, còn lại như trên** (bản chấm chính thức) | **37/39** | 20/20 | 10/10 | 7/9 | 59 giây | 0,024 USD |

Đọc bảng này thế nào:

- Bốn dòng đầu chênh nhau 2 đến 5 ca, **chưa đủ để nói cấu hình nào hơn**, vì mỗi cấu hình chỉ chạy một lần.
- Bật suy luận thì chênh rõ hơn, và chỉ hai dòng có suy luận mới tốt ở cả ba nhóm. Đổi lại, mỗi ca chậm gần gấp đôi. Hai dòng này còn có thêm bước bỏ riêng bằng chứng trỏ sai, nên không phải toàn bộ chênh lệch là nhờ suy luận. Vì đã chọn cấu hình tốt nhất trên chính 39 ca này nên 37/39 có phần lạc quan; con số đáng tin hơn là holdout.
- Dòng đầu cho thấy vì sao phải tách hai nhóm ở bộ khó: 10/10 ca lỗi thật nghe rất tốt, nhưng agent lúc đó gần như luôn đổ lỗi cho dữ liệu (2/9 ca không phải lỗi).
- Hai ca còn sai của v5 đều là ngày kinh doanh khác thường mà agent đổ lỗi cho dữ liệu. Đây vẫn là điểm yếu nhất của nó.
- Khi agent tự khai "độ tin cậy cao" thì đúng 35 trên 36 lần. Ở lượt chính thức chỉ còn 55 trên 62.

v5 thêm hai câu so với v4: viết bằng tiếng Việt, và không cần biết lý do kinh doanh mới được kết luận "không phải lỗi". Chênh lệch giữa 35 và 37 ca quá nhỏ để nói câu nào có tác dụng.

Bản nháp của v5 còn lộ ra một lỗi trong code: model có lúc chỉ suy luận rồi trả lời rỗng, và lượt gọi tiếp theo bị API từ chối vì thiếu `content`. LLM giả trong test không bao giờ trả lời như vậy, nên phải chạy thật mới gặp. Nay đã có test cho trường hợp này.

## Kết quả chính thức, đủ 68 ca

| | Luật if/else | SQL viết sẵn | LLM gọi một lần | Agent |
| --- | :-: | :-: | :-: | :-: |
| Bộ chính | 30/30 | 30/30 | 24/30 | 28/30 |
| Bộ khó | 22/38 | 38/38 | 21/38 | 30/38 |
| Cặp đúng cả hai | 0/16 | 16/16 | 2/16 | 8/16 |

Ở lượt này agent đúng 34/39 ca dev, thấp hơn 37/39 của lần chạy trước với **đúng cùng cấu hình**. Ở bộ khó, holdout (14/19) thấp hơn dev (16/19). Cả hai điều này là lý do không được lấy con số đẹp nhất lúc chỉnh để khoe.

Bảng đầy đủ, các ca sai và những gì chưa kết luận được: [docs/danh-gia.md](../danh-gia.md).

## Đúng nhãn chưa phải là đúng hết

Ở sự cố demo ngày 30/10, agent kết luận đúng loại và đúng bảng: file thanh toán đổi tên cột `amount` thành `paid_amount`. Nhưng nó viết thêm rằng `payment_method` cũng bị đổi thành `method`. File ngày hôm trước vốn đã dùng tên `method`, và công cụ `diff_schema` cũng chỉ báo một cột đổi tên.

Cách chấm tự động vẫn tính ca này là đúng, vì chỉ so loại lỗi và bảng gốc. Đây là lý do:

- mỗi bằng chứng phải dẫn về một bước, để người duyệt bấm vào đối chiếu;
- trang web hiện kết quả `diff_schema` thành "Cột mới", "Cột bị mất" thay vì JSON, để chỗ lệch lộ ra ngay;
- vẫn cần người duyệt, và cần [chấm tay chất lượng bằng chứng](../danh-gia.md#chấm-tay-chất-lượng-bằng-chứng).

## Luồng xử lý ở lượt cuối

1. Còn một lượt: chỉ đưa công cụ `submit_conclusion`.
2. Kết luận bị từ chối (dẫn nhầm bước, sai bảng, hoặc viết thành chữ) thì gửi lý do và cho sửa đúng một lần.
3. Ở lần sửa này, bằng chứng trỏ tới bước không có thật bị bỏ riêng. Còn bằng chứng thật thì nhận kết luận, nhưng hạ độ tin cậy xuống `low`.
4. Không còn bằng chứng nào thì kết luận là "chưa kết luận được".

## File nên đọc

- `src/datasteward/agent/loop.py`: `run`, `keep_valid_evidence`, `check_evidence`
- `src/datasteward/agent/prompts/investigate_v5.md`; so với v3 và v4 để thấy đã đổi gì
- `tests/test_agent_loop.py`: các test có chữ `fix` và `last_turn`
- `web/src/pages/EvaluationPage.tsx`: `ConfidenceTable`

## Hai tiện ích cho người duyệt

- **Cảnh báo giống hệt từng gặp.** API so bộ luật không đạt của sự cố này với các sự cố khác, chỉ lấy sự cố đã có kết luận được xác nhận (`_similar_incidents` trong `src/datasteward/api/main.py`). Mẹo SQL ở đây là gom tên luật thành mảng bằng `array_agg(DISTINCT rule ORDER BY rule)`. Mảng luôn được sắp xếp nên so hai mảng bằng dấu `=` là đủ.
- **Chép báo cáo.** `web/src/lib/report.ts` soạn bản Markdown từ những gì đang có trên trang.

## Lý do thiết kế

- **Prompt có từ điển dữ liệu, không có lời giải.** Prompt nói "tổng đơn được tính từ các dòng hàng", là điều mọi người mới vào đội đều được dạy. Nó không nói "gặp cảnh báo này thì so hai bảng kia", vì như vậy là chép `playbook` vào prompt.
- **Chỉnh trên dev, chấm trên holdout.** 39 ca dev được xem thoải mái. 29 ca holdout chỉ chạy một lần, sau khi đã commit prompt.
- **Đo cả độ tin cậy agent tự khai.** Người duyệt chỉ nên lướt nhanh các kết luận "độ tin cậy cao" nếu số liệu cho thấy chúng thật sự đúng nhiều hơn.
- **Không cho agent biết các sự cố tương tự.** Cùng cảnh báo vẫn có thể khác nguyên nhân, và một lần duyệt sai sẽ kéo theo các lần sau.
- **Số lần người duyệt đồng ý được đếm riêng.** Kịch bản do mình dựng ra, nên điểm cao ở đó chưa nói gì về sự cố thật.

## Chạy thử

Đặt `LLM_REASONING_EFFORT=medium` trong `.env` nếu model có hỗ trợ, rồi mở một sự cố và bấm **Điều tra**. Bấm **Chép báo cáo** để lấy bản Markdown gửi bên cung cấp dữ liệu.

## Câu hỏi phỏng vấn

1. **Agent sai thì sửa prompt trước hay sửa gì trước?** Đọc các bước đã. Ở đây ba trong bốn nguyên nhân nằm ở công cụ, ngữ cảnh và vòng lặp. Prompt v3 chỉ đổi câu chữ, và điểm không tăng.
2. **29/39 có hơn 26/39 không?** Không kết luận được. LLM không trả lời giống hệt nhau mỗi lần, và lệch ba ca trên 39 ca có thể chỉ là may rủi. Muốn chắc thì chạy lặp nhiều lần.
3. **Vì sao phải có holdout?** Chỉnh prompt theo các ca đã xem thì prompt dần khớp với đúng các ca đó. Điểm trên ca chưa từng xem mới gần với khi dùng thật.
4. **Bỏ bớt bằng chứng rồi vẫn nhận kết luận, có phải là dễ dãi không?** Mọi bằng chứng còn lại vẫn trỏ tới bước có thật, độ tin cậy bị hạ xuống thấp nhất, và người duyệt vẫn xem lại. Bỏ cả cuộc điều tra vì một số bước ghi nhầm thì người duyệt mất luôn phần đã đúng.
5. **Bảng độ tin cậy từng hiện 0% dù agent đúng 80%. Vì sao, và làm sao phát hiện?** API chỉ gửi các bước của ca sai cho nhẹ, còn bảng đếm từ các bước đó, nên chỉ thấy ca sai. Test không bắt được vì dữ liệu giả có đủ các bước. Mở trang lên với dữ liệu thật thì thấy ngay. Bài học: dữ liệu giả trong test phải giống đúng những gì API trả về.
