import type { Check } from '../api/client'
import { formatNumber, formatPercent, tableLabels } from '../lib/labels'

/** Phần của một cảnh báo đủ để viết thành câu và vẽ hình. Trang đánh giá cũng lưu đúng phần này. */
export type CheckFacts = Pick<Check, 'check_name' | 'table_name' | 'observed_value' | 'expected' | 'details'>

/** 'raw.orders' và 'staging.stg_orders' đều là 'đơn hàng'. */
function tableWords(table: string) {
  const key = table.replace(/^\w+\.(stg_)?/, '')
  return (tableLabels[key as keyof typeof tableLabels] ?? table).toLowerCase()
}

/** Cảnh báo viết thành câu cho người đọc. Tên cột nằm trong dấu ` để CodeText hiện thành mã. */
export function checkSentence({ check_name, table_name, observed_value: value, details }: CheckFacts): string {
  const table = tableWords(table_name)
  const usual = typeof details.median === 'number' ? details.median : null
  const measured = value === null ? 'không đo được' : formatNumber(value)
  switch (check_name) {
    case 'file_loaded':
      return `Không dùng được file ${table}`
    case 'unique_order_id':
      return `${measured} mã đơn bị lặp lại`
    case 'fk_order_customer':
      return `${measured} đơn hàng trỏ tới khách không có thật`
    case 'row_count_daily':
      return `${measured} dòng ${table}${value !== null && usual ? `, ${comparedToUsual(value, usual)}` : ''}`
    case 'avg_amount_daily':
      if (value === null) return `Không tính được số tiền trung bình của ${table}`
      return `Trung bình ${formatNumber(Math.round(value))} đ mỗi dòng ${table}${usual ? `, ${comparedToUsual(value, usual)}` : ''}`
    case 'not_null_keys': {
      const counts = Object.entries((details.null_counts ?? {}) as Record<string, number>)
      if (counts.length === 0) return `${measured} ô trống ở ${table}`
      return counts.map(([column, count]) => `${formatNumber(count)} ô trống ở cột \`${column}\``).join(', ')
    }
    case 'schema_match': {
      const { added = [], removed = [], type_changed = [] } = details as Partial<SchemaChanges>
      const parts = [
        removed.length > 0 && `mất cột ${removed.map(code).join(', ')}`,
        added.length > 0 && `có thêm cột ${added.map(code).join(', ')}`,
        type_changed.length > 0 && `đổi kiểu cột ${type_changed.map((change) => code(change.column)).join(', ')}`,
      ].filter(Boolean)
      return parts.length > 0 ? `File ${table} ${parts.join(', ')}` : `Không so được cấu trúc file ${table}`
    }
    default:
      return `${check_name} ở ${table}: ${measured}`
  }
}

export type SchemaChanges = {
  added: string[]
  removed: string[]
  type_changed: { column: string; from: string; to: string }[]
}

const code = (name: string) => `\`${name}\``

function comparedToUsual(value: number, usual: number) {
  const times = value / usual
  if (value === 0) return `ngày thường có ${formatNumber(usual)}`
  if (times >= 1.5) return `gấp ${formatNumber(Math.round(times * 10) / 10)} lần ngày thường`
  if (times > 1 / 3) return `${times < 1 ? 'chỉ ' : ''}bằng ${formatPercent(times)} ngày thường`
  return `nhỏ hơn ngày thường ${formatNumber(Math.round(1 / times))} lần`
}
