# Phần bổ sung: bản demo tĩnh

## Vấn đề

Người xem CV hiếm khi cài Docker để chạy thử một dự án. Họ cần một đường link. Cách cũ (`docs/demo-online.md`, cách B) cần thuê máy chủ có PostgreSQL và API.

## Ý tưởng

Bản demo chỉ để xem, nên mọi câu trả lời của API đều biết trước. Lưu chúng thành file JSON thì không cần API và database nữa, và trang web đặt được ở nơi miễn phí như GitHub Pages.

```mermaid
flowchart LR
  A[API trên máy bạn] -->|npm run demo:save| B[web/demo/*.json]
  B -->|npm run build:demo| C[Trang tĩnh]
  C -->|bấm Run workflow| D[GitHub Pages]
```

## Luồng xử lý

1. `web/scripts/save-demo.mjs` hỏi API danh sách sự cố, lần điều tra và lượt đánh giá, rồi lưu từng câu trả lời. Đường dẫn file giống đường dẫn API: `/api/incidents/1` thành `demo/incidents/1.json`.
2. Mọi trang lấy dữ liệu qua một chỗ là `web/src/api/client.ts`. Khi build với `--mode demo`, chỗ này gọi `demoFetch` thay cho `fetch`. Không trang nào phải sửa.
3. `web/src/api/demo.ts` tìm file theo đường dẫn. Riêng danh sách sự cố có bộ lọc nên phải lọc lại bằng JavaScript.
4. `health.json` ghi `replay_mode: true`, nên các nút ghi tự ẩn như bản phát lại có máy chủ.

## File nên đọc

- `web/src/api/demo.ts`, `web/src/api/client.ts`
- `web/scripts/save-demo.mjs`
- `web/src/api/demo.test.tsx`
- `.github/workflows/pages.yml`

## Lý do thiết kế

- **Dữ liệu demo nằm trong git.** GitHub chỉ cần Node để build, không cần PostgreSQL hay API key. Khoảng 0,5 MB.
- **Bản web thường không mang theo dữ liệu demo.** Vite thay `import.meta.env.MODE` bằng chữ cố định lúc build, nên đoạn `import('./demo')` bị bỏ hẳn khi không phải bản demo.
- **Giữ địa chỉ dạng `/incidents/1`, không dùng `/#/incidents/1`.** Link "Bước 1" trong kết luận đã dùng dấu `#` để cuộn tới bước đó.
- **Test mở cả sáu trang bằng chính dữ liệu đã lưu.** Khi API đổi dạng mà quên lưu lại, test có cơ hội báo trước khi người xem thấy trang hỏng.
- **Test cấm lần điều tra của `scripted-demo`.** Kịch bản viết sẵn mà để người xem tưởng là LLM thì không trung thực.

## Chạy thử trên máy

```powershell
cd web
```
```powershell
npm run build:demo
```
```powershell
npx vite preview --mode demo --base /DataSteward/ --outDir dist-demo
```

Mở http://localhost:4173/DataSteward/.

## Giới hạn

- Dữ liệu đứng yên ở lúc lưu. Không bấm điều tra hay duyệt được.
- Mở thẳng một link như `/DataSteward/incidents/1` thì GitHub Pages trả mã 404 kèm nội dung trang. Người xem vẫn thấy đúng trang, nhưng công cụ tìm kiếm có thể bỏ qua. Trang chủ thì trả mã 200 bình thường.
- Chưa chạy trên GitHub Pages thật. Đã thử với một máy chủ nhỏ làm giống cách Pages phục vụ file.

## Câu hỏi phỏng vấn

1. **Vì sao trang tĩnh chạy được mà không cần API?** Vì chỉ xem nên câu trả lời không đổi. API trở thành bước chuẩn bị dữ liệu, chạy một lần trên máy.
2. **Khi nào cách này không dùng được?** Khi cần ghi dữ liệu, dữ liệu đổi liên tục, hoặc có quá nhiều tổ hợp bộ lọc để lưu trước.
3. **Vì sao thay ở `client.ts` mà không sửa từng trang?** Mọi lệnh gọi API đi qua một chỗ, nên thay một chỗ là đủ, và các trang vẫn chạy đúng code của bản thật.
4. **Địa chỉ `/incidents/1` không có file nào, sao vẫn mở được?** Pages trả `404.html`, là bản chép của `index.html`. JavaScript trong đó đọc địa chỉ và mở đúng trang.
5. **Có lộ gì không?** Không có API key hay kết nối database trong trang. File JSON chỉ chứa dữ liệu tổng hợp và các bước của agent.
