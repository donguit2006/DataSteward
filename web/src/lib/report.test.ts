import { expect, it } from 'vitest'
import type { Incident, Investigation } from '../api/client'
import { incident, investigation } from '../test-utils'
import { incidentReport } from './report'

const report = (changes: object = {}, incidentChanges: object = {}) =>
  incidentReport({ ...incident, ...incidentChanges } as Incident, { ...investigation, ...changes } as Investigation)

it('ghi đủ nguyên nhân, bằng chứng, luật không đạt, bảng bị ảnh hưởng và cách xử lý', () => {
  expect(report()).toBe(`# 2 cảnh báo chất lượng ngày 16/10/2026

Sự cố #1, dữ liệu ngày 16/10/2026.

## Nguyên nhân

**Nạp trùng** ở \`raw.orders\`, độ tin cậy cao. Kết luận do agent đưa ra, CHƯA có người duyệt.

File được nạp hai lần.

## Bằng chứng

- 522 dòng (bước 1)

## Luật không đạt

- \`unique_order_id\` ở \`staging.stg_orders\`: đo được 261, cần 0 order_id bị trùng

## Bảng báo cáo không nên dùng số ngày này

- \`mart.agg_daily_revenue\`

## Đề xuất xử lý

Xóa lần nạp thứ hai.
`)
})

it('nói rõ người duyệt đồng ý hay bác bỏ', () => {
  const reviewed_at = '2026-10-17T02:00:00Z'
  expect(report({ review: { verdict: 'confirmed', note: 'đúng rồi', reviewed_at } })).toMatch(
    /đã xác nhận kết luận này[^]*Ghi chú của người duyệt: đúng rồi/,
  )
  expect(report({ review: { verdict: 'rejected', note: null, reviewed_at } })).toContain('BÁC BỎ')
})

it('sự cố đã đóng thì ghi lúc đóng và không còn bảo đừng dùng số ngày đó', () => {
  const text = report({}, { status: 'resolved', resolved_at: '2026-10-17T03:00:00Z' })
  expect(text).toMatch(/dữ liệu ngày 16\/10\/2026\. Đã đóng lúc \d\d:\d\d 17\/10\/26\./)
  expect(text).toContain('## Bảng báo cáo từng bị ảnh hưởng, nay đã dùng được\n\n- `mart.agg_daily_revenue`')
  expect(text).not.toContain('không nên dùng')
})

it('bỏ phần không có nội dung', () => {
  const text = report({ root_cause_type: 'not_an_error', root_cause_table: null, evidence: [] }, { affected_tables: [] })
  expect(text).toContain('**Không phải lỗi**, độ tin cậy cao')
  expect(text).not.toContain('## Bằng chứng')
  expect(text).not.toContain('## Bảng báo cáo')
})
