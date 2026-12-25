import { expect, it } from 'vitest'
import { cellWords, measuredWords, timeOpen } from './words'

it.each([
  ['file_loaded', 1, 'File gần nhất đã nạp'],
  ['file_loaded', 0, 'File gần nhất không nạp được'],
  ['schema_match', 2, '2 cột khác với file trước'],
  ['unique_order_id', 1257, '1.257 mã đơn bị lặp lại'],
  ['avg_amount_daily', 2331.6, 'Trung bình 2.332 đ mỗi dòng'],
  ['avg_amount_daily', null, 'Không đo được'],
  ['luat_moi', 3, 'Đo được 3'], // luật thêm sau này mà chưa có câu riêng
])('số đo của %s là %s thì viết "%s"', (check, value, words) => {
  expect(measuredWords(check, value)).toBe(words)
})

it('kèm khoảng cho phép khi luật so với các ngày trước', () => {
  const rows = { check_name: 'row_count_daily' }
  const cell = { state: 'failing' as const, observed_value: 514, low: 161, high: 375 }
  expect(cellWords(rows, cell)).toBe('514 dòng, cho phép từ 161 đến 375')
  expect(cellWords(rows, { ...cell, state: 'passed', low: null, high: null })).toBe(
    '514 dòng, chưa đủ ngày trước để so',
  )
  expect(cellWords({ check_name: 'not_null_keys' }, { ...cell, observed_value: 0, low: null, high: null })).toBe(
    '0 ô trống',
  )
  expect(cellWords(rows, null)).toBe('Ngày này không chạy luật này')
})

it.each([
  [0, 'chưa tới 1 phút'],
  [35, '35 phút'],
  [60, '1 giờ'],
  [125, '2 giờ 5 phút'],
  [1440, '1 ngày'],
  [4567, '3 ngày 4 giờ'],
])('%d phút viết là "%s"', (minutes, words) => {
  expect(timeOpen(minutes)).toBe(words)
})
