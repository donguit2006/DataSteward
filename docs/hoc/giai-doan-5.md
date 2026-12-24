# Giai đoạn 5: đánh giá ba phương pháp

## Luồng xử lý

Với mỗi kịch bản: `prepare_scenario` (xóa, nạp, cấy lỗi, dbt, kiểm tra) → chạy phương pháp → so với đáp án → ghi `eval.result`.

| Phương pháp | Thấy gì | Làm gì |
| --- | --- | --- |
| `rules` | các luật không đạt | if/else |
| `llm_single` | các luật không đạt, danh sách cột | một lần gọi LLM |
| `agent` | như `llm_single` | tự gọi công cụ, tối đa 10 bước |

Đối chứng thứ tư, `playbook`, được thêm sau: `docs/hoc/giai-doan-11.md`.

## File nên đọc

- `src/datasteward/evaluation/runner.py`: `run_evaluation`, `_run_scenario`
- `src/datasteward/evaluation/baselines.py`
- `src/datasteward/agent/scripted.py`
- `tests/test_evaluation.py`

## Lý do thiết kế

- **Có đối chứng.** Nếu `rules` đã đúng 100% thì agent không đem lại giá trị về độ chính xác trên bộ này. Số liệu phải cho thấy điều đó, kể cả khi không có lợi.
- **Hai đối chứng nhận cùng thông tin đầu vào với agent.** Khác biệt đo được là do công cụ, không phải do thông tin.
- **Lỗi API không tính là đoán sai.** Lượt chạy dừng lại, dùng `--resume` để chạy tiếp.
- **Tách `dev` và `holdout`.** Chỉnh prompt trên `dev` nhiều lần sẽ làm prompt khớp riêng với các ca đó. `holdout` cho biết kết quả trên ca chưa từng nhìn.
- **Chép các bước vào `trace`,** vì `ops` bị xóa trước kịch bản kế tiếp.

## Chạy thử

`eval run` xóa dữ liệu trong `raw` và `ops`.

```powershell
uv run datasteward eval run --method rules --split all
```

## Câu hỏi phỏng vấn

1. **Vì sao phải có baseline đơn giản?** Để biết phần phức tạp thêm vào có đáng không. Không có baseline thì "agent đúng 90%" là con số không so được với gì.
2. **Holdout bị hỏng khi nào?** Khi xem kết quả holdout rồi quay lại sửa prompt. Lúc đó nó đã thành dev.
3. **30 kịch bản có đủ để kết luận không?** Chỉ đủ thấy khác biệt lớn. 27/30 và 28/30 coi như ngang nhau. LLM cũng không cho kết quả cố định, nên cần chạy lặp.
4. **`rules` làm tốt vì sao?** Mỗi loại lỗi tổng hợp có dấu vết gần như riêng biệt, và người viết luật biết trước các loại lỗi. Dữ liệu thật có lỗi kép và cảnh báo giả; bộ khó (`docs/hoc/giai-doan-10.md`) kiểm tra điểm này.
5. **Làm sao bảo đảm agent không thấy đáp án?** Schema `eval` không cấp quyền, mã kịch bản trung tính, có test quét ngữ cảnh và các bảng `ops` mà agent đọc được.
