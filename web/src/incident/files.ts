import type { DayFile } from '../api/client'
import { formatNumber } from '../lib/labels'

/** File này có gì đáng nghi không, nói bằng số dòng để người đọc tự so được. `look` là lớp CSS của nhãn. */
export function fileState(file: DayFile): { look: string; words: string } {
  const rows = (count: number | null) => (count === null ? 'không đọc được' : `${formatNumber(count)} dòng`)
  const wrong = (words: string) => ({ look: 'status-wrong', words })
  if (!file.received) {
    return wrong(file.in_source ? `Nguồn có ${rows(file.source_rows)}, pipeline chưa lấy về` : 'Nguồn chưa gửi file này')
  }
  if (!file.is_loaded) {
    if (file.load_error) {
      const source = file.same_as_source ? '. Bản ở nguồn cũng vậy' : ''
      const old = file.loads ? '. Vẫn đang dùng bản cũ' : ''
      return wrong(`Không nạp được: ${file.load_error}${source}${old}`)
    }
    if (file.received_rows === null) return wrong('File đã nhận không đọc được')
    return { look: 'status-waiting', words: `Đã nhận ${rows(file.received_rows)}, chạy lại để nạp` }
  }
  if (file.loads > 1) return wrong(`Đang nằm trong database ${file.loads} bản, nên bị cộng ${file.loads} lần`)
  if (!file.in_source) {
    return { look: 'status-idle', words: `Đang dùng ${rows(file.received_rows)}, ở nguồn không có để so` }
  }
  if (file.same_as_source) return { look: '', words: `Giống bản ở nguồn, ${rows(file.received_rows)}` }
  if (file.source_rows === file.received_rows) {
    return wrong(`Cùng ${rows(file.received_rows)} nhưng nội dung khác bản ở nguồn`)
  }
  return wrong(`Đang dùng ${rows(file.received_rows)}, bản ở nguồn có ${rows(file.source_rows)}`)
}
