import type { Run, RunStep } from '../api/client'
import { formatDate, formatDay, formatNumber } from '../lib/labels'

export const stepLabels: Record<RunStep['step'], string> = {
  ingest: 'Nạp file',
  transform: 'Dựng bảng',
  check: 'Kiểm tra',
}

export const runSourceLabels: Record<Run['source'], string> = {
  schedule: 'Chạy theo lịch',
  dagster: 'Bấm chạy trong Dagster',
  command: 'Chạy bằng lệnh',
  web: 'Bấm chạy trên web',
}

type Days = Pick<Run, 'start_date' | 'end_date'>

/** "ngày 28/10/2026", hoặc "24/10 đến 26/10/2026" khi chạy nhiều ngày. */
export function runDays({ start_date, end_date }: Days) {
  if (start_date === end_date) return `ngày ${formatDate(end_date)}`
  const sameYear = start_date.slice(0, 4) === end_date.slice(0, 4)
  return `${sameYear ? formatDay(start_date) : formatDate(start_date)} đến ${formatDate(end_date)}`
}

/** Bản ngắn để viết to ở đầu dòng: "28/10", "24–26/10", "30/09–02/10". */
export function runDaysShort({ start_date, end_date }: Days) {
  if (start_date === end_date) return formatDay(end_date)
  const sameMonth = start_date.slice(0, 7) === end_date.slice(0, 7)
  return `${sameMonth ? start_date.slice(8) : formatDay(start_date)}–${formatDay(end_date)}`
}

/** Cả lần chạy ra sao, viết thành một vế câu: "hỏng ở bước dựng bảng". */
export function runResult({ status, steps }: Run) {
  if (status === 'running') return 'đang chạy'
  if (status === 'failed') {
    const broken = steps.find((step) => step.status === 'failed')
    return broken ? `hỏng ở bước ${stepLabels[broken.step].toLowerCase()}` : 'bị ngắt giữa chừng'
  }
  const check = steps.find((step) => step.step === 'check')
  if (!check) return 'đã xong'
  return check.details.failed === 0 ? 'xong, mọi luật đều đạt' : `xong, ${check.details.failed} luật không đạt`
}

/** Bước này đã làm được gì. */
export function stepSentence({ step, status, details }: RunStep): string {
  if (status === 'running') return 'Đang chạy'
  if (status === 'failed') return 'Bị lỗi, các bước sau không chạy'
  if (step === 'transform') {
    return `Dựng xong ${details.models} bảng${details.warnings > 0 ? `, ${details.warnings} dbt test không đạt` : ''}`
  }
  if (step === 'check') {
    const total = details.passed + details.failed
    return details.failed === 0 ? `Cả ${total} luật đều đạt` : `${details.failed} trong ${total} luật không đạt`
  }
  const parts = [
    details.fetched_files > 0 && `lấy ${details.fetched_files} file ở nguồn`,
    details.loaded_files > 0 && `nạp ${details.loaded_files} file, ${formatNumber(details.rows)} dòng`,
    details.failed_files > 0 && `${details.failed_files} file không nạp được`,
  ].filter(Boolean)
  if (parts.length === 0) return 'Không có file nào mới'
  const sentence = parts.join(', ')
  return sentence[0].toUpperCase() + sentence.slice(1)
}

/** Từ lúc này tới lúc kia mất bao lâu: "14 giây", "1 phút 5 giây". */
export function duration(from: string, to: string) {
  const seconds = Math.round((Date.parse(to) - Date.parse(from)) / 1000)
  if (seconds < 1) return 'chưa tới 1 giây'
  if (seconds < 60) return `${seconds} giây`
  const [minutes, rest] = [Math.floor(seconds / 60), seconds % 60]
  return rest === 0 ? `${minutes} phút` : `${minutes} phút ${rest} giây`
}
