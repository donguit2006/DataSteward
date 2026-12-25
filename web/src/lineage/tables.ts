import type { LineageNode } from '../api/client'

export const LAYERS: Record<string, { label: string; note: string }> = {
  raw: { label: 'File gốc', note: 'Giữ nguyên từng dòng của file nguồn, không sửa gì.' },
  staging: { label: 'Đã ép kiểu', note: 'Chữ thành số và ngày, tên cột thống nhất. Chưa bỏ dòng trùng.' },
  mart: { label: 'Bảng báo cáo', note: 'Đã ghép nối và cộng dồn, người làm báo cáo đọc ở đây.' },
}

/** Tự nó không có luật nào hỏng, nhưng lấy dữ liệu từ bảng đang hỏng. */
export const isOnlyAffected = (table: LineageNode) =>
  table.failing_checks.length === 0 && table.affected_by.length > 0

export function tableState(table: LineageNode) {
  if (table.failing_checks.length > 0) return `${table.failing_checks.length} luật không đạt`
  return table.affected_by.length > 0 ? 'bị ảnh hưởng' : null
}
