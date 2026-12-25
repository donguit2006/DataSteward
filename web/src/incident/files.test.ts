import { expect, it } from 'vitest'
import type { DayFile } from '../api/client'
import { fileState } from './files'

const good: DayFile = {
  table: 'orders',
  in_source: true,
  source_rows: 257,
  received: true,
  received_rows: 257,
  same_as_source: true,
  is_loaded: true,
  load_error: null,
  loads: 1,
}
const refused = { is_loaded: false, received_rows: null, load_error: 'dòng dữ liệu 1 có 1 ô, cần 2' }

it.each<[string, Partial<DayFile>, string, string]>([
  ['giống nguồn', {}, '', 'Giống bản ở nguồn, 257 dòng'],
  ['nạp hai lần', { loads: 2 }, 'status-wrong', 'Đang nằm trong database 2 bản, nên bị cộng 2 lần'],
  ['thiếu dòng', { same_as_source: false, received_rows: 103 }, 'status-wrong', 'Đang dùng 103 dòng, bản ở nguồn có 257 dòng'],
  ['cùng số dòng', { same_as_source: false }, 'status-wrong', 'Cùng 257 dòng nhưng nội dung khác bản ở nguồn'],
  ['vừa tải lên', { same_as_source: false, is_loaded: false, loads: 0 }, 'status-waiting', 'Đã nhận 257 dòng, chạy lại để nạp'],
  ['hỏng', { same_as_source: false, is_loaded: false, received_rows: null }, 'status-wrong', 'File đã nhận không đọc được'],
  ['bị từ chối', { ...refused, same_as_source: false }, 'status-wrong', 'Không nạp được: dòng dữ liệu 1 có 1 ô, cần 2. Vẫn đang dùng bản cũ'],
  ['hỏng từ nguồn', { ...refused, loads: 0 }, 'status-wrong', 'Không nạp được: dòng dữ liệu 1 có 1 ô, cần 2. Bản ở nguồn cũng vậy'],
  ['nguồn không có', { in_source: false, source_rows: null, same_as_source: false }, 'status-idle', 'Đang dùng 257 dòng, ở nguồn không có để so'],
  ['chưa lấy về', { received: false, received_rows: null, is_loaded: false }, 'status-wrong', 'Nguồn có 257 dòng, pipeline chưa lấy về'],
  ['chưa có gì', { in_source: false, received: false, is_loaded: false }, 'status-wrong', 'Nguồn chưa gửi file này'],
])('file %s', (_name, changes, look, words) => {
  expect(fileState({ ...good, ...changes })).toEqual({ look, words })
})
