import { useQuery } from '@tanstack/react-query'
import { api, unwrap, type TableInfo } from '../api/client'

export const useTables = () => useQuery({ queryKey: ['tables'], queryFn: () => unwrap(api.GET('/api/tables')) })

export type Found = { table: TableInfo; columns: TableInfo['columns'] }

/** Bỏ dấu và chữ hoa, để gõ "so luong" cũng ra "Số lượng". */
const plain = (text: string) => text.toLowerCase().normalize('NFD').replace(/\p{M}/gu, '').replaceAll('đ', 'd')

/** Các bảng có đủ mọi từ đang tìm, ở tên và mô tả của chính bảng hoặc của một cột trong đó. */
export function searchTables(tables: TableInfo[], text: string): Found[] {
  const words = plain(text).split(/\s+/).filter(Boolean)
  const matches = ({ name, description }: { name: string; description: string }) => {
    const content = plain(`${name} ${description}`)
    return words.every((word) => content.includes(word))
  }
  return tables
    .map((table) => ({ table, columns: words.length === 0 ? [] : table.columns.filter(matches) }))
    .filter(({ table, columns }) => columns.length > 0 || matches(table))
}

/** Đang có gì canh bảng này, và lần kiểm tra gần nhất ra sao. */
export function guardState({ checks, columns }: TableInfo): { look: string; words: string } {
  const failed = checks.filter((check) => !check.passed).length
  if (failed > 0) return { look: 'status-wrong', words: `${failed} trong ${checks.length} luật không đạt` }
  if (checks.length === 1) return { look: '', words: '1 luật, đang đạt' }
  if (checks.length > 0) return { look: '', words: `Cả ${checks.length} luật đều đạt` }
  const tests = columns.reduce((sum, column) => sum + column.tests.length, 0)
  return { look: 'status-idle', words: tests > 0 ? `${tests} dbt test` : 'Không có luật riêng' }
}

export const typeLabels: Record<string, string> = {
  text: 'chữ',
  bigint: 'số nguyên',
  integer: 'số nguyên',
  numeric: 'số thập phân',
  date: 'ngày',
  boolean: 'đúng hoặc sai',
  timestamp: 'ngày và giờ',
  'timestamp without time zone': 'ngày và giờ',
}

/** Các dbt test đang dùng, viết thành yêu cầu đối với cột. */
export const testLabels: Record<string, string> = {
  unique: 'không trùng',
  not_null: 'không trống',
  relationships: 'phải có ở bảng gốc',
}
