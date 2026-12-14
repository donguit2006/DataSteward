# Giai đoạn 9: bộ thử thách và hoàn thiện

## Luồng xử lý

1. Bộ thử thách có 10 ca: bốn ca hai lỗi cùng ngày, sáu ca cảnh báo giả.
2. Cảnh báo giả được tạo bằng cách đổi dữ liệu *trước* khi ghi file, sao cho đơn hàng, dòng hàng và thanh toán vẫn khớp nhau.
3. `eval run --split challenge` chạy như bộ chính, nhưng lưu thành lượt riêng và báo cáo riêng.

## File nên đọc

- `src/datasteward/faults/challenge.py`, `src/datasteward/faults/events.py`
- `score` trong `src/datasteward/evaluation/runner.py`
- `tests/test_challenge.py`

## Lý do thiết kế

- **Cần bộ thử thách vì bộ chính quá dễ với luật if/else** (30/30). Một bài kiểm tra mà ai cũng đạt điểm tối đa thì không so sánh được gì.
- **Test chứng minh cảnh báo giả là dữ liệu nhất quán.** Nếu không, đáp án `inconclusive` là không công bằng.
- **Lỗi kép chấp nhận một trong hai đáp án,** vì định dạng kết luận chỉ có một loại lỗi. Loại và bảng phải cùng một lỗi, tránh ghép may rủi.
- **Viết bộ thử thách trước khi có kết quả của LLM,** để không vô tình chọn ca có lợi cho agent.
- **Ô "chưa chạy" trong README** thay vì số ước lượng.

## Chạy thử

```powershell
uv run datasteward inject s01 --yes
```
```powershell
uv run datasteward eval run --method rules --split challenge
```

## Câu hỏi phỏng vấn

1. **If/else đạt 100%, vậy agent để làm gì?** Trên lỗi đã biết trước thì if/else tốt hơn: rẻ, nhanh, ổn định. Agent đáng xét khi nguyên nhân không có sẵn trong luật, ví dụ cảnh báo giả. Có đáng hay không phải nhìn vào số liệu.
2. **Holdout để làm gì?** Chỉnh prompt trên 20 ca thì prompt có thể khớp riêng với 20 ca đó. Mười ca giữ lại cho biết prompt có dùng được cho ca chưa thấy không.
3. **Làm sao tránh agent nhìn thấy đáp án?** Đáp án ở schema `eval`, user của agent không có quyền. Log và tên file không ghi loại lỗi. Có test kiểm tra cả hai.
4. **Kết quả này có suy ra cho dữ liệu thật được không?** Không. Dữ liệu và lỗi đều tổng hợp, mỗi loại chỉ 6 ca.
5. **Nếu làm tiếp thì làm gì?** Chạy mỗi ca nhiều lần để đo độ ổn định, thêm lỗi lấy từ sự cố thật, và dùng luật trước rồi chỉ gọi agent khi luật không chắc.
