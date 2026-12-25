<div align="center">

# DataSteward

**Tự phát hiện dữ liệu bán hàng bị sai, rồi tìm ra vì sao nó sai.**

[![CI](https://github.com/donguit2006/DataSteward/actions/workflows/ci.yml/badge.svg)](https://github.com/donguit2006/DataSteward/actions/workflows/ci.yml)
![Python](https://img.shields.io/badge/Python-3.12-3776AB?logo=python&logoColor=white)
![PostgreSQL](https://img.shields.io/badge/PostgreSQL-16-4169E1?logo=postgresql&logoColor=white)
![dbt](https://img.shields.io/badge/dbt-FF694B?logo=dbt&logoColor=white)
![Dagster](https://img.shields.io/badge/Dagster-654FF0)
![FastAPI](https://img.shields.io/badge/FastAPI-009688?logo=fastapi&logoColor=white)
![React](https://img.shields.io/badge/React-TypeScript-3178C6?logo=react&logoColor=white)

[Dự án làm gì](#dự-án-này-làm-gì) · [Xem giao diện](#giao-diện) · [Cách hoạt động](#cách-hoạt-động) · [Kết quả đo](#kết-quả-đo) · [Chạy thử](#chạy-thử) · [Giới hạn](#giới-hạn)

</div>

![Trang đầu của DataSteward](docs/images/trang-dau.jpg)

> **In English.** DataSteward is a daily ELT pipeline for sales data (PostgreSQL, dbt, Dagster) that checks data quality, opens an incident when numbers look wrong, and lets a read-only LLM agent investigate the root cause step by step. A person reviews every conclusion on a React web app, where they can also replace a bad file, re-run that day, and look up every pipeline run, quality over time and a data catalogue. It ships with 68 labelled scenarios to compare the agent against simpler methods. On the 38 hard ones, where the same alert can have different causes, the agent solved 30, if/else rules 22 and a single LLM call 21; hand-written SQL by someone who knew the fault list solved all 38. All data is synthetic.

## Dự án này làm gì?

Một cửa hàng gửi file bán hàng mỗi ngày. Các file này được nạp vào database để tính doanh thu. Một hôm, báo cáo ngày 16/10 cho thấy **doanh thu gần 1,2 tỷ đồng**, gấp đôi ngày thường. Nhưng tiền khách thực trả chỉ có 595 triệu. Bán chạy thật, hay dữ liệu sai?

Bình thường, một người phải tự mở database, viết từng câu truy vấn và lần ngược từng bước. DataSteward làm việc đó như sau:

| | Bước | Trong ví dụ trên |
| :-: | --- | --- |
| 1 | **Phát hiện** | Bước kiểm tra tự động thấy 257 mã đơn hàng xuất hiện hai lần, liền mở một *sự cố*. |
| 2 | **Điều tra** | Một trợ lý AI (*agent*) tự đặt giả thuyết, truy vấn dữ liệu và xem nhật ký nạp file. |
| 3 | **Kết luận** | "File đơn hàng bị nạp hai lần", kèm bằng chứng lấy từ các bước đã chạy và cách sửa. |
| 4 | **Người duyệt** | Người phụ trách xem lại từng bước trên web, rồi xác nhận hoặc bác bỏ. |
| 5 | **Sửa và đóng** | Lấy lại file đúng và chạy lại ngày đó, ngay trên web. Mọi kiểm tra đạt thì sự cố tự đóng. |

Câu trả lời cũng có thể là **"không phải lỗi"**, ví dụ số liệu lạ vì hôm đó cửa hàng xả kho thật. Phân biệt được hai trường hợp này mới là phần khó.

> **Agent là gì?** Là một chương trình dùng mô hình ngôn ngữ lớn (LLM, loại AI đứng sau các chatbot) để tự quyết định bước tiếp theo. Ở đây nó chỉ được **đọc** dữ liệu, không sửa được gì.

## Giao diện

Cả trang web dùng một quy ước: **một khối là một thứ đếm được, khối cam là chưa tin được.** Ở ảnh đầu trang, mỗi khối là một đơn hàng của tháng 10. Phần màu cam là 257 đơn bị nạp hai lần của ngày 16.

**Trang tổng quan** trả lời ngay câu "số hôm nay dùng được không?". Mỗi tháp là một ngày, bấm vào tháp cam sẽ mở sự cố của ngày đó.

![Trang tổng quan](docs/images/tong-quan.png)

**Trang sự cố** là nơi làm việc chính. Ảnh dưới là đúng ví dụ ngày 16/10: phía trên là hai dấu hiệu bất thường, phía dưới là từng bước agent đã điều tra và kết luận chờ người duyệt.

![Trang chi tiết sự cố](docs/images/su-co.png)

**Trang doanh thu** cho biết số nào dùng được. Ngày 16/10 có cột cam cao gấp đôi vạch tiền khách đã trả. Phần chia theo thành phố và nhóm hàng chỉ cộng các ngày tin được.

![Trang doanh thu](docs/images/doanh-thu.png)

**Trang chất lượng** nhìn lại cả tháng. Mỗi hàng là một luật kiểm tra, mỗi khối là một ngày. 26 trên 30 ngày sạch ngay lần đầu. Ô cam cho biết ngày nào hỏng và hỏng ở luật nào, bấm vào thì mở sự cố.

![Trang chất lượng](docs/images/chat-luong.png)

| Dữ liệu chảy từ đâu tới đâu | So sánh các phương pháp điều tra |
| --- | --- |
| ![Trang đường đi dữ liệu](docs/images/lineage.png) | ![Trang đánh giá](docs/images/danh-gia.png) |
| Bảng màu cam đang có lỗi. Nét đứt dẫn tới những bảng lấy dữ liệu từ đó nên bị kéo theo. | Mỗi khối là một ca, khối cam là ca trả lời sai. Khác biệt nằm ở nhóm "không phải lỗi": agent đúng 11 trong 18 ca, luật if/else đúng 2. |

| Pipeline đã chạy thế nào | Có những bảng nào, mỗi cột nghĩa là gì |
| --- | --- |
| ![Trang lần chạy](docs/images/lan-chay.png) | ![Trang các bảng](docs/images/danh-muc.png) |
| Mỗi khối là một bước: nạp file, dựng bảng, kiểm tra. Lần hỏng trong ảnh là do cố ý gõ sai một tên cột để thử, bấm vào sẽ thấy lỗi. | Mỗi khối là một cột. Tìm được theo tên hoặc theo nghĩa, gõ không dấu cũng ra. |

Ngoài ra còn trang đầu kể câu chuyện tháng 10 bằng cảnh 3D, trang giới thiệu cách hệ thống hoạt động, và phần tài khoản: đăng ký bằng mã gửi qua email, đăng nhập bằng Google, quên mật khẩu, quản lý các thiết bị đang đăng nhập.

<sub>Ảnh chụp từ dữ liệu demo. Các bước điều tra trong ảnh do LLM thật thực hiện (<code>solar-pro-4</code>, suy luận <code>medium</code>), chữ giữ nguyên. Ảnh trang sự cố chỉ lấy phần trên của trang. Ảnh đánh giá là bộ khó, đủ 38 ca.</sub>

## Cách hoạt động

```mermaid
flowchart LR
  CSV["File CSV<br/>mỗi ngày"] --> RAW
  subgraph DB["PostgreSQL"]
    direction LR
    RAW[("raw<br/>dữ liệu gốc")] -->|dbt| STG[("staging<br/>đã ép kiểu")] -->|dbt| MART[("mart<br/>bảng báo cáo")]
  end
  DB --> CHK{"Kiểm tra<br/>chất lượng"}
  CHK -->|không đạt| AGENT["Agent điều tra<br/>(chỉ đọc)"]
  AGENT --> WEB["Người duyệt<br/>trên web"]
```

Khi đã rõ nguyên nhân, người phụ trách lấy lại file đúng và chuỗi trên chạy lại cho ngày đó.

Dữ liệu đi qua ba tầng, mỗi tầng một việc:

- **`raw`** giữ nguyên những gì file gửi tới. Nguồn có đổi tên cột thì vẫn nạp được, không mất dữ liệu.
- **`staging`** đổi chữ thành số, thành ngày. Giá trị sai thành ô trống, không bị lặng lẽ sửa.
- **`mart`** là bảng cuối để tính doanh thu.

| Công cụ | Dùng để làm gì |
| --- | --- |
| **PostgreSQL** | Lưu toàn bộ dữ liệu |
| **dbt** | Viết các bước biến đổi `raw → staging → mart` bằng SQL và tự chạy đúng thứ tự |
| **Dagster** | Chạy cả chuỗi theo từng ngày, chạy lại được ngày bất kỳ |
| **Python** | Nạp file, kiểm tra chất lượng, agent |
| **FastAPI** và **React** | API và trang web |
| **Docker Compose** | Bật tất cả bằng một lệnh |

### Hệ thống nhận ra những lỗi nào?

| Lỗi | Nghĩa là | Dấu hiệu |
| --- | --- | --- |
| Nạp trùng | Một file được nạp hai lần | Mã đơn bị lặp, số dòng tăng vọt |
| Thiếu dữ liệu | File bị cắt mất một phần | Số dòng thấp hẳn so với 7 ngày trước |
| Đổi cấu trúc | Nguồn đổi tên cột mà không báo | Cột cũ mất, giá trị thành trống |
| Sai đơn vị | Gửi "nghìn đồng" thay vì "đồng" | Tiền trung bình lệch xa các ngày trước |
| Khóa mồ côi | Đơn hàng trỏ tới khách không tồn tại | Không tìm thấy mã khách |

File không tới, file hỏng không đọc được, hay gửi nhầm file của ngày khác cũng mở sự cố và ghi rõ lý do. Cả khi đó là bản sửa của một file đã nạp: dữ liệu cũ vẫn còn, nhìn vào tưởng như không có chuyện gì.

### Agent điều tra thế nào?

Agent có sáu công cụ: chạy SQL, xem bảng này lấy dữ liệu từ bảng nào (*lineage*), xem nhật ký nạp file, so cấu trúc hai file, đọc công thức của một bảng, và nộp kết luận. Nó đi tối đa 15 bước, cộng một lượt để sửa nếu kết luận cuối bị từ chối.

Ba điều giữ cho agent đáng tin hơn:

- **Không sửa được dữ liệu.** Có hai lớp chặn: mỗi câu SQL được phân tích và chỉ nhận `SELECT`; tài khoản database của agent cũng chỉ có quyền đọc.
- **Không nói suông.** Mỗi bằng chứng phải trỏ tới một bước đã chạy thật, nếu không kết luận bị từ chối.
- **Không tự quyết.** Kết luận luôn chờ người duyệt.

## Điểm kỹ thuật đáng chú ý

- **Nạp lại bao nhiêu lần cũng không sinh dòng trùng.** File đã nạp thì bỏ qua. File đã sửa thì thay trọn bản cũ của ngày đó. Lỗi nạp trùng trong ví dụ là do cố ý ép nạp bằng `--force`, giả làm một lần thao tác sai.
- **Chỉ tính lại ngày có thay đổi.** Bảng lớn không phải tính lại từ đầu mỗi khi thêm một ngày. Chạy lại nhiều ngày một lúc (*backfill*) chỉ cần một lệnh.
- **Giữ lịch sử khách hàng và sản phẩm** (*SCD loại 2*). Khách chuyển từ Huế ra Hà Nội thì đơn cũ vẫn tính cho Huế, nên báo cáo tháng trước không tự đổi số. Nạp bù hay sửa một ngày cũ vẫn cho lịch sử đúng.
- **Biết lỗi lan tới đâu.** Một bảng gốc sai thì web chỉ ra những bảng báo cáo nào bị kéo theo.
- **Nhớ những lần trước.** Gặp lại đúng bộ cảnh báo cũ thì trang sự cố nhắc nguyên nhân mà người duyệt đã xác nhận lần đó.
- **Sự cố có vòng đời rõ ràng.** Tự đóng khi dữ liệu đã đúng, tự mở lại khi lỗi quay lại. Có sự cố mới hoặc chính pipeline bị hỏng thì báo qua email, Slack hoặc Discord.
- **Sửa được ngay trên web.** Trang sự cố so từng file đã nhận với bản ở nguồn, cho lấy lại hoặc tải file khác lên, rồi chạy lại đúng ngày đó. Bản bị thay được cất lại, không mất.
- **Lần chạy nào cũng có nhật ký,** dù từ Dagster, gõ lệnh hay bấm trên web: bước nào, mất bao lâu, lỗi gì. Mỗi lúc chỉ một bước được chạy, và tiến trình bị tắt đột ngột cũng không làm hệ thống kẹt.
- **Mọi cột đều có mô tả.** 19 bảng, 111 cột, viết cùng chỗ với code dbt và có test bắt nếu thiếu.
- **Biết ai đã làm gì.** Ai cũng xem được, nhưng điều tra, duyệt, đóng sự cố và chạy lại thì phải đăng nhập, và tên người làm hiện ngay tại đó. Mật khẩu băm bằng Argon2id, tài khoản chỉ được tạo khi đã xác nhận email.
- **Đổi nhà cung cấp LLM bằng biến môi trường,** không phải sửa code.
- **Hơn 750 test tự động,** không test nào gọi LLM thật. GitHub Actions chạy lại toàn bộ mỗi lần đẩy code lên `main`.

## Vì sao làm như vậy

Mỗi lựa chọn đều có cái giá của nó:

| Lựa chọn | Lý do | Cái giá |
| --- | --- | --- |
| **Giữ nguyên dữ liệu gốc ở `raw`,** mỗi dòng là một JSON | Nguồn đổi tên cột thì việc nạp không gãy, và vẫn còn bản gốc để tìm nguyên nhân | Phải thêm tầng `staging` để ép kiểu. Lỗi chỉ lộ ra ở bước kiểm tra, không chặn ngay lúc nạp |
| **Chỉ tính lại ngày có thay đổi,** áp dụng cho hai bảng lớn nhất ở `mart` | Dữ liệu càng nhiều, tính lại từ đầu càng lâu | Code phức tạp hơn, và khi cần tính lại toàn bộ thì chậm hơn cách cũ |
| **Tự viết vòng lặp agent,** không dùng framework | Vòng lặp ngắn, nên tự viết thì hiểu rõ, dễ test và lưu lại được từng bước ([`loop.py`](src/datasteward/agent/loop.py)) | Phải tự lo những phần framework làm sẵn, như kết nối từng nhà cung cấp LLM |
| **So agent với cách đơn giản hơn,** gồm luật if/else và SQL viết sẵn | Nếu vài câu SQL đã đủ thì chưa chắc cần tới AI | Phải chấp nhận kết quả bất lợi: ở bộ chính, luật if/else còn hơn agent |

Các quyết định khác nằm ở [docs/quyet-dinh.md](docs/quyet-dinh.md).

## Kết quả đo

### Tìm đúng nguyên nhân

Dự án có 68 ca dựng sẵn, biết trước đáp án, gồm cả ca có lỗi thật và ca không phải lỗi. Một ca tính là đúng khi nêu đúng **cả** loại lỗi **và** bảng gây lỗi. Mỗi phương pháp dưới đây trả lời một câu hỏi:

| Phương pháp | Cách làm | Câu hỏi nó trả lời |
| --- | --- | --- |
| Luật if/else | Chỉ nhìn cảnh báo rồi đoán theo luật cố định | Có cần xem dữ liệu không? |
| SQL viết sẵn | Chạy vài câu SQL do người biết trước đề viết | Bằng chứng có nằm trong dữ liệu không? |
| LLM gọi một lần | Đưa cảnh báo cho LLM, không cho công cụ | Chỉ LLM thôi có đủ không? |
| **Agent** | LLM tự chọn công cụ, tự viết SQL | AI có tự tìm ra được không? |

| Bộ kịch bản | Luật if/else | SQL viết sẵn | LLM gọi một lần | Agent |
| --- | :-: | :-: | :-: | :-: |
| **Bộ chính:** 30 ca, mỗi lỗi một dấu vết riêng | 30/30 | 30/30 | 24/30 | 28/30 |
| **Bộ khó:** 38 ca, cùng cảnh báo nhưng khác nguyên nhân | 22/38 | 38/38 | 21/38 | **30/38** |
| &nbsp;&nbsp;– ca có lỗi thật | 20/20 | 20/20 | 17/20 | 19/20 |
| &nbsp;&nbsp;– ca **không phải lỗi** | 2/18 | 18/18 | 4/18 | 11/18 |

<sub>Chấm ngày 25/12/2026, mỗi ca một lần, model <code>solar-pro-4</code> của Upstage bật suy luận <code>medium</code>. Kết quả từng ca: <a href="docs/ket-qua/2026-12-25.csv">docs/ket-qua/2026-12-25.csv</a>.</sub>

Đọc bảng này thế nào:

- **Ở bộ chính, luật if/else còn hơn agent.** Khi mỗi lỗi có dấu vết riêng thì không cần tới AI. Hai ca agent sai đều tìm đúng file, nhưng gọi khóa mồ côi là thiếu dữ liệu.
- **Bộ khó mới lộ ra khác biệt.** Luật if/else đổ lỗi cho dữ liệu ở 16 trong 18 ca kinh doanh thật, vì nó chỉ thấy cảnh báo. Agent tự đi đối chiếu các bảng nên đúng 11 ca.
- **Công cụ tạo ra khác biệt.** Cùng một model, gọi một lần không cho truy vấn thì đúng 21/38; cho tự truy vấn thì đúng 30/38.
- **SQL viết sẵn đúng hết, nhưng không công bằng:** người viết đã biết trước các loại lỗi và đã đọc code tạo lỗi. Con số này cho biết đề giải được, và agent không thể hơn nó về độ chính xác trên hai bộ này.
- **Điểm yếu lớn nhất của agent:** 7 trong 8 ca khó bị sai là ngày kinh doanh khác thường. Nó đổ lỗi cho dữ liệu ở 5 ca, và 2 ca thì nói chưa kết luận được. Vì vậy vẫn cần người duyệt.
- **Độ tin cậy agent tự khai chỉ để tham khảo.** Khi nó nói "cao" thì đúng 55 trên 62 lần.
- **Chi phí:** mỗi ca khoảng 0,025 USD theo giá niêm yết và một phút.

<details>
<summary>Số liệu chi tiết: tách phần dev và holdout</summary>

*Dev* là phần được xem khi chỉnh sửa. *Holdout* là phần để dành, chỉ dùng để chấm cuối, như đề thi thật so với đề ôn.

| | Luật if/else | SQL viết sẵn | LLM gọi một lần | Agent |
| --- | :-: | :-: | :-: | :-: |
| Bộ chính, dev | 20/20 | 20/20 | 16/20 | 18/20 |
| Bộ chính, holdout | 10/10 | 10/10 | 8/10 | 10/10 |
| Bộ khó, dev | 11/19 | 19/19 | 10/19 | 16/19 |
| Bộ khó, holdout | 11/19 | 19/19 | 11/19 | 14/19 |
| Bộ khó, đúng cả hai ca trong cặp cùng cảnh báo | 0/16 | 16/16 | 2/16 | 8/16 |

- Prompt của agent được chỉnh trên dev và commit xong mới chạy holdout, đúng một lần. Ở bộ khó, holdout thấp hơn dev, nên 14/19 gần với thực lực hơn.
- Người viết SQL đã đọc cả phần holdout, nên điểm holdout của phương pháp này không phải là "chưa thấy bao giờ".
- LLM không trả lời giống hệt nhau mỗi lần: chạy lại đúng cấu hình này trên 39 ca dev thì có 3 ca đổi kết quả.

</details>

Cách chạy và cách chấm: [docs/danh-gia.md](docs/danh-gia.md).

### Tốc độ khi dữ liệu lớn

Đo với 4,4 triệu dòng (365 ngày) khi thêm một ngày dữ liệu mới:

| | Tính lại toàn bộ (cách cũ) | Chỉ tính ngày mới |
| --- | :-: | :-: |
| Phần tính toán | 15,2 giây | **3,2 giây** |
| Cả lệnh, kể cả khởi động dbt | 23,5 giây | **13,6 giây** |

Cái giá: khi cần tính lại toàn bộ thì chậm hơn cách cũ khoảng 5 giây. Mỗi số là trung vị của 3 lần đo trên một máy cá nhân, dữ liệu tổng hợp. [Bảng đầy đủ và cách đo](docs/hoc/giai-doan-13.md#kết-quả-đo).

## Chạy thử

Chỉ cần [Docker](https://www.docker.com/products/docker-desktop/).

**1. Tải code và tạo file cấu hình**

```powershell
git clone https://github.com/donguit2006/DataSteward.git
```
```powershell
cd DataSteward
```
```powershell
cp .env.example .env
```

**2. Chọn chế độ cho agent.** Chưa có API key thì mở `.env` và đặt `LLM_PROVIDER=scripted`. Chế độ này đi theo kịch bản viết sẵn để xem giao diện, **không phải LLM**.

**3. Bật hệ thống.** Lần đầu mất vài phút để tải và build.

```powershell
docker compose up -d --build
```

**4. Nạp một tháng dữ liệu có sẵn bốn sự cố**

```powershell
docker compose exec api datasteward demo --yes
```

**5. Mở http://localhost:18080,** bấm **Mở bản demo** và chọn một sự cố. Xem thì không cần tài khoản. Muốn bấm **Điều tra** thì đăng ký trước. Máy bạn chưa khai báo hộp thư gửi nên mã xác nhận nằm trong log, xem bằng lệnh:

```powershell
docker compose logs --tail 20 api
```

| Dịch vụ | Địa chỉ |
| --- | --- |
| Web | http://localhost:18080 |
| Tài liệu API | http://localhost:18000/docs |
| Dagster | http://localhost:13000 |
| PostgreSQL | `127.0.0.1:15432` |

Muốn đổi cổng hay mật khẩu database thì sửa `.env` trước lần chạy đầu tiên, vì PostgreSQL chỉ tạo tài khoản khi chưa có dữ liệu.

Đang có database của bản cũ thì phải [thêm các bảng mới](docs/03-database.md#database-tạo-từ-trước) một lần, dữ liệu giữ nguyên.

<details>
<summary><b>Thử sửa sự cố:</b> lấy lại file đúng và xem sự cố tự đóng</summary>

**Trên web:** đăng nhập, mở sự cố ngày 21/10, kéo xuống phần **Sửa dữ liệu** rồi bấm **Lấy lại file ở nguồn và chạy lại**. Ba bước hiện dần, khoảng 10 giây sau sự cố tự đóng.

**Bằng lệnh, sửa cả bốn sự cố một lượt.** Lệnh đầu đóng vai cửa hàng gửi lại file đúng:

```powershell
docker compose exec api datasteward generate --days 30
```

Lệnh sau lấy các file mới về, nạp những file đã đổi, tính lại những ngày đó rồi kiểm tra:

```powershell
docker compose exec api datasteward backfill --start 2026-10-01 --days 30
```

Cả bốn sự cố chuyển sang "Đã xử lý". Chạy lại `datasteward demo` để có lại bốn sự cố.

</details>

<details>
<summary><b>Dùng LLM thật</b></summary>

Đặt trong `.env`, rồi chạy lại `docker compose up -d`:

| Biến | Giá trị |
| --- | --- |
| `LLM_PROVIDER` | `anthropic`, hoặc `openai` cho mọi API tương thích OpenAI |
| `LLM_API_KEY` | khóa của bạn |
| `LLM_MODEL` | tên model; để trống với `anthropic` thì dùng `claude-opus-5-5` |
| `LLM_BASE_URL` | địa chỉ API, khi dùng nhà cung cấp khác OpenAI |
| `LLM_REASONING_EFFORT` | mức suy luận (`low`, `medium`, `high`) nếu model có hỗ trợ; chỉ dùng với `openai` |

Kết quả ở trên đo với `LLM_PROVIDER=openai`, `LLM_MODEL=solar-pro-4`, `LLM_BASE_URL=https://api.upstage.ai/v1` và `LLM_REASONING_EFFORT=medium`. Trên phần dev, tắt suy luận thì nhanh hơn nhưng chỉ đúng 29/39 thay vì 35/39.

</details>

<details>
<summary><b>Gửi mã qua email thật và đăng nhập bằng Google</b></summary>

Cả hai đều miễn phí. Điền trong `.env`:

| Biến | Giá trị |
| --- | --- |
| `SMTP_USER` | địa chỉ Gmail dùng để gửi, ghi đầy đủ |
| `SMTP_PASSWORD` | mật khẩu ứng dụng 16 chữ, không phải mật khẩu Gmail |
| `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` | khóa tạo ở Google Cloud |

[Hướng dẫn lấy từng khóa](docs/tai-khoan.md). Xong thì gửi thư thử:

```powershell
docker compose exec api datasteward test-mail ten-cua-ban@gmail.com
```

</details>

<details>
<summary><b>Nhận tin khi có sự cố mới hoặc pipeline hỏng</b></summary>

**Qua email:** khai báo hộp thư gửi như mục trên, rồi mỗi người tự bật ở trang **Tài khoản**.

**Qua Slack:** tạo một webhook, đặt địa chỉ vào `ALERT_WEBHOOK_URL` trong `.env`, chạy lại `docker compose up -d`, rồi gửi tin thử:

```powershell
docker compose exec api datasteward test-alert
```

Discord thì thêm `/slack` vào cuối địa chỉ webhook.

Tin chỉ gửi khi có sự cố mới, cảnh báo đã đổi, hoặc một bước của Dagster bị lỗi. `demo`, `inject` và phần đánh giá cố ý tạo lỗi nên không gửi.

</details>

## Cấu trúc thư mục

```text
src/datasteward/
├── generator/      sinh dữ liệu bán hàng giả, đổi dữ liệu Olist sang dạng file mỗi ngày
├── faults/         cố ý tạo lỗi để thử
├── ingestion/      lấy file từ nguồn về và nạp vào raw
├── checks/         kiểm tra chất lượng, mở sự cố, gửi cảnh báo
├── agent/          vòng lặp agent, công cụ, lớp chặn SQL
├── evaluation/     chấm điểm các phương pháp
├── auth/           mật khẩu, mã qua email, phiên đăng nhập, Google
├── api/            FastAPI
├── orchestration/  Dagster
└── pipeline.py     nhật ký từng lần chạy, chạy lại từ web
dbt/                biến đổi raw → staging → mart
web/                giao diện React
sql/                tạo bảng và phân quyền
benchmarks/         đo tốc độ với hàng triệu dòng
tests/              test Python
docs/               tài liệu
```

## Phát triển

<details>
<summary>Cài đặt, chạy test và đo tốc độ</summary>

Cần thêm [`uv`](https://docs.astral.sh/uv/) và Node 24, và PostgreSQL của Docker Compose đang chạy.

```powershell
uv sync
```
```powershell
uv run pytest
```
```powershell
npm --prefix web ci
```
```powershell
npm --prefix web test
```

Test Python dùng database riêng `datasteward_test`, không đụng dữ liệu đang có. Muốn chạy nhiều phần cùng lúc thì mỗi phần cần `TEST_DB_SUFFIX`, `DBT_DIR` (một bản sao của `dbt/`) và `--basetemp` riêng.

Xem mọi lệnh của pipeline:

```powershell
uv run datasteward --help
```

Đo tốc độ với hàng triệu dòng, trên một database tạm tự tạo và tự xóa:

```powershell
uv run python benchmarks/run.py
```

[GitHub Actions](.github/workflows/ci.yml) chạy test Python chia năm phần song song, kiểm tra định dạng, test và build web, và so kiểu dữ liệu của web với API.

</details>

## Tài liệu

| Muốn biết | Đọc |
| --- | --- |
| Hệ thống phải làm được gì | [Yêu cầu và use case](docs/01-yeu-cau-va-usecase.md) |
| Các phần ghép với nhau ra sao | [Kiến trúc](docs/02-kien-truc.md), [database](docs/03-database.md), [API và web](docs/05-api-va-web.md) |
| Chạy với dữ liệu bán hàng thật của Olist | [Dữ liệu thật](docs/du-lieu-that.md) |
| Agent và cách chấm điểm | [Agent và đánh giá](docs/04-agent-va-danh-gia.md), [chạy đánh giá](docs/danh-gia.md) |
| Khai báo hộp thư gửi mã và khóa Google | [Tài khoản](docs/tai-khoan.md) |
| Vì sao chọn cách này mà không chọn cách khác | [Các quyết định](docs/quyet-dinh.md) |
| Học từng phần, kèm câu hỏi phỏng vấn | [docs/hoc/](docs/hoc/) |
| Đưa bản demo lên mạng | [Demo online](docs/demo-online.md) |

## Giới hạn

- **Agent mới được chấm với một model, mỗi ca một lần.** Chưa ai chấm tay xem lời giải thích của nó có đúng hết không.
- **Agent viết tiếng Việt chưa sạch:** 17 trên 68 kết luận có lẫn từ tiếng Trung, Hàn hoặc Nga.
- **Chưa gửi cảnh báo tới Slack hay Discord thật,** mới thử với máy chủ giả trong test.
- **Dữ liệu và lỗi đều là tổng hợp.** Kết quả không nói lên độ chính xác trên dữ liệu thật. Đã có [bộ nhập dữ liệu thật của Olist](docs/du-lieu-that.md) nhưng mới thử với vài đơn mẫu, chưa chạy với bộ đầy đủ.
- **Chưa phân quyền theo vai trò.** Ai đăng ký được thì cũng duyệt và chạy lại pipeline được.
- **Đăng nhập bằng Google** mới thử với máy chủ giả trong test, chưa thử với Google thật. Gửi thư thì Gmail đã nhận một thư thử.
- **Máy tắt hẳn hoặc database hỏng thì không ai được báo,** vì chính nơi gửi tin cũng không chạy.
- **Chỉ có năm loại lỗi.** Không xử lý dữ liệu theo thời gian thực, không tự sửa dữ liệu.
