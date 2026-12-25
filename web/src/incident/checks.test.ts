import { expect, it } from 'vitest'
import { checkSentence, type CheckFacts } from './checks'

const check = (check_name: string, table_name: string, observed_value: number | null, details = {}): CheckFacts => ({
  check_name,
  table_name,
  observed_value,
  expected: '',
  details,
})

it.each([
  [check('unique_order_id', 'staging.stg_orders', 257), '257 mã đơn bị lặp lại'],
  [check('fk_order_customer', 'staging.stg_orders', 12), '12 đơn hàng trỏ tới khách không có thật'],
  [check('file_loaded', 'raw.order_items', null), 'Không dùng được file món hàng'],
  [check('row_count_daily', 'raw.orders', 514, { median: 268 }), '514 dòng đơn hàng, gấp 1,9 lần ngày thường'],
  [check('row_count_daily', 'raw.order_items', 242, { median: 633 }), '242 dòng món hàng, chỉ bằng 38% ngày thường'],
  [check('row_count_daily', 'raw.orders', 0, { median: 268 }), '0 dòng đơn hàng, ngày thường có 268'],
  [check('row_count_daily', 'raw.orders', 1500), '1.500 dòng đơn hàng'], // chưa đủ ngày để có trung vị
  [
    check('avg_amount_daily', 'raw.orders', 2331.97, { median: 2_480_901 }),
    'Trung bình 2.332 đ mỗi dòng đơn hàng, nhỏ hơn ngày thường 1.064 lần',
  ],
  [check('avg_amount_daily', 'raw.orders', null), 'Không tính được số tiền trung bình của đơn hàng'],
  [check('not_null_keys', 'raw.payments', 249, { null_counts: { amount: 249 } }), '249 ô trống ở cột `amount`'],
  [
    check('schema_match', 'raw.payments', 2, { added: ['paid_amount'], removed: ['amount'], type_changed: [] }),
    'File thanh toán mất cột `amount`, có thêm cột `paid_amount`',
  ],
  // Luật mới chưa có câu riêng thì vẫn hiện được tên và số đo.
  [check('luat_moi', 'raw.orders', 3), 'luat_moi ở đơn hàng: 3'],
])('viết cảnh báo thành câu %#', (facts, sentence) => {
  expect(checkSentence(facts)).toBe(sentence)
})
