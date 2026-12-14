# Giai đoạn 9: bộ thử thách và hoàn thiện

Bộ thử thách 10 ca của giai đoạn này đã được thay bằng bộ khó 38 ca, xem [giai-doan-10.md](giai-doan-10.md). Phần dưới đây là những gì vẫn còn đúng.

## Luồng xử lý

1. Hoàn thiện README, hướng dẫn đánh giá, kịch bản video.
2. Ô "chưa chạy" giữ nguyên trong bảng kết quả cho tới khi có số liệu thật.

## File nên đọc

- `README.md`, `docs/danh-gia.md`
- `score` trong `src/datasteward/evaluation/runner.py`

## Lý do thiết kế

- **Cần bộ thứ hai vì bộ chính quá dễ với luật if/else** (30/30). Một bài kiểm tra mà ai cũng đạt điểm tối đa thì không so sánh được gì.
- **Lỗi kép chấp nhận một trong hai đáp án,** vì định dạng kết luận chỉ có một loại lỗi. Loại và bảng phải cùng một lỗi, tránh ghép may rủi.
- **Ô "chưa chạy" trong README** thay vì số ước lượng.

## Chạy thử

```powershell
uv run datasteward inject s01 --yes
```

## Câu hỏi phỏng vấn

1. **If/else đạt 100%, vậy agent để làm gì?** Trên lỗi đã biết trước thì if/else tốt hơn: rẻ, nhanh, ổn định. Agent đáng xét khi cảnh báo không đủ để biết nguyên nhân. Có đáng hay không phải nhìn vào số liệu.
2. **Holdout để làm gì?** Chỉnh prompt trên phần dev thì prompt có thể khớp riêng với các ca đó. Phần giữ lại cho biết prompt có dùng được cho ca chưa thấy không.
3. **Làm sao tránh agent nhìn thấy đáp án?** Đáp án ở schema `eval`, user của agent không có quyền. Log và tên file không ghi loại lỗi. Có test kiểm tra cả hai.
4. **Kết quả này có suy ra cho dữ liệu thật được không?** Không. Dữ liệu và lỗi đều tổng hợp, số ca mỗi loại ít.
5. **Nếu làm tiếp thì làm gì?** Chạy mỗi ca nhiều lần để đo độ ổn định, thêm lỗi lấy từ sự cố thật, và dùng luật trước rồi chỉ gọi agent khi luật không chắc.
