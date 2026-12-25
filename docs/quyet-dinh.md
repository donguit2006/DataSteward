# Quyết định khi xây dựng

Ghi lại những chỗ tài liệu thiếu, mâu thuẫn hoặc có nhiều cách làm.

## Giai đoạn 0

- **Cổng:** máy đang có container khác giữ 5173, 5174, 5433, 3002 nên dự án dùng 15432 (PostgreSQL), 13000 (Dagster), 18000 (API), 18080 (web), 18081 (Vite dev). Tất cả chỉ mở ở `127.0.0.1`.
- **Sửa `001_init.sql`:** `CREATE ROLE datasteward_agent_ro` chỉ chạy khi role chưa có. Role thuộc cả cụm PostgreSQL, nên nếu không sửa thì database test (cùng cụm) không khởi tạo được bằng chính file này.
- **Database test riêng** (`datasteward_test`) trên cùng server, thay vì thêm container thứ hai.
- **TypeScript 5.x** thay vì 7.x: `openapi-typescript` (sinh type từ OpenAPI) chưa hỗ trợ bản 7.
- **dbt-core 1.12** thay vì 2.0: bản 2.0 vẫn là release candidate.
- **`127.0.0.1` thay cho `localhost` trong URL database:** trên Windows `localhost` thử IPv6 trước, mỗi kết nối chậm thêm khoảng 2 giây.
- **Có giá trị mặc định trong compose** để máy mới chạy được ngay không cần `.env`. Mật khẩu mặc định chỉ dùng cho máy cá nhân.

## Giai đoạn 1

- **Thiếu file** được ghi là `failed` với checksum rỗng, các file khác vẫn nạp.
- **File hỏng** nghĩa là: không phải UTF-8, sai cú pháp CSV, không có tiêu đề, tiêu đề trùng hoặc trống, số ô trong dòng không khớp tiêu đề. Thừa hoặc thiếu cột thì không phải file hỏng.
- **Asset Dagster không báo lỗi khi một file hỏng,** chỉ ghi cảnh báo. Bước kiểm tra phía sau sẽ tạo sự cố, đúng nguyên tắc "lỗi lộ ra ở bước kiểm tra".
- **Ngày đầu tiên** của nguồn chứa toàn bộ danh mục ban đầu (200 khách, 40 sản phẩm).
- **Giá là bội số của 1000** để kịch bản `unit_error` (chia 1000) vẫn ra số nguyên, không làm lộ lỗi qua thay đổi kiểu.
- **pytest dùng `.pytest_tmp/` trong dự án** vì thư mục tạm chung của pytest trên máy này bị chặn quyền.

## Giai đoạn 2

- **dbt test ở mức `warn`,** vì tài liệu yêu cầu lỗi không làm dbt dừng giữa chừng. Nơi kết luận dữ liệu lỗi là module `checks`.
- **Khử trùng lặp ở dimension,** lấy bản ghi của lần nạp mới nhất. Quy tắc "không khử trùng lặp" chỉ áp dụng cho staging.
- **Gọi dbt bằng tiến trình con,** không dùng gói `dagster-dbt`. CLI, Dagster và bộ đánh giá cùng dùng một hàm, và ít một thư viện phải khớp phiên bản.
- **Image Docker chạy sẵn `dbt parse`** để container API có `manifest.json` mà không phải chia sẻ thư mục `target` với Dagster.

## Giai đoạn 3

- **`avg_amount_daily` áp dụng thêm cho `stg_payments`.** Tài liệu chỉ ghi `stg_orders`, nhưng kịch bản `unit_error` cần đổi bảng gốc; nếu giữ nguyên thì lỗi ở `payments` không bị phát hiện.
- **Số dòng đếm ở `raw` theo ngày của lần nạp,** vì `order_items` không có cột ngày.
- **Chưa đủ 3 ngày lịch sử** thì luật so sánh coi là đạt.
- **Cấy lỗi chỉ ở ngày cuối của lịch sử.** Biến thể "đổi ngày" là đổi ngày bắt đầu lịch sử.
- **Nạp trùng `order_items` và `payments`** được phát hiện bằng `row_count_daily`, vì `unique_order_id` chỉ xét đơn hàng.
- **Chạy lại một ngày:** sự cố giữ trạng thái, danh sách cảnh báo thay bằng lần chạy mới nhất. Nếu lần chạy lại đạt hết thì sự cố vẫn giữ nguyên để người phụ trách tự đóng. *(Đã thay ngày 24/12/2026, xem mục "Khép vòng sự cố".)*
- **Lịch Dagster mặc định tắt,** vì không có hệ thống nguồn gửi file mỗi ngày.

## Giai đoạn 4

- **`submit_conclusion` được tính là một bước** và cũng được lưu, kể cả khi bị từ chối. Lượt LLM trả lời mà không gọi công cụ được lưu với `tool_name = none`.
- **Bằng chứng chỉ được trỏ tới bước chạy thành công,** chặt hơn yêu cầu "bước có tồn tại".
- **Không ép LLM gọi công cụ** (`tool_choice` là `auto`): các model Claude mới trả lỗi 400 khi bị ép. Vòng lặp tự nhắc.
- **`AGENT_MAX_TOKENS` kiểm tra trước mỗi lượt,** tính cả token vào và ra, gồm cả phần đọc từ cache. Lượt cuối có thể vượt nhẹ. (Đã đổi ngày 24/12/2026, xem mục cuối.)
- **LLM từ chối trả lời hoặc bị cắt giữa chừng** thì lần điều tra là `failed`. Không tự chuyển sang model khác, vì kết quả đánh giá phải thuộc về đúng model đã khai báo.
- **Ba giá trị `LLM_PROVIDER`:** `anthropic`, `openai` (mọi API tương thích), `scripted` (kịch bản cố định để xem thử, không phải LLM).
- **`LLM_MODEL` để trống** với `anthropic` thì dùng `claude-opus-5-5`.
- **Sự cố đã `confirmed` không điều tra lại được,** tránh ghi đè kết luận đã duyệt.
- **Agent không đọc được `information_schema` qua `run_sql`.** Danh sách bảng và cột đã có sẵn trong ngữ cảnh ban đầu.

## Giai đoạn 5

- **Đánh giá chạy trên database chính** và xóa `raw`, `ops` như tài liệu mô tả. CLI hỏi xác nhận trước khi xóa.
- **Số bước:** `rules` là 0, `llm_single` là 1, `agent` là số dòng `agent_step`. Thời gian chỉ tính phần chẩn đoán, không tính phần chuẩn bị dữ liệu.
- **Đúng bảng** nghĩa là đúng bảng `raw`. "orders" được hiểu là "raw.orders"; "staging.stg_orders" tính là sai.
- **`llm_single` trả JSON trong văn bản,** không dùng structured output, để chạy được với mọi nhà cung cấp. Câu trả lời sai định dạng tính là sai.
- **`eval run` từ chối client `scripted`** để kết quả không bị nhầm là của LLM.

## Giai đoạn 6

- **API trả 503 `llm_not_configured`** nếu chưa có API key, trước khi tạo bản ghi điều tra.
- **Duyệt lại một lần điều tra cũ** không đổi trạng thái sự cố; trạng thái theo lần mới nhất.
- **Khi API khởi động, mọi lần `running` bị đánh dấu `failed`.** Hệ quả: khởi động lại API trong lúc đang chạy `investigate` bằng CLI sẽ đóng cả lần đó. Chấp nhận vì chỉ có một người dùng.
- **Màu theo chế độ sáng/tối của hệ điều hành.** Không có nút đổi. (Đã bỏ khi làm lại giao diện.)

## Giai đoạn 7

- **SSE hỏi database mỗi 0,5 giây** thay vì dùng hàng đợi hay `LISTEN/NOTIFY`. Đủ cho một người dùng.
- **Lineage tô lỗi theo lần kiểm tra mới nhất của ngày dữ liệu mới nhất,** không gộp lỗi của các ngày cũ.
- **`SCRIPTED_DELAY_SECONDS`** làm client kịch bản chạy chậm lại để xem giao diện. Không ảnh hưởng LLM thật.

## Giai đoạn 8

- **"Bản demo online"** trong kế hoạch: dự án chuẩn bị đủ chế độ chỉ đọc, dữ liệu và hướng dẫn. Thuê máy chủ và đưa lên mạng là việc của chủ dự án.
- **Lệnh `datasteward demo`** (không có trong tài liệu gốc) nạp 30 ngày có bốn sự cố, vì `inject` chỉ tạo một sự cố mỗi lần.
- **Dữ liệu demo không có khóa mồ côi.** Khách bị thiếu không được gửi lại, nên các ngày sau cũng bị báo và che các sự cố khác.
- **`/api/health` có thêm `replay_mode`** để web biết mà ẩn nút.
- **`trace` chỉ trả về cho ca sai,** để trang Đánh giá nhẹ.

## Giai đoạn 9

- **Bộ thử thách gồm 10 ca:** 4 lỗi kép, 6 cảnh báo giả (khuyến mãi, ngày vắng khách, đơn bán buôn). Tài liệu gốc không nêu số lượng.
- **Chấm lỗi kép:** đúng một trong hai lỗi là đạt, vì `Conclusion` chỉ chứa một loại lỗi. Có nhắc đủ hai lỗi hay không thì chấm tay.
- **Cảnh báo giả có đáp án `inconclusive`,** theo định nghĩa đã ghi sẵn trong prompt từ giai đoạn 4 và 5. Prompt không được sửa khi thêm bộ này.
- **Không thêm cột vào bảng `eval`.** Bộ kịch bản được ghi trong `params.suite`.

## Bộ khó và kết luận "không phải lỗi" (14/12/2026)

- **Bộ khó thay bộ thử thách 10 ca ở giai đoạn 9.** Hai bộ cùng mục đích, giữ cả hai chỉ gây rối. Kết quả cũ của `rules` (4/10) vẫn nằm trong database với `suite = 'challenge'` nhưng không hiện trên web. Đáp án cũ của cảnh báo giả là `inconclusive`, nay là `not_an_error`.
- **Tên kết luận: `not_an_error`.** Trước đây `inconclusive` mang hai nghĩa, "chưa biết" và "dữ liệu đúng". Người duyệt cần phân biệt hai trường hợp này.
- **`not_an_error` phải có bằng chứng** nhưng không cần nêu bảng.
- **Prompt lên v2, chỉ đổi định nghĩa hai kết luận trên.** Không thêm gợi ý cách phân biệt khuyến mãi với lỗi đơn vị, vì như vậy là chép đáp án của bộ khó vào prompt. Agent và `llm_single` nhận định nghĩa giống hệt nhau.
- **`rules` được làm mạnh thêm một luật:** số đơn tăng mà `unique_order_id` vẫn đạt thì là đơn thật. Nó suy ra từ chính cảnh báo `rules` đã nhận được. Không có luật này thì `rules` không bao giờ trả lời được `not_an_error`, so sánh sẽ bất lợi cho nó. Luật được viết và thử trên phần dev (s01, h33). Trước đó đã biết `rules` sai ca khuyến mãi của bộ thử thách cũ, và h33, h34 dùng lại dạng ca này, nên kết quả ở h34 không hoàn toàn là "chưa thấy bao giờ".
- **Không cho `rules` đọc dữ liệu.** Nếu có thêm truy vấn so tổng đơn với dòng hàng thì nó sẽ giải được nhiều ca hơn. Đó là giới hạn của phép so sánh: `rules` đại diện cho người chỉ nhìn cảnh báo.
- **Tham số kịch bản được chỉnh để cảnh báo chồng nhau,** không nhìn vào điểm của phương pháp nào. Bản nháp đầu bị test chặn vì đơn hủy không bị lỗi đơn vị, làm lệch tỉ lệ giữa hai cảnh báo và lộ đáp án.
- **`eval run` có thêm `--suite main|hard`,** tách khỏi `--split`. Một lượt chạy chỉ thuộc một bộ.
- **Database cũ nâng cấp bằng một file SQL** trong `sql/migrations/`. Chưa cần công cụ migration cho một thay đổi.

## Chạy lặp và chấm theo cặp (19/12/2026)

- **Thêm trước khi có kết quả LLM nào,** nhưng sau khi đã biết `rules` đúng 22/38 ở bộ khó. Cách chấm theo cặp không làm thay đổi điểm cũ, chỉ là một con số thêm vào.
- **Cặp tính cả loại lỗi và bảng gốc,** giống cột "đúng cả hai" ở nơi khác.
- **Ghép lần n với lần n.** Các lần chạy độc lập nên ghép theo số thứ tự không thiên vị bên nào.
- **Chuẩn bị dữ liệu một lần cho mọi lần lặp của một kịch bản,** để không phải nạp lại và chạy dbt. `docs/04` viết "mỗi kịch bản: reset", nên vẫn đúng.
- **`rules` từ chối `--repeat`** vì luôn cho cùng kết quả.
- **Không cho `--resume` khi prompt đã đổi phiên bản,** để một lượt không trộn hai prompt.
- **Web so sánh bằng phần trăm kèm phân số,** vì `rules` chạy một lần còn LLM chạy nhiều lần.

## Trần token và đối chứng SQL viết sẵn (24/12/2026)

- **Làm trước khi có kết quả LLM nào,** để cách đo không bị chỉnh theo điểm của agent.
- **Trần token không tính phần đọc từ cache.** Mỗi lượt gửi lại cả lịch sử, nên cách đếm cũ tính một đoạn văn bản nhiều lần. Ví dụ mỗi lượt thêm 4.000 token thì agent bị cắt sau bước 7, dù nội dung mới chỉ khoảng 28.000 token. Lần bị cắt thành `inconclusive` và bị chấm sai, tức là đo cái trần chứ không đo agent.
- **Giữ nguyên trần 100.000.** Nó vẫn chặn trường hợp agent kéo về quá nhiều dữ liệu. Máy chủ không báo số token cache thì mọi token đều bị tính như cũ, nên cần tăng `AGENT_MAX_TOKENS`.
- **Báo trước lượt cuối khi sắp hết token,** giống khi sắp hết bước. Ước lượng đơn giản: lượt tới tốn bằng lượt vừa rồi.
- **`tokens` vẫn là tổng,** thêm cột `cache_read_tokens` cho phần đọc từ cache. Hai loại có giá khác nhau nên cần cả hai để tính tiền.
- **Thêm `playbook`** để trả lời câu hỏi "vài câu SQL viết sẵn có đủ không". Nó dùng đúng user chỉ đọc của agent.
- **`playbook` không phải so sánh ngang điều kiện.** Người viết đã đọc code cấy lỗi của cả hai bộ, kể cả tham số holdout. Test chỉ dùng dev, nhưng điểm holdout của nó không phải là "chưa thấy bao giờ".
- **Kết quả: 30/30 và 38/38.** Hệ quả là trên hai bộ này agent không thể hơn `playbook` về độ chính xác. Giữ kết quả này trong README thay vì làm đề khó thêm cho `playbook` thua.
- **`rules` giữ nguyên,** không gộp với `playbook`. Hai cái trả lời hai câu hỏi: chỉ nhìn cảnh báo thì được tới đâu, và biết trước phải so cái gì thì được tới đâu.

## Khép vòng sự cố (24/12/2026)

- **Nạp lại thì xóa dòng cũ trong `raw` và chèn dòng mới, trong một transaction.** Cách khác là giữ dòng cũ và đánh dấu hết hiệu lực. Khi đó mọi nơi đọc `raw` (luật kiểm tra, dbt, SQL của agent) đều phải nhớ lọc, quên một chỗ là sai số. Cái giá: dòng của file cũ không còn trong database. Nhật ký nạp, cấu trúc file cũ và các bước điều tra vẫn còn. Muốn giữ cả file cũ thì lưu file theo phiên bản ở nơi khác, dự án chưa làm.
- **Thay tự động, không cần cờ.** Mỗi bảng mỗi ngày chỉ có một file, nên file mới của cùng ngày luôn là bản thay thế. `--force` giữ nghĩa cũ, cố ý chèn thêm một bản để mô phỏng lỗi nạp trùng, không dùng để sửa.
- **File mới không đọc được thì giữ nguyên dữ liệu cũ.** Nhưng file đọc được mà thiếu dòng thì vẫn thay; bước kiểm tra sẽ báo.
- **Sự cố chỉ tự đóng khi mọi luật của ngày đó đạt,** không đóng ngay lúc nạp. Nạp lại chưa chắc đã đúng.
- **`confirmed` vẫn tính là đang mở.** Trước đây trang Tổng quan ẩn cả `confirmed` và `rejected`, dù dữ liệu chưa sửa. Test cũ khẳng định cách ẩn này nên đã được viết lại theo quy tắc mới.
- **Cảnh báo khác lần kiểm tra trước thì mở lại sự cố.** Cần cho ngày có hai lỗi: sửa xong một lỗi mà sự cố vẫn `confirmed` thì không điều tra lỗi còn lại được. So cả số đo, nên lỗi khác nguyên nhân mà trùng tên luật vẫn bị phát hiện.
- **Đóng bằng tay phải có lý do,** vì cảnh báo vẫn còn. Chưa có nút mở lại bằng tay.
- **Đang điều tra mà dữ liệu được sửa** thì sự cố thành `resolved`, lần điều tra vẫn chạy nốt nhưng không ghi đè trạng thái.
- **Kiểm tra đọc `staging` (view), nên đạt được cả khi `mart` chưa build lại.** Chạy bằng CLI phải theo thứ tự `ingest`, `transform`, `check`. Dagster luôn chạy đúng thứ tự này.
- **Web không có nút nạp lại.** Hệ thống không tự sửa dữ liệu; đưa file đúng vào là việc của người vận hành.

## Build theo khoảng ngày và backfill (25/12/2026)

- **Người gọi nói rõ build ngày nào,** dbt không tự dò lần nạp mới. Dò theo `load_id` thì không thấy dòng của file cũ đã bị xóa, và sai hẳn khi `demo` đánh số `load_id` lại từ 1. Pipeline vốn đã biết mình vừa nạp ngày nào.
- **Quên truyền ngày thì báo lỗi.** `dbt build` không có biến và không có `--full-refresh` sẽ dừng, dữ liệu giữ nguyên. Tự đoán có thể làm mart thiếu dữ liệu mà không ai biết.
- **Mặc định vẫn là build toàn bộ.** `transform`, `demo` và phần đánh giá dùng cách này vì luôn đúng. Chỉ Dagster, `backfill` và `transform --start` build theo khoảng ngày.
- **Tự viết lệnh xóa trong `pre_hook`, không dùng `unique_key` của dbt.** Với `unique_key`, dbt chỉ xóa những ngày có mặt trong dữ liệu mới. File sửa lại mà không còn dòng nào thì dòng cũ của ngày đó ở lại mãi. `pre_hook` chạy cùng transaction với lệnh chèn, nên chèn lỗi thì dòng cũ còn nguyên.
- **Không dùng khóa nghiệp vụ để ghi đè.** Dòng trùng do nạp hai lần phải hiện ra ở mart, ghi đè theo khóa sẽ che mất lỗi đó.
- **`fct_order_line` chỉ nối đơn với dòng hàng của cùng ngày.** Nhờ vậy một ngày của fact chỉ phụ thuộc file của ngày đó. Nguồn hiện tại luôn gửi hai loại này cùng ngày. Nếu sau này dòng hàng đến muộn hơn đơn thì `order_date` sẽ là NULL, và phải đổi cách nối.
- **Chỉ hai bảng fact là incremental.** Dimension, `dim_date` và bảng tổng hợp vẫn build lại hết: bảng nhỏ, cách làm đơn giản hơn.
- **dbt test chỉ xét các ngày vừa build.** Nếu không, mỗi ngày vẫn phải quét cả lịch sử. Build toàn bộ thì test vẫn xét toàn bộ.
- **Dimension chọn bản ghi theo ngày của file, rồi mới tới `load_id`.** Trước đây chỉ xếp theo `load_id`, nên nạp lại một ngày cũ sẽ đưa thông tin cũ của khách đè lên thông tin mới.
- **Backfill nhiều ngày trong Dagster gộp thành một lần chạy.** Phần lớn thời gian của một lần build nhỏ là khởi động dbt, chạy riêng từng ngày sẽ trả giá đó nhiều lần. Đổi lại, một bước lỗi thì cả khoảng ngày phải chạy lại; nạp lại không sinh dòng trùng nên chạy lại an toàn.
- **Vẫn chỉ cho một run cùng lúc,** vì mọi lần build đều tạo lại dimension và bảng tổng hợp.
- **`row_count_daily` và `avg_amount_daily` hỏi nhật ký nạp trước** để chỉ đọc 8 ngày cần so, không gom nhóm cả lịch sử. Kết quả không đổi.
- **Lineage không hiện `ops.load_history`.** Fact đọc bảng này để biết ngày của file, nhưng nó không phải dữ liệu bán hàng.
- **Database có mart từ bản cũ phải chạy `datasteward transform` một lần,** vì hai bảng fact cũ chưa có `business_date`. Không cần file SQL nâng cấp: mart luôn dựng lại được từ `raw`.

## Cảnh báo và CI (25/12/2026)

- **Gửi tin qua webhook kiểu Slack, bằng thư viện chuẩn của Python.** Một dạng tin `{"text": "..."}` là đủ, không cần thêm thư viện hay viết riêng cho từng dịch vụ.
- **Chỉ báo khi sự cố mới hoặc cảnh báo khác lần trước.** Đây cũng là điều kiện để sự cố mở lại, nên tin nhắn và trạng thái trên web không lệch nhau. Báo lại mỗi lần chạy thì người nhận sẽ sớm bỏ qua mọi tin.
- **Một lần chạy gửi một tin,** kể cả khi backfill nhiều ngày. Tin rút gọn còn 4 sự cố, mỗi sự cố 3 cảnh báo; phần còn lại xem trên web.
- **Gửi sau khi commit.** Gửi trước mà commit hỏng thì tin nói về một sự cố không tồn tại.
- **Không gửi được thì ghi log, không làm hỏng pipeline.** Thử tối đa 3 lần. Vẫn hỏng thì tin đó mất: lần chạy sau thấy cảnh báo như cũ nên không gửi lại. Sự cố vẫn nằm trên web. Muốn chắc chắn hơn thì phải lưu trạng thái đã gửi vào database, dự án chưa làm.
- **Địa chỉ webhook là bí mật.** Thông báo lỗi không bao giờ chứa địa chỉ này; có test cho từng loại lỗi.
- **Nơi gọi quyết định có báo hay không,** không phải `run_checks`. Nhờ vậy `demo`, `inject` và phần đánh giá không gửi tin về lỗi giả.
- **Pipeline hỏng thì không có sự cố nào được tạo,** nên phải báo riêng. Đã làm ở phần [Nhật ký lần chạy](#nhật-ký-lần-chạy-và-sửa-dữ-liệu-trên-web-25122026).
- **CI bật PostgreSQL bằng `docker-compose.yml`,** không dùng `services` của GitHub Actions. `services` khởi động trước khi có code nên không chạy được file SQL tạo bảng và user chỉ đọc.
- **Chia test theo file, phần cuối nhận mọi file chưa kể tên.** Thêm file test mới thì nó tự chạy, không cần sửa CI.
- **CI không cần secret nào** và chỉ có quyền đọc code. Test dùng client LLM giả.
- **Ghim `setup-uv` theo mã commit.** Nhà phát hành không có tag rút gọn `v10`, và mã commit không đổi nội dung được như tag.
- **CI chưa build image Docker.** Cần thì thêm sau; hiện phải tự chạy `docker compose up --build` để biết.

## Dọn file trước khi công khai (25/12/2026)

- **Bỏ các file nâng cấp database trong `sql/migrations/`.** Database duy nhất cần chúng đã nâng cấp xong; người mới tạo database từ các file trong `sql/`. Từ nay đổi schema mà cần giữ dữ liệu thì viết file nâng cấp mới, như `sql/002_auth.sql`.
- **Bỏ hai prompt `v1`.** Không có kết quả nào được chạy bằng chúng. Quy tắc cũ vẫn giữ: prompt đã có kết quả thì không sửa và không xóa.

## Lượt cuối của agent và mức suy luận (25/12/2026)

Rút ra từ lần đầu chạy với LLM thật (`solar-pro-4`), trên các ca dev.

- **Lượt cuối chỉ còn công cụ nộp kết luận.** Trước đây chỉ nhắc bằng lời. Ở ca `s01`, agent đã đủ bằng chứng từ bước 4 nhưng bỏ qua lời nhắc, chạy thêm một câu SQL và hết lượt.
- **Với API kiểu OpenAI thì ép gọi luôn công cụ đó.** Chỉ rút gọn danh sách là chưa đủ: 2 trong 8 lần chạy thử, model vẫn gọi `run_sql` dù nó không còn trong danh sách. Với Anthropic thì không ép, vì các model mới trả lỗi 400.
- **Công cụ khác gọi ở lượt cuối thì không chạy,** ghi thành bước lỗi. Kết quả của nó không ai dùng nữa.
- **Không gợi ý cách tìm nguyên nhân.** Thay đổi này chỉ bảo đảm agent nộp câu trả lời của chính nó, đúng hay sai vẫn chấm như cũ. Agent vẫn được chọn `inconclusive`.
- **Cái giá với Anthropic:** đổi danh sách công cụ làm mất cache của lượt cuối, nên lượt đó tốn hơn.
- **`LLM_REASONING_EFFORT` để trống theo mặc định.** Có model mặc định tắt suy luận, có model không nhận tham số này. Đặt cùng `anthropic` thì báo lỗi, không lặng lẽ bỏ qua.
- **Mức suy luận ghi vào tên model đã lưu,** ví dụ `solar-pro-4 (suy luận: medium)`. Nhờ vậy không trộn hai cấu hình vào một lượt chấm khi dùng `--resume`.
- **Kết luận bị từ chối ở lượt cuối thì được sửa một lần,** nên một cuộc điều tra có thể dài hơn giới hạn một bước. Đã gặp hai lần khi chạy thử: gửi `evidence` dưới dạng chuỗi, và dẫn tới một bước đã lỗi. Trước đây cả hai đều bị ghi là "chưa có kết luận", dù agent đã có câu trả lời. Chỉ một lần, để model hỏng định dạng không chạy mãi.

## Trang doanh thu (25/12/2026)

- **Độ tin cậy xét theo sự cố, không theo luật.** Ngày còn sự cố chưa `resolved` là chưa tin được. Nếu xét theo luật thì ngày xả kho thật sẽ bị đánh dấu mãi, dù người phụ trách đã đóng với lý do "không phải lỗi".
- **`confirmed` vẫn là chưa tin được.** Biết nguyên nhân nhưng chưa sửa thì con số vẫn sai.
- **Tách "chưa kiểm tra" khỏi "tin được".** Không có sự cố có thể chỉ vì chưa ai kiểm tra ngày đó.
- **Vẫn hiện con số của ngày chưa tin được,** kèm nhãn và màu riêng. Giấu đi thì người xem không biết số nào đang sai, sai bao nhiêu. Tổng ở đầu trang chỉ cộng các ngày tin được.
- **Không dùng chênh lệch giữa doanh thu và tiền đã thu để kết luận.** Hai số lệch thì chắc chắn có chuyện, nhưng bằng nhau chưa chắc đúng: hai file cùng thiếu thì hai số cùng thấp.
- **Độ tin cậy tính lúc đọc, không lưu vào `mart`.** Sự cố đổi trạng thái thì trang đổi theo ngay, không phải chạy lại dbt.
- **Ngày có sự cố luôn hiện ra, kể cả khi chưa có doanh thu.** `agg_daily_revenue` chỉ có tới ngày của đơn cuối cùng. Nếu file đơn hàng mới nhất không tới mà bỏ qua ngày đó, trang sẽ lấy ngày hôm trước làm "mới nhất, tin được".
- **Giới hạn:** chỉ xét sự cố của chính ngày đó.

## File không tới hoặc bị hỏng (25/12/2026)

- **Thử trước khi sửa.** File không tới vốn đã mở sự cố qua `schema_match`. Lỗ hổng thật là bản sửa bị hỏng: bản cũ vẫn ở `raw`, mọi luật đều đạt, không ai biết nguồn vừa gửi bản mới.
- **Luật `file_loaded` xét lần nạp gần nhất,** không xét "ngày này có dữ liệu chưa". Gửi lại đúng file cũ thì đạt, vì như vậy là bản cũ vẫn đúng.
- **Lý do lưu vào `ops.load_history.error`.** Trước đây chỉ có trong log của Dagster, nên agent và người duyệt không thấy.
- **Giữ nguyên `schema_match`.** Khi ngày đó không có file nào nạp được thì cả hai luật cùng báo, thêm một dòng nhưng không sai. Gỡ phần này ra thì cách chấm của luật if/else đổi theo, mà không được lợi gì.
- **So cả lý do khi xét "cảnh báo có đổi không".** File không tới rồi file hỏng đều đo được 0. Không so lý do thì sự cố đã đóng sẽ không mở lại.
- **File chỉ có dòng tiêu đề không bị coi là gửi nhầm.** Hai ngày không có sản phẩm mới thì hai file giống hệt nhau. Trước đây ngày thứ hai bị bỏ qua và bị báo lỗi.
- **Chưa thêm ca đánh giá cho loại này.** 68 ca hiện có không ca nào có file hỏng, nên luật mới luôn đạt ở đó và cảnh báo của chúng không đổi.
- **Database tạo trước thay đổi này cần thêm cột** `error` vào `ops.load_history` thì code mới mới nạp được.

## Lịch sử khách hàng và sản phẩm (25/12/2026)

- **Tính lịch sử từ `raw`, không dùng `dbt snapshot`.** Snapshot ghi theo lúc chạy lệnh, nên nạp bù hay sửa một ngày cũ sẽ cho lịch sử sai. `raw` giữ đủ mọi bản ghi kèm ngày của file.
- **`valid_to` là ngày bắt đầu của phiên bản sau,** không tính ngày đó. Ghép bằng `>= valid_from` và `< valid_to` thì mỗi ngày khớp đúng một phiên bản.
- **Gửi lại y như cũ không tạo phiên bản mới.**
- **`agg_daily_sales` tính lại từ ngày bắt đầu trở đi,** không chỉ trong khoảng build. Sửa thành phố của khách ở ngày 2 làm đổi doanh thu ngày 4. Test so kết quả build một phần với build toàn bộ.
- **Khách hoặc sản phẩm không có trong danh mục thì ghi "Không rõ",** không bỏ dòng. Bỏ đi thì tổng theo thành phố sẽ thấp hơn tổng cả ngày mà không ai biết vì sao.
- **Dữ liệu sinh ra có thêm thay đổi:** mỗi ngày 2 đến 5 khách chuyển thành phố, 0 đến 2 sản phẩm đổi giá. Dùng bộ số ngẫu nhiên riêng nên số đơn, khách mua và món hàng giữ như cũ; chỉ tiền của sản phẩm đã đổi giá là khác.
- **Không cần nâng cấp database.** Các bảng mới đều ở `mart`, dbt tự tạo ở lần build kế tiếp. Database đang có chỉ cần chạy `datasteward transform` một lần.

## Giao diện (25/12/2026)

- **Trang tổng quan mở đầu bằng câu trả lời,** "Dữ liệu ngày … tin được" hay "chưa tin được", rồi tới 30 ngày gần nhất. Biểu đồ số luật đạt bị bỏ vì ngày nào cũng gần bằng nhau.
- **Tổng quan và doanh thu dùng chung định nghĩa "tin được".** Trước đây ngày đã đóng với lý do "không phải lỗi" vẫn bị ghi "Có vấn đề" ở trang tổng quan nhưng "Tin được" ở trang doanh thu.
- **"Bị ảnh hưởng" tính theo bảng, không theo từng dòng hay từng cột.** Sơ đồ của dbt chỉ biết tới bảng. Vì vậy `dim_date` cũng bị đánh dấu khi đơn hàng lỗi, dù thực ra ngày tháng vẫn đúng. Báo thừa an toàn hơn báo thiếu.
- **Gộp các mục nhỏ thành "Các nơi khác"** khi có hơn 8 thành phố. Dữ liệu thật có thể có hàng nghìn.

## Làm lại giao diện từ đầu (25/12/2026)

- **Một khối là một thứ đếm được:** một đơn hàng, một ca chấm, một bảng. Khối trắng hoặc xanh tím là đúng, khối cam là sai hoặc chưa tin được, khung rỗng là chỗ thiếu. Màu cam không dùng để trang trí, và luôn đi kèm chữ. Quy ước này thay cho dấu gạch chéo trước đây.
- **Hình trên nền trời, chữ và bảng trên nền giấy, phần của agent trên nền tím đậm.** Người duyệt phân biệt được đâu là số đo của hệ thống, đâu là lời của LLM.
- **Trang Tổng quan dời từ `/` sang `/overview`,** vì `/` là trang đầu để giới thiệu. Địa chỉ các trang khác giữ nguyên, nên link trong tin cảnh báo vẫn đúng.
- **Thêm bốn gói cho web:** `three` (cảnh 3D ở trang đầu), `gsap` (nối cảnh với vị trí cuộn), và hai font Mona Sans, JetBrains Mono. Font nằm trong gói nên trang không tải gì từ bên ngoài. `three` dùng giấy phép MIT, font dùng OFL. `gsap` dùng miễn phí được nhưng theo giấy phép riêng của hãng, không phải mã nguồn mở.
- **3D chỉ có ở trang đầu và tải riêng,** khoảng 190 KB sau khi nén. Các trang làm việc vẽ khối bằng SVG. Máy không có WebGL vẫn đọc được trọn câu chuyện.
- **Chỉ một bộ màu sáng.** Hình khối dựa vào ánh sáng và bóng đổ, nên bản nền tối gần như phải vẽ và kiểm lại từ đầu.
- **Đăng nhập và đăng ký lúc này mới là giao diện.** Đã làm thật ở phần [Tài khoản](#tài-khoản-25122026).
- **API có thêm `story` cho từng ca chấm,** kể chuyện đã xảy ra bằng một câu. Câu này soạn từ tham số của kịch bản nên không lệch với đáp án, và chỉ có ở API kết quả chấm. Agent không thấy.
- **Số liệu trên trang đầu chép sẵn vào `facts.ts`,** để trang hiện ngay cả khi API đang tắt. Có test so lại với dữ liệu demo.
- **Ảnh xem trước tám trang chụp từ dữ liệu demo,** nằm ở `web/src/landing/screens`. Giao diện đổi thì phải chụp lại bằng tay.

## Dữ liệu thật (25/12/2026)

- **Chọn bộ Olist** vì có đủ năm loại file dự án cần, gồm cả thanh toán. Nơi ở ghi theo từng đơn và giá ghi theo từng món, nên theo dõi được thay đổi.
- **Đổi về đúng dạng file đang có,** không thêm nhánh riêng trong pipeline. Quy đổi cụ thể nằm ở [du-lieu-that.md](du-lieu-that.md).
- **Không đưa dữ liệu vào repository.** Giấy phép CC BY-NC-SA 4.0 và file lớn. Người dùng tự tải.
- **Chưa chỉnh ngưỡng cảnh báo cho dữ liệu này,** vì chưa chạy với bộ đầy đủ nên chưa có số để chỉnh.

## Chấm agent bằng LLM thật (25/12/2026)

- **Sửa công cụ và vòng lặp trước, sửa câu chữ sau.** Xem lại từng bước của các ca dev sai thì phần lớn là hết lượt hoặc bị bỏ kết luận vì lỗi hình thức, không phải suy luận kém.
- **`get_load_history` xem được mọi bảng trong một lần gọi,** và ngữ cảnh có thêm `passed_checks`. `llm_single` cũng nhận phần ngữ cảnh này để so sánh công bằng.
- **Lần sửa cuối bỏ riêng bằng chứng trỏ sai bước,** giữ kết luận nếu còn bằng chứng thật và hạ độ tin cậy xuống `low`. Trước đây một số bước ghi nhầm làm mất cả cuộc điều tra.
- **Bảng gốc phải là bảng `raw`.** Trước đây agent trả lời một bảng `mart` thì code vẫn nhận.
- **Tối đa 15 bước thay vì 10.** Khi chưa bật suy luận, hai mức này cho điểm gần như nhau (29 và 26 trên 39 ca dev). Giữ 15 vì ca khó cần 12 đến 15 bước khi có suy luận, còn ca dễ thì agent tự dừng sớm.
- **`investigate_v5` thêm hai câu so với v4.** Một câu yêu cầu viết bằng tiếng Việt, vì v4 có lúc viết tiếng Anh hoặc lẫn chữ Trung. Một câu nói rõ `not_an_error` không đòi phải biết lý do kinh doanh: agent từng thấy mọi bảng khớp nhau mà vẫn trả lời "chưa kết luận được" vì không biết hôm đó cửa hàng có chuyện gì. Câu này cũng có trong `single_v3`.
- **Bật suy luận `medium` khi chấm chính thức.** Với cùng prompt v4, trên dev được 35/39, so với 29/39 khi tắt. Mỗi ca mất khoảng một phút thay vì 38 giây, chấp nhận được vì agent chạy nền.
- **Không ép agent phân biệt "khóa mồ côi" với "thiếu dữ liệu" bằng luật trong code.** Với v4, hai ca dev sai ở đây đã tìm đúng file, chỉ gọi sai tên. Viết luật cho đúng hai ca đó là chỉnh theo đề.
- **Hai prompt `investigate_v5` và `single_v3` dùng chung một đoạn định nghĩa loại lỗi.** Khác nhau ở đó thì điểm chênh do đề bài chứ không do cách làm.
- **Không ép agent phải chọn một loại lỗi.** "Chưa kết luận được" vẫn bị tính là sai khi chấm, nhưng với người dùng thì đổ lỗi nhầm là kiểu sai tệ hơn.
- **Độ tin cậy và số lần được duyệt nằm ở trang Đánh giá.** Độ tin cậy lấy từ kết quả chấm; số lần được duyệt lấy từ sự cố của hệ thống. Hai con số trả lời hai câu hỏi khác nhau nên không gộp.
- **Sự cố tương tự là sự cố có đúng bộ luật không đạt này,** không tính giống một phần. Quy tắc này một câu SQL làm được và giải thích được ngay; chấm điểm giống nhau thì phải chọn ngưỡng.
- **Không đưa sự cố tương tự cho agent.** Bộ khó cho thấy cùng cảnh báo vẫn có thể khác nguyên nhân, nên lời nhắc dễ làm agent đoán theo lần trước thay vì kiểm tra. Người duyệt thấy phần này, kèm câu nhắc rằng lần này có thể khác.
- **Báo cáo sự cố soạn ở web, không thêm API.** Mọi thông tin cần có đã nằm trên trang. Báo cáo luôn ghi rõ kết luận đã có người duyệt hay chưa.

## Bản demo tĩnh (25/12/2026)

- **Lưu câu trả lời của API thành file JSON thay vì thuê máy chủ.** Bản demo chỉ để xem nên câu trả lời không đổi. Đặt được miễn phí trên GitHub Pages, không có database hay key nào để lộ.
- **Dữ liệu demo commit vào git (khoảng 0,5 MB).** Nhờ vậy GitHub build được mà không cần PostgreSQL và LLM. Đổi lại, API đổi dạng thì phải chạy lại `npm run demo:save`.
- **Workflow chỉ chạy khi bấm tay.** Tự chạy mỗi lần đẩy code thì sẽ báo đỏ cho tới khi chủ dự án bật Pages.
- **Giữ địa chỉ `/incidents/1` và dùng `404.html`.** Địa chỉ dạng `#/incidents/1` làm hỏng link "Bước N", vốn đã dùng dấu `#`.

## Tài khoản (25/12/2026)

- **Xem thì tự do, làm thì phải đăng nhập.** Điều tra tốn tiền LLM; duyệt và đóng sự cố là lời nói của một người cụ thể nên phải biết là ai. Kiểm tra ở API, không chỉ ẩn nút trên web.
- **Chưa phân quyền theo vai trò.** Ai có tài khoản cũng làm được cả ba việc. Công việc chọn lúc đăng ký chỉ là thông tin, không quyết định quyền.
- **Tự viết phần tài khoản, không dùng dịch vụ ngoài** như Auth0 hay Firebase. Toàn bộ chạy được trên máy cá nhân và giải thích được từng bước. Cái giá: phải tự lo các lỗ hổng quen thuộc, nên phần này có nhiều test nhất dự án.
- **Mật khẩu băm bằng Argon2id,** ở mức tối thiểu OWASP khuyên (19 MiB bộ nhớ, 2 vòng). Mã 6 số cũng băm như vậy: chỉ có một triệu khả năng, băm nhanh thì ai lấy được database sẽ dò ra ngay.
- **Mật khẩu từ 8 ký tự, không bắt có chữ hoa hay ký hiệu,** nhưng chặn mật khẩu quá phổ biến và mật khẩu lấy từ email. Khuyến nghị mới của NIST là 15 ký tự khi chỉ dùng mật khẩu; 8 dễ chấp nhận hơn cho một đồ án và đã có giới hạn số lần thử.
- **Phiên đăng nhập nằm trong database, không dùng JWT.** Đăng xuất một thiết bị, đổi mật khẩu hay xóa tài khoản thì có tác dụng ngay. Cái giá là mỗi yêu cầu cần đăng nhập phải hỏi database một lần.
- **Không báo "email này đã có tài khoản" trên web.** Trả lời giống nhau cho mọi email, chỉ nội dung thư khác. Người đăng ký nhầm vẫn biết vì họ đọc được thư. Đăng nhập sai cũng chỉ có một câu báo cho cả hai trường hợp, và luôn băm mật khẩu dù email không có tài khoản, để thời gian trả lời không lộ ra điều đó.
- **Mã phải đi cùng `ticket` của đúng trình duyệt đã xin.** Người lạ có mã mà không có ticket thì không dùng được. Mỗi mã sống 10 phút, sai 5 lần thì hỏng.
- **Mỗi địa chỉ nhận tối đa 5 thư mỗi giờ, cả hệ thống 300 thư mỗi ngày.** Gmail cá nhân gửi được khoảng 500 thư mỗi ngày; vượt thì Google khóa gửi.
- **Sai mật khẩu 5 lần thì email đó nghỉ 15 phút.** Ai đó có thể cố tình gõ sai để khóa người khác; người bị khóa vẫn vào được bằng Google hoặc đặt lại mật khẩu qua email.
- **Đăng nhập bằng Google tự viết theo OpenID Connect,** khoảng 100 dòng. ID token lấy thẳng từ Google qua TLS nên không kiểm tra chữ ký, tài liệu của Google cho phép. Nếu sau này nhận token từ trình duyệt thì bắt buộc phải kiểm tra.
- **Email Google trùng email đã đăng ký thì là một tài khoản,** vì cả hai bên đều đã chứng minh đọc được hộp thư đó. Chỉ áp dụng cho Gmail và email của tổ chức dùng Google; hộp thư nơi khác thì từ chối và mời đăng nhập bằng mật khẩu.
- **Hỏi số điện thoại và nơi làm việc** vì muốn hồ sơ đầy đủ, không tính năng nào cần tới chúng. Đăng ký bằng email thì bắt buộc điền, vào bằng Google thì để sau được. Trang đăng ký và trang giới thiệu nói rõ lưu gì, ai xem được.
- **Xóa tài khoản là xóa thật,** kể cả email trong nhật ký đếm thư. Các lần điều tra và duyệt vẫn còn vì là lịch sử của dữ liệu, chỉ mất tên người làm.
- **Chống CSRF bằng `Sec-Fetch-Site` và `Origin`,** trình duyệt tự gửi kèm nên trang web không phải mang thêm token. Cookie đặt `SameSite=Lax` là lớp thứ hai.
- **nginx chặn khi một địa chỉ gửi quá 30 lệnh tài khoản mỗi phút.** Mỗi lần kiểm tra mật khẩu tốn khoảng 19 MB bộ nhớ và vài chục mili giây, nên cần một lớp chặn trước khi tới API. Chạy bằng Vite khi phát triển thì không có lớp này.
- **Chưa khai báo hộp thư thì mã hiện trong log của API,** và web nói rõ điều đó. Nhờ vậy ai tải dự án về cũng thử được ngay.

## Nhật ký lần chạy và sửa dữ liệu trên web (25/12/2026)

- **Chọn những gì còn thiếu để đi trọn vòng "thấy lỗi, hiểu lỗi, sửa lỗi" trên web.** Trước đây muốn sửa phải vào máy chủ chép file rồi gõ lệnh. Đã cân nhắc và không làm: biểu đồ kinh doanh (dữ liệu là sinh ra nên không nói lên điều gì), sửa ngưỡng trên web (để trong file thì git giữ được lịch sử ai đổi gì), hỏi dữ liệu bằng tiếng Việt (chưa có cách chấm đúng sai).
- **Tách nơi cửa hàng để file (`data/source`) khỏi file pipeline đã nhận (`data/incoming`).** Trước đây `generate` ghi thẳng vào `data/incoming`, nên không phân biệt được file hỏng từ nguồn hay hỏng trên đường đi, và "lấy lại file" không có nghĩa gì.
- **Tự lấy file khi bản ở nguồn mới hơn, tính theo giờ ghi file.** Nhờ vậy file người dùng tải lên không bị bản cũ hơn ở nguồn đè mất. Muốn lấy lại bằng được thì có lựa chọn riêng. Cái giá: hai máy lệch giờ thì so sai.
- **File bị thay thì cất ở `data/archive`,** tên kèm phần đầu của checksum, cùng cách tính với `ops.load_history`. Chưa có lệnh dọn thư mục này.
- **Nhật ký nằm trong `ops`, không đọc từ Dagster.** Dagster chỉ biết những gì chạy trong nó. Lệnh `backfill` và nút trên web thì nó không thấy. Cả ba nơi đều bọc từng bước trong cùng một hàm `record_step`.
- **Nút trên web chạy pipeline ngay trong API, không gọi sang Dagster.** Không cần Dagster đang bật, và dễ hiểu hơn. Cái giá: API tắt giữa chừng thì lần chạy đó hỏng, phải bấm lại. Nạp lại không sinh dòng trùng nên bấm lại an toàn.
- **Mỗi lúc chỉ một bước được chạy,** nhờ một khóa của PostgreSQL gắn với kết nối. Hai lần dbt cùng dựng một bảng sẽ giẫm lên nhau. Tiến trình chết thì kết nối đứt và khóa tự mở, còn một cột "đang khóa" trong bảng thì sẽ kẹt mãi.
- **Khóa đó cũng cho biết lần chạy nào đã chết.** Có bước ghi "đang chạy" mà không ai giữ khóa thì tiến trình của nó đã mất, nên được ghi là hỏng. Giữa hai bước không ai giữ khóa, nên phải im lặng quá 10 phút mới coi là chết.
- **Chỉ báo pipeline hỏng khi chạy theo lịch hoặc từ Dagster.** Bấm trên web hay gõ lệnh thì người bấm đã thấy lỗi. Hai trường hợp vẫn không báo được là máy tắt hẳn và database không vào được. Muốn biết thì phải có một chương trình khác đứng ngoài canh.
- **Lỗi của dbt chỉ giữ phần tổng kết.** Thử cho một model hỏng thật mới thấy: nhật ký đầy đủ có cả mã màu của terminal và 40 dòng "đã xong", lỗi thật bị chìm mất.
- **Tải file lên thì chỉ kiểm tra có đủ cột không.** Giá trị sai để bước kiểm tra bắt, như với file từ nguồn, để không có hai bộ luật lệch nhau. Tối đa 10 MB.
- **Thư báo sự cố mặc định tắt, ai cần thì tự bật.** Người đăng ký chỉ để xem không nên bị nhận thư.

## Trang Chất lượng và Danh mục dữ liệu (25/12/2026)

- **Trang Chất lượng là dashboard của dự án.** Trang Tổng quan trả lời cho hôm nay, trang này trả lời cho cả tháng: luật nào hay báo, số đo đang ở đâu so với khoảng cho phép, xử lý mất bao lâu.
- **"Sạch ngay lần đầu" tính theo lần kiểm tra đầu tiên của mỗi ngày.** Tính theo lần mới nhất thì sửa xong là thành 100%, không còn biết nguồn hay gửi sai tới mức nào.
- **Khoảng cho phép vẽ theo từng ngày,** đọc lại từ kết quả của chính lần kiểm tra đó. Nó tính từ 7 ngày liền trước nên mỗi ngày một khác, vẽ một đường cố định là sai.
- **Năm số đo thành năm biểu đồ nhỏ,** không vẽ chung một biểu đồ hai trục. Số dòng và số tiền khác đơn vị, đặt chung thì ai cũng thấy ra một mối liên hệ không có thật.
- **Mô tả bảng và cột nằm trong file yml của dbt,** không có bảng mô tả riêng trong database. Cùng một câu hiện trên web và trong tài liệu của dbt. Có test bắt buộc mọi cột phải có mô tả, và mọi mô tả phải có cột.
- **Cột trùng nghĩa dùng chung một câu,** viết ở `dbt/models/columns.md`. `order_id` có mặt ở tám bảng nhưng chỉ định nghĩa một lần.
- **Kiểu của bảng raw lấy từ lần nạp gần nhất,** vì raw giữ cả dòng trong một ô JSON.
- **Gộp các bảng, đường đi dữ liệu và lần chạy vào một mục "Dữ liệu".** Thanh menu tám mục thì không vừa điện thoại.
