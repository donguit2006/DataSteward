import type { IncidentStatus, Investigation, Method, RevenueDay } from '../api/client'

export const incidentStatusLabels: Record<IncidentStatus, string> = {
  open: 'Đang mở',
  investigating: 'Đang điều tra',
  awaiting_review: 'Chờ duyệt',
  confirmed: 'Đã xác nhận',
  rejected: 'Đã bác bỏ',
  resolved: 'Đã xử lý',
}

export const investigationStatusLabels: Record<Investigation['status'], string> = {
  running: 'Đang chạy',
  done: 'Đã xong',
  failed: 'Thất bại',
}

export const trustLabels: Record<RevenueDay['trust'], string> = {
  ok: 'Tin được',
  suspect: 'Chưa tin được',
  unchecked: 'Chưa kiểm tra',
}

/** Năm file nguồn, theo thứ tự hay xem nhất. */
export const tableLabels = {
  orders: 'Đơn hàng',
  order_items: 'Món hàng',
  payments: 'Thanh toán',
  customers: 'Khách hàng',
  products: 'Sản phẩm',
}

/** 'raw.orders' và 'staging.stg_orders' đều là 'Đơn hàng'. */
export const tableLabel = (table: string) =>
  tableLabels[table.replace(/^\w+\.(stg_)?/, '') as keyof typeof tableLabels] ?? table

/** Mỗi luật kiểm tra viết thành một câu về dữ liệu đúng. */
export const ruleLabels: Record<string, string> = {
  file_loaded: 'File gửi gần nhất phải nạp được',
  schema_match: 'Cột và kiểu phải giống lần nạp trước',
  not_null_keys: 'Cột khóa và cột tiền không được trống',
  unique_order_id: 'Mã đơn không được lặp lại',
  fk_order_customer: 'Đơn phải trỏ tới khách có thật',
  row_count_daily: 'Số dòng phải gần với mọi ngày',
  avg_amount_daily: 'Tiền trung bình phải gần với mọi ngày',
}

export const causeLabels: Record<string, string> = {
  duplicate_load: 'Nạp trùng',
  missing_data: 'Thiếu dữ liệu',
  schema_change: 'Đổi cấu trúc',
  unit_error: 'Sai đơn vị',
  orphan_key: 'Khóa mồ côi',
  not_an_error: 'Không phải lỗi',
  inconclusive: 'Chưa kết luận được',
}

export const methodLabels: Record<Method, string> = {
  agent: 'Agent',
  llm_single: 'LLM gọi một lần',
  rules: 'Luật if/else',
  playbook: 'SQL viết sẵn',
}

/** Nhãn theo loại kịch bản: gồm các loại kết luận và lỗi kép của bộ khó. */
export const scenarioLabels: Record<string, string> = {
  ...causeLabels,
  compound: 'Hai lỗi cùng lúc',
}

/** Cảnh báo chung của mỗi cặp trong bộ khó. */
export const familyLabels: Record<string, string> = {
  amount_low: 'Tiền trung bình giảm, đơn và thanh toán',
  amount_high: 'Tiền trung bình tăng, đơn và thanh toán',
  order_amount_high: 'Tiền trung bình tăng, chỉ đơn hàng',
  volume_low: 'Số dòng giảm ở cả ba bảng',
  payment_count_low: 'Số dòng giảm, chỉ thanh toán',
  line_count_low: 'Số dòng giảm, chỉ món hàng',
  line_count_high: 'Số dòng tăng, chỉ món hàng',
  payment_count_high: 'Số dòng tăng, chỉ thanh toán',
}

export const confidenceLabels: Record<string, string> = {
  low: 'thấp',
  medium: 'trung bình',
  high: 'cao',
}

export const toolLabels: Record<string, string> = {
  run_sql: 'Chạy SQL',
  get_lineage: 'Xem lineage',
  get_load_history: 'Xem lịch sử nạp',
  diff_schema: 'So cấu trúc file',
  get_model_sql: 'Đọc model dbt',
  submit_conclusion: 'Nộp kết luận',
  none: 'Không gọi công cụ',
}

const number = new Intl.NumberFormat('vi-VN', { maximumFractionDigits: 2 })
export const formatNumber = (value: number) => number.format(value)

/** Thêm dấu ngăn hàng nghìn vào câu ngưỡng: "từ 489462 đến 12236562 VND". */
export const formatExpected = (text: string) => text.replace(/\b\d{4,}\b/g, (digits) => formatNumber(Number(digits)))

/** Tiền VND rút gọn cho ô số lớn và trục biểu đồ: "596 triệu", "1,19 tỷ". */
export const formatMoney = (value: number) => {
  if (value === 0) return '0'
  return Math.abs(value) >= 1_000_000_000
    ? `${formatNumber(value / 1_000_000_000)} tỷ`
    : `${formatNumber(Math.round(value / 1_000_000))} triệu`
}

export const formatPercent = (value: number) =>
  new Intl.NumberFormat('vi-VN', { style: 'percent', maximumFractionDigits: 0 }).format(value)

/** Ngày nghiệp vụ dạng YYYY-MM-DD, không qua Date để khỏi lệch múi giờ. */
export const formatDate = (value: string) => value.split('-').reverse().join('/')

/** Ngày và tháng, dùng khi năm đã nêu ở gần đó: "16/10". */
export const formatDay = (value: string) => formatDate(value).slice(0, 5)

export const formatTime = (value: string) =>
  new Date(value).toLocaleString('vi-VN', { dateStyle: 'short', timeStyle: 'short' })
