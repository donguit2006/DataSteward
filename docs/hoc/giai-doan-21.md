# Phần bổ sung: làm lại giao diện từ đầu

## Vấn đề

Giao diện cũ giống một trang quản trị có sẵn: người xem lần đầu không biết dự án làm gì, và xem xong không nhớ gì. Lần này làm lại cả trang web, thêm trang đầu, giới thiệu, đăng nhập và đăng ký. Dữ liệu và API giữ nguyên, chỉ thêm một trường.

## Một ý cho cả trang web: khối

Dữ liệu là thứ không nhìn thấy được, nên trang web dựng nó thành khối. **Một khối là một thứ đếm được:** một đơn hàng, một ca chấm, một bảng, hoặc 50 triệu doanh thu.

| Nhìn thấy | Nghĩa là |
| --- | --- |
| khối trắng, hoặc xanh tím trên nền giấy | đúng, tin được |
| khối cam | sai, hoặc chưa tin được |
| khung rỗng | đáng lẽ phải có mà không có |

Ngày 16/10 có 514 khối trong khi ngày thường khoảng 260. Nhìn là thấy có chuyện, chưa cần đọc số.

Bố cục cũng theo một quy tắc: **hình trên nền trời, chữ và bảng trên nền giấy, phần của agent trên nền tím đậm.** Người duyệt luôn biết đâu là số đo của hệ thống, đâu là lời của LLM.

## Luồng xử lý

### Khối ở các trang làm việc

1. Trang lấy số liệu từ API như trước.
2. `iso.ts` đổi mỗi điểm (x, y, z) thành một điểm trên màn hình bằng một công thức cố định, gọi là phép chiếu đẳng cự (*isometric*).
3. `Tower` nhận số khối, trả về một hình SVG. Các mặt nhìn thấy của cả tháp gộp thành ba nét vẽ: trên, trái, phải. Mặt bị che thì bỏ qua. Trang Tổng quan có gần 8.000 khối nhưng trình duyệt chỉ phải vẽ vài nét cho mỗi ngày.

### Cảnh 3D ở trang đầu

1. Chữ của câu chuyện nằm sẵn trong trang (`Story.tsx`). Cảnh 3D tải sau.
2. `stage.ts` dựng khối bằng three.js. Mọi khối đặc là bản sao của cùng một hình (`InstancedMesh`), nên card đồ họa vẽ hàng nghìn khối trong một lệnh.
3. Cảnh được mô tả bằng một nhóm số từ 0 đến 1. Ví dụ `split` cho biết bản trùng đã tách ra được bao nhiêu.
4. GSAP nối vị trí cuộn với các con số đó. Cuộn tới đâu thì số đổi tới đó, rồi hàm `layout` đặt lại các khối.
5. Không có gì chuyển động thì ngừng vẽ, để đỡ tốn pin.

Máy không có WebGL thì các cảnh thành đoạn văn bình thường, kèm dải 30 ngày vẽ bằng SVG. Người tắt chuyển động trong hệ điều hành thì mỗi cảnh hiện thẳng trạng thái cuối, không có hoạt ảnh.

## File nên đọc

- `web/src/styles/base.css`: màu, chữ, khoảng cách của cả trang web
- `web/src/blocks/iso.ts`, `web/src/blocks/Tower.tsx`: cách vẽ khối
- `web/src/pages/OverviewPage.tsx`: trang dễ đọc nhất để bắt đầu
- `web/src/incident/CheckFigure.tsx`: mỗi loại cảnh báo một hình
- `web/src/landing/stage.ts`: cảnh 3D, đọc theo thứ tự ghi ở đầu file
- `web/src/landing/facts.ts`, `web/src/landing/facts.test.ts`: số liệu của trang đầu và test so với dữ liệu demo
- `src/datasteward/faults/stories.py`: kể lại chuyện của từng ca chấm

## Lý do thiết kế

- **3D chỉ có ở trang đầu.** Gói này nặng khoảng 190 KB sau khi nén và chỉ tải khi mở trang đó. Người vào làm việc không phải chờ.
- **Số liệu trang đầu chép sẵn vào code, có test canh.** Trang đầu phải hiện ngay, kể cả khi API đang tắt. Đổi dữ liệu demo mà quên sửa ở đây thì test báo lỗi.
- **Lựa chọn của người xem nằm trong địa chỉ.** Bảng đang chọn (`?table=`), bộ ca (`?suite=`), bộ lọc (`?status=`) đều nằm trên đường dẫn. Gửi link là người khác thấy đúng chỗ đó, và nút Quay lại của trình duyệt vẫn đúng.
- **`story` soạn ở máy chủ, không viết tay ở web.** Mỗi câu ghép từ tham số đã dùng để tạo ca, nên không lệch với đáp án. Agent không thấy câu này.
- **Trang đăng nhập lúc này chỉ là giao diện, và nói thật điều đó.** Một form trông như thật mà không làm gì dễ khiến người xem gõ mật khẩu thật. Tài khoản thật làm ở [phần 22](giai-doan-22.md).
- **Chỉ một bộ màu sáng.** Hình khối dựa vào ánh sáng và bóng đổ, làm thêm nền tối gần như phải vẽ và kiểm lại từ đầu.

## Hai lỗi thật đã gặp

- **Khối trên trang Đường đi không bấm được bằng chuột.** React Flow tắt sự kiện chuột ở những ô không kéo và không chọn được. Test tìm nút và bấm thử thì thấy lỗi, nhìn ảnh chụp thì không thấy.
- **Khoảng cách của khung thông báo lúc có lúc không.** Đoạn CSS đó nằm trong file riêng của trang Sự cố, mà mỗi trang chỉ tải CSS của mình. Vào trang Đánh giá trước thì thiếu, ghé trang Sự cố rồi quay lại thì đủ. Kiểu dùng chung phải nằm ở `base.css`.

## Chạy thử

Xem bằng dữ liệu demo, không cần API:

```powershell
npm --prefix web ci
```
```powershell
npm --prefix web run build:demo
```
```powershell
npm --prefix web exec vite -- preview web --mode demo --base /DataSteward/ --outDir dist-demo
```

Mở http://localhost:4173/DataSteward/, rồi thử:

1. Cuộn chậm qua phần đầu. Rê chuột lên các tháp.
2. Bấm tháp cam ngày 16/10 ở trang Tổng quan, rồi bấm **Phát lại từng bước**.
3. Mở trang Đánh giá, bấm một ô cam để xem hôm đó đã xảy ra chuyện gì.
4. Bật "giảm chuyển động" trong Windows (**Settings > Accessibility > Visual effects**, tắt **Animation effects**) rồi tải lại trang đầu.

## Giới hạn

- Đăng nhập và đăng ký ở phần này mới là giao diện, làm thật ở [phần 22](giai-doan-22.md).
- Đã xem trên Edge và Firefox của Windows, kể cả ở cỡ màn hình điện thoại. Chưa thử trên Safari và điện thoại thật.
- Ảnh xem trước các trang ở trang đầu phải chụp lại bằng tay khi giao diện đổi.

## Câu hỏi phỏng vấn

1. **Vẽ gần 8.000 khối mà trang không giật bằng cách nào?** Ở cảnh 3D, mọi khối dùng chung một hình và chỉ khác vị trí, cỡ và màu, nên gửi sang card đồ họa một lần. Ở các trang khác, cả tháp gộp thành vài nét vẽ và bỏ mặt bị che. Khi không có gì chuyển động thì ngừng vẽ.
2. **Vì sao trang đầu dùng WebGL mà các trang khác dùng SVG?** SVG là một phần của trang: tô màu bằng CSS, bấm được từng tháp, nét ở mọi độ phóng và không phải tải thêm gì. WebGL chỉ cần khi hàng nghìn vật chuyển động cùng lúc và góc nhìn thay đổi.
3. **Người không phân biệt được màu, hoặc dùng trình đọc màn hình, thì xem thế nào?** Màu cam luôn đi kèm chữ. Thông tin trong hình đều có ở dạng chữ hoặc bảng. Mọi thao tác làm được bằng bàn phím, và trang tôn trọng cài đặt giảm chuyển động.
4. **Vì sao chép sẵn số liệu vào trang đầu mà không gọi API?** Trang đầu phải hiện ngay cả khi API đang tắt, và là thứ người xem thấy trước tiên. Rủi ro là số cũ, nên có test so từng số với dữ liệu demo: đổi dữ liệu mà quên sửa trang đầu thì test báo lỗi.
5. **Làm lại cả giao diện thì sao biết không làm hỏng chức năng?** Kiểu dữ liệu sinh từ OpenAPI, nên dùng sai trường là lỗi ngay lúc build. Test tìm nút theo tên, bấm rồi đọc chữ hiện ra, nên không phụ thuộc cách vẽ. Cuối cùng đi hết một vòng trên trình duyệt thật với API thật và database tạm: điều tra, xác nhận, bác bỏ, đóng sự cố.
