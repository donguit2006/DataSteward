import type { ReactNode } from 'react'
import type { Cube } from '../blocks/iso'

export type Layer = {
  name: string
  title: string
  text: ReactNode
  /** Chuyện của 257 đơn trùng khi tới tầng này */
  story: ReactNode
  tools: string
  code: string
  cubes: Cube[]
  /** Số khối cuối danh sách được tô cam: phần dữ liệu trùng */
  wrong?: number
  tiles?: boolean
  night?: boolean
}

const row = (length: number, z: number, y = 0, from = 0): Cube[] =>
  Array.from({ length }, (_, index) => [from + index, y, z])
const column = (height: number, x: number, z: number, from = 0): Cube[] =>
  Array.from({ length: height }, (_, index) => [x, from + index, z])
/** Biểu đồ cột: mỗi cột là một ngày. */
const days = [0, 1, 2, 3, 4].flatMap((x) => [...column(2, x, 1.5), ...column(2, x, 2.5)])

/** Thứ tự dữ liệu đi qua, từ dưới lên. Mỗi tầng rộng 5 x 5. */
export const LAYERS: Layer[] = [
  {
    name: 'File CSV',
    title: 'Mỗi ngày có năm file CSV',
    text: 'Khách hàng, sản phẩm, đơn hàng, món hàng và thanh toán. Cửa hàng không có thật: một chương trình sinh ra dữ liệu, rồi một chương trình khác cố ý làm hỏng vài ngày.',
    story: 'Ngày 16/10, file đơn hàng có 257 dòng được đưa vào hai lần.',
    tools: 'Python',
    code: 'src/datasteward/generator',
    cubes: [
      [0.1, 0, 0.7],
      [3.8, 0, 0.1],
      [1.7, 0, 0.2],
      [0.3, 0, 3.4],
      [3.9, 0, 3.7],
      [2.1, 0, 4],
      [1.2, 0, 1.9],
      [2.5, 0, 2.4],
      [3.7, 0, 1.9],
    ],
    wrong: 2,
  },
  {
    name: 'raw',
    title: 'Tầng raw giữ nguyên bản gốc',
    text: 'Mỗi dòng lưu thành một JSON, kể cả chỗ sai, nên nguồn có đổi tên cột thì việc nạp vẫn không gãy. File đã nạp rồi thì bỏ qua, file đã sửa thì thay trọn bản cũ của ngày đó.',
    story: 'Lần này file bị cố ý ép nạp lại, giả làm một thao tác sai. Bảng đơn hàng có đủ cả hai bản, 514 dòng.',
    tools: 'Python, PostgreSQL',
    code: 'src/datasteward/ingestion',
    cubes: [...row(4, 0), ...row(5, 1), ...row(3, 3), ...row(5, 4), ...row(5, 2), ...row(5, 2, 1)],
    wrong: 5,
  },
  {
    name: 'staging',
    title: 'Tầng staging đổi chữ thành số',
    text: 'File CSV chỉ toàn chữ, nên ở đây từng cột được đổi thành số, thành ngày. Giá trị không đổi được thì thành ô trống, không lặng lẽ sửa thành một số nào khác.',
    story: 'Bản trùng vẫn để nguyên. Xóa ngay ở đây thì sẽ không ai biết file đã bị nạp hai lần.',
    tools: 'dbt',
    code: 'dbt/models/staging',
    cubes: [0, 1, 2, 3, 4].flatMap((z) => row(5, z)).concat(row(5, 2, 1)),
    wrong: 5,
  },
  {
    name: 'mart',
    title: 'Tầng mart tính ra doanh thu',
    text: 'Đây là các bảng cuối để làm báo cáo: doanh thu từng ngày, lịch sử giá, lịch sử khách chuyển thành phố. Thêm một ngày mới thì chỉ tính lại ngày đó.',
    story: 'Doanh thu ngày 16 thành 1.190.398.000 đ, đúng gấp đôi số tiền khách đã trả.',
    tools: 'dbt',
    code: 'dbt/models/mart',
    cubes: [...days, ...column(2, 2, 1.5, 2), ...column(2, 2, 2.5, 2)],
    wrong: 4,
  },
  {
    name: '22 kiểm tra',
    title: '22 kiểm tra chạy sau mỗi lần nạp',
    text: 'Mã đơn có lặp không, cột có đủ không, số dòng có lệch quá 40% so với bảy ngày trước không. Ngưỡng nằm trong một file cấu hình, không nằm trong code.',
    story: 'Hai kiểm tra không đạt: mã đơn bị lặp, và 514 dòng trong khi ngày thường có 268. Hệ thống mở một sự cố.',
    tools: 'Python, SQL',
    code: 'src/datasteward/checks',
    cubes: [...row(5, 0), ...row(5, 1), ...row(5, 3), ...row(5, 4), [2, 0, 2], [3, 0, 2]],
    wrong: 2,
    tiles: true,
  },
  {
    name: 'Agent',
    title: 'Agent đi tìm nguyên nhân',
    text: 'Một mô hình ngôn ngữ lớn tự chọn bước tiếp theo trong sáu công cụ: viết SQL, xem lịch sử nạp, so cấu trúc file, xem đường đi dữ liệu, đọc công thức của bảng và nộp kết luận. Tài khoản database của nó chỉ có quyền đọc.',
    story: 'Sau 5 bước, nó thấy hai lần nạp có cùng mã kiểm tra và kết luận: nạp trùng ở raw.orders.',
    tools: 'Vòng lặp tự viết, LLM',
    code: 'src/datasteward/agent',
    // Năm bậc thang là năm bước điều tra, tới bậc cuối thì gặp nguyên nhân
    cubes: [0, 1, 2, 3, 4]
      .flatMap((x) => [...column(Math.min(x + 1, 4), x, 1.5), ...column(Math.min(x + 1, 4), x, 2.5)])
      .concat([
        [4, 4, 1.5],
        [4, 4, 2.5],
      ]),
    wrong: 2,
    night: true,
  },
  {
    name: 'Người duyệt',
    title: 'Con người mới là người quyết định',
    text: 'Kết luận luôn chờ một người xem lại từng bước trên web, rồi xác nhận hoặc bác bỏ. Agent không tự sửa gì cả.',
    story: 'Nạp lại file đúng thì bản trùng biến mất, doanh thu về 595.199.000 đ. Mọi kiểm tra đạt thì sự cố tự đóng.',
    tools: 'FastAPI, React',
    code: 'src/datasteward/api',
    cubes: days,
  },
]
