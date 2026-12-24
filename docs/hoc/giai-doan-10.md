# Phần bổ sung: bộ kịch bản khó

## Vấn đề

`rules` đúng 30/30 ở bộ chính, vì mỗi lỗi có dấu vết riêng: thấy `avg_amount_daily` là trả lời "sai đơn vị". Ngoài đời, tiền trung bình giảm mạnh có thể do nguồn đổi đơn vị, cũng có thể do cửa hàng xả kho. Nhìn cảnh báo thì giống hệt nhau.

## Luồng xử lý

1. Sinh một ngày dữ liệu như thường.
2. `apply_event` đổi cả ngày đó: hoặc là chuyện kinh doanh thật (mọi bảng vẫn khớp), hoặc là lỗi của nguồn (có chỗ không khớp).
3. Nạp, chạy dbt, chạy luật kiểm tra. Hai nguyên nhân cho ra cùng tập cảnh báo.
4. Phương pháp trả lời. Đáp án của chuyện kinh doanh thật là `not_an_error`.

## Chấm điểm

- **Theo cặp:** `pair_totals` trong `src/datasteward/evaluation/report.py`. Chỉ đạt khi đúng cả ca lỗi thật lẫn ca không phải lỗi có cùng cảnh báo.
- **Chạy lặp:** `--repeat N`. `run_evaluation` chuẩn bị dữ liệu một lần cho mỗi kịch bản rồi hỏi N lần. Các lần vẫn độc lập, vì agent không ghi được dữ liệu và không đọc được bảng `ops.investigation`.

## File nên đọc

- `src/datasteward/faults/events.py`: hai nhóm biến đổi
- `src/datasteward/faults/hard.py`: bảng `_CAUSES`
- `tests/test_hard_suite.py`: phần quan trọng nhất, kiểm tra bộ đề có công bằng không
- `sql/migrations/2026-12-14_hard_suite.sql`

## Lý do thiết kế

- **Hai điều kiện của một câu hỏi khó nhưng công bằng.** Cảnh báo không được lộ đáp án (`test_alerts_do_not_reveal_the_cause`), và dữ liệu phải có đủ bằng chứng (`test_data_reveals_the_cause`, đọc bằng user của agent). Thiếu điều đầu thì đề dễ, thiếu điều sau thì đề không giải được.
- **Số đo phải chồng nhau.** Nếu xả kho luôn giảm 5 lần còn lỗi đơn vị luôn giảm 1000 lần thì một ngưỡng là đủ. Vì vậy lỗi đơn vị ở đây chỉ dính một phần số đơn.
- **`not_an_error` khác `inconclusive`.** Một bên là "đã kiểm tra, dữ liệu đúng", một bên là "chưa biết". Người duyệt xử lý hai trường hợp khác nhau.
- **Dev và holdout có cùng các nhóm,** khác mức độ, ngày và seed. Holdout đo việc gặp ca mới cùng dạng, không đo dạng hoàn toàn mới.
- **Báo cáo riêng.** Cộng hai bộ lại thì 30 ca dễ che mất kết quả của bộ khó.

## Chạy thử

Hai lệnh đầu tạo hai sự cố giống hệt nhau về cảnh báo. Lệnh `inject` xóa dữ liệu trong `raw` và `ops`.

```powershell
uv run datasteward inject h01 --yes
```
```powershell
uv run datasteward inject h03 --yes
```
```powershell
uv run datasteward eval run --suite hard --method rules --split dev --yes
```

## Câu hỏi phỏng vấn

1. **Vì sao `rules` làm kém ở bộ này?** Nó chỉ thấy cảnh báo, mà hai nguyên nhân cho cùng cảnh báo. Với mỗi cặp, một hàm chỉ đọc cảnh báo khó đúng cả hai ca.
2. **Viết thêm truy vấn vào `rules` thì có giải được không?** Được hết: `playbook` (`docs/hoc/giai-doan-11.md`) đúng 38/38, vì biết trước cần so cái gì. Điều cần chứng minh là agent tự tìm ra phép so đó khi chưa được chỉ. Hiện chưa có số liệu để nói agent làm được.
3. **Có phải đề được thiết kế để `rules` thua không?** Đề được thiết kế để cảnh báo không đủ thông tin, nên `rules` chắc chắn bị giới hạn. Vì thế phải báo cáo riêng, và đối chứng đáng xem hơn là `llm_single`, vốn cũng chỉ thấy cảnh báo.
4. **Agent trả lời "không phải lỗi" cho mọi ca thì sao?** Nó đúng các ca cảnh báo giả và sai hết ca lỗi thật. Chấm theo cặp thì nó được 0 điểm, giống như phương pháp luôn đổ lỗi cho dữ liệu.
5. **Vì sao không đưa mẹo so tổng tiền vào prompt?** Bộ đề do mình viết nên mình biết mẹo. Chép nó vào prompt thì điểm cao lên nhưng không còn đo khả năng điều tra.
6. **Chạy mỗi ca 3 lần thì có gấp ba số mẫu không?** Không. Ba lần của cùng một ca phụ thuộc nhau, nên chỉ cho biết phương pháp có ổn định không. Muốn kết luận chắc hơn thì phải thêm kịch bản.
