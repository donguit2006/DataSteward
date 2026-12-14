import type { IncidentStatus, Investigation, Method } from '../api/client'

export const incidentStatusLabels: Record<IncidentStatus, string> = {
  open: 'Đang mở',
  investigating: 'Đang điều tra',
  awaiting_review: 'Chờ duyệt',
  confirmed: 'Đã xác nhận',
  rejected: 'Đã bác bỏ',
}

export const investigationStatusLabels: Record<Investigation['status'], string> = {
  running: 'Đang chạy',
  done: 'Đã xong',
  failed: 'Thất bại',
}

export const causeLabels: Record<string, string> = {
  duplicate_load: 'Nạp trùng',
  missing_data: 'Thiếu dữ liệu',
  schema_change: 'Đổi cấu trúc',
  unit_error: 'Sai đơn vị',
  orphan_key: 'Khóa mồ côi',
  inconclusive: 'Chưa kết luận được',
}

export const methodLabels: Record<Method, string> = {
  agent: 'Agent',
  llm_single: 'LLM gọi một lần',
  rules: 'Luật if/else',
}

/** Nhãn theo loại kịch bản: gồm loại lỗi và các loại riêng của bộ thử thách. */
export const scenarioLabels: Record<string, string> = {
  ...causeLabels,
  compound: 'Hai lỗi cùng lúc',
  flash_sale: 'Khuyến mãi (cảnh báo giả)',
  quiet_day: 'Ngày vắng khách (cảnh báo giả)',
  wholesale: 'Đơn bán buôn (cảnh báo giả)',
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

/** Ngày nghiệp vụ dạng YYYY-MM-DD, không qua Date để khỏi lệch múi giờ. */
export const formatDate = (value: string) => value.split('-').reverse().join('/')

export const formatTime = (value: string) =>
  new Date(value).toLocaleString('vi-VN', { dateStyle: 'short', timeStyle: 'short' })
