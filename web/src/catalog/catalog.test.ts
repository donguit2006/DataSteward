import { expect, it } from 'vitest'
import type { TableInfo } from '../api/client'
import { guardState, searchTables } from './catalog'

const column = (name: string, description: string, tests: string[] = []) => ({ name, type: 'text', description, tests })
const table = (name: string, description: string, columns: TableInfo['columns'], checks: TableInfo['checks'] = []) =>
  ({ name, layer: 'mart', description, rows: 10, columns, checks }) as TableInfo
const check = (passed: boolean) => ({ check_name: 'not_null_keys', passed, observed_value: 0, expected: '' })

const revenue = table('mart.agg_daily_revenue', 'Doanh thu và tiền thu theo ngày.', [
  column('order_date', 'Ngày đặt hàng.', ['unique', 'not_null']),
  column('revenue', 'Doanh thu của ngày.'),
])
const payments = table('raw.payments', 'Tiền khách đã trả.', [column('amount', 'Số tiền đã trả.')])
const names = (text: string) => searchTables([revenue, payments], text).map(({ table: { name } }) => name)

it('tìm không cần dấu, không phân biệt chữ hoa, và phải khớp mọi từ', () => {
  expect(names('')).toEqual(['mart.agg_daily_revenue', 'raw.payments'])
  expect(names('DOANH THU')).toEqual(['mart.agg_daily_revenue'])
  expect(names('so tien da tra')).toEqual(['raw.payments']) // đ cũng gõ được bằng d
  expect(names('doanh thu amount')).toEqual([])
})

it('chỉ ra cột nào khớp, và bỏ trống khi chỉ tên bảng khớp', () => {
  const columns = (text: string) => searchTables([revenue], text)[0].columns.map(({ name }) => name)
  expect(columns('ngay')).toEqual(['order_date', 'revenue'])
  expect(columns('agg_daily')).toEqual([])
  expect(columns('')).toEqual([])
})

it('nói bảng đang được canh ra sao', () => {
  expect(guardState({ ...revenue, checks: [check(true), check(false)] })).toEqual({
    look: 'status-wrong',
    words: '1 trong 2 luật không đạt',
  })
  expect(guardState({ ...revenue, checks: [check(true)] }).words).toBe('1 luật, đang đạt')
  expect(guardState({ ...revenue, checks: [check(true), check(true)] }).words).toBe('Cả 2 luật đều đạt')
  expect(guardState(revenue).words).toBe('2 dbt test')
  expect(guardState(payments).words).toBe('Không có luật riêng')
})
