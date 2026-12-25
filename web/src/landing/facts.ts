/*
  Số liệu dùng trên trang giới thiệu, chép từ dữ liệu demo trong web/demo.
  facts.test.ts so lại với chính các file đó: đổi dữ liệu demo mà quên sửa ở đây thì test báo lỗi.
*/

/** Số dòng đơn hàng nạp vào mỗi ngày của tháng 10/2026. */
export const ORDERS = [
  251, 263, 268, 214, 231, 288, 238, 247, 263, 278, 278, 244, 268, 288, 256, 514, 237, 269, 221, 231, 256, 281, 280, 263,
  271, 225, 277, 215, 215, 273,
]

/** Doanh thu mỗi ngày tính từ các dòng đó, VND. */
export const REVENUE = [
  511649000, 553643000, 531248000, 513108000, 458250000, 615018000, 532353000, 545734000, 592210000, 638840000,
  638551000, 582602000, 604131000, 679550000, 608338000, 1190398000, 534894000, 645811000, 477987000, 550379000,
  220752000, 606772000, 646573000, 587810000, 613374000, 485696000, 596692000, 481875000, 469884000, 624146000,
]

/** Bốn ngày hỏng, sự cố của ngày đó và nguyên nhân agent đã tìm ra. */
export const BROKEN_DAYS = [
  { day: 16, incident: 1, name: 'Nạp trùng' },
  { day: 21, incident: 2, name: 'Thiếu dữ liệu' },
  { day: 26, incident: 3, name: 'Sai đơn vị' },
  { day: 30, incident: 4, name: 'Đổi cấu trúc' },
]

/** Ngày 16/10: doanh thu trong báo cáo và tiền khách thực trả. */
export const REPORTED = 1_190_398_000
export const PAID = 595_199_000

/**
 * Bộ khó, 38 ca: mỗi ký tự là một ca, 1 là tìm đúng cả loại lỗi và bảng gốc.
 * `faults` là 20 ca có lỗi thật, `normal` là 18 ngày lạ nhưng dữ liệu vẫn đúng.
 */
export const HARD_CASES = [
  {
    method: 'playbook',
    name: 'Người viết SQL, biết trước các kiểu lỗi',
    faults: '11111111111111111111',
    normal: '111111111111111111',
  },
  { method: 'agent', name: 'Agent DataSteward', faults: '11111110111111111111', normal: '100100111101101011' },
  { method: 'rules', name: 'Bộ luật if/else viết sẵn', faults: '11111111111111111111', normal: '000000000000000011' },
  {
    method: 'llm_single',
    name: 'Cùng model AI, hỏi một lần rồi thôi',
    faults: '11000111111111111111',
    normal: '100001000000000011',
  },
]

export const countRight = (cases: string) => cases.split('').filter((mark) => mark === '1').length

/** Lần điều tra thật của ngày 16/10: từng bước xong ở giây thứ mấy. */
export const STEP_SECONDS = [7.2, 13.5, 17.8, 25.4, 33.4]

/** Kết quả ba bước đầu, chỉ giữ những ngày gần nhất. `wrong` là hai lần nạp trùng nhau. */
export const LOADS = {
  orders: [
    { id: 81, date: '16/10', rows: 257, checksum: '3e00d328549e', wrong: true },
    { id: 78, date: '16/10', rows: 257, checksum: '3e00d328549e', wrong: true },
    { id: 73, date: '15/10', rows: 256, checksum: '548a15d6de85', wrong: false },
    { id: 68, date: '14/10', rows: 288, checksum: 'f23a95b83439', wrong: false },
  ],
  order_items: [
    { id: 79, date: '16/10', rows: 633, checksum: '23d035619270', wrong: false },
    { id: 74, date: '15/10', rows: 655, checksum: 'aa96373c6908', wrong: false },
    { id: 69, date: '14/10', rows: 744, checksum: '2b0c81e2e581', wrong: false },
  ],
  payments: [
    { id: 80, date: '16/10', rows: 237, checksum: '8e587964a454', wrong: false },
    { id: 75, date: '15/10', rows: 233, checksum: 'b8138732cf7d', wrong: false },
    { id: 70, date: '14/10', rows: 256, checksum: '4ccee439f04f', wrong: false },
  ],
}

export const QUERY = `SELECT data->>'order_id' AS order_id, count(*) AS copies
FROM raw.orders r
JOIN ops.load_history h USING (load_id)
WHERE h.business_date = '2026-10-16'
GROUP BY 1
HAVING count(*) > 1
ORDER BY 1
LIMIT 10`
