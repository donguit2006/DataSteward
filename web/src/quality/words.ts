import type { QualityCell, QualityRule } from '../api/client'
import { formatNumber } from '../lib/labels'

export const cellLabels: Record<QualityCell['state'], string> = {
  passed: 'Đạt',
  failing: 'Không đạt',
  fixed: 'Từng không đạt, dữ liệu đã sửa',
  accepted: 'Không đạt, nhưng đã xem và dữ liệu đúng',
}

const MEASURES: Record<string, (value: string) => string> = {
  file_loaded: (value) => (value === '0' ? 'File gần nhất không nạp được' : 'File gần nhất đã nạp'),
  schema_match: (value) => `${value} cột khác với file trước`,
  not_null_keys: (value) => `${value} ô trống`,
  unique_order_id: (value) => `${value} mã đơn bị lặp lại`,
  fk_order_customer: (value) => `${value} đơn trỏ tới khách không có thật`,
  row_count_daily: (value) => `${value} dòng`,
  avg_amount_daily: (value) => `Trung bình ${value} đ mỗi dòng`,
}

/** Số đo của một luật viết thành lời. */
export function measuredWords(check: string, value: number | null) {
  if (value === null) return 'Không đo được'
  const number = formatNumber(Math.round(value))
  return MEASURES[check]?.(number) ?? `Đo được ${number}`
}

/** Hai luật này so số đo với các ngày trước, nên có khoảng cho phép. */
export const isCompared = (check: string) => check === 'row_count_daily' || check === 'avg_amount_daily'

/** Số đo của một ô, kèm khoảng cho phép của ngày đó nếu luật có so với các ngày trước. */
export function cellWords(rule: Pick<QualityRule, 'check_name'>, cell: QualityCell | null) {
  if (!cell) return 'Ngày này không chạy luật này'
  const measured = measuredWords(rule.check_name, cell.observed_value)
  if (!isCompared(rule.check_name)) return measured
  if (cell.low === null || cell.high === null) return `${measured}, chưa đủ ngày trước để so`
  return `${measured}, cho phép từ ${formatNumber(cell.low)} đến ${formatNumber(cell.high)}`
}

/** Số phút từ lúc phát hiện tới lúc đóng: "35 phút", "2 giờ 5 phút", "3 ngày 4 giờ". */
export function timeOpen(minutes: number) {
  if (minutes < 1) return 'chưa tới 1 phút'
  if (minutes < 60) return `${minutes} phút`
  const [big, small, units] =
    minutes < 24 * 60
      ? [Math.floor(minutes / 60), minutes % 60, ['giờ', 'phút']]
      : [Math.floor(minutes / 1440), Math.floor((minutes % 1440) / 60), ['ngày', 'giờ']]
  return small === 0 ? `${big} ${units[0]}` : `${big} ${units[0]} ${small} ${units[1]}`
}
