import { cleanup, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { mockApi, renderApp, stubBrowserApis } from '../test-utils'

beforeEach(stubBrowserApis)
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

const timeout = { timeout: 10_000 }
const column = (name: string, type: string | null, description: string, tests: string[] = []) => ({
  name,
  type,
  description,
  tests,
})
const tables = [
  {
    name: 'mart.agg_daily_revenue',
    layer: 'mart',
    description: 'Doanh thu và tiền thu theo ngày.',
    rows: 30,
    columns: [column('order_date', 'date', 'Ngày đặt hàng.', ['unique', 'not_null']), column('revenue', 'numeric', 'Doanh thu.')],
    checks: [],
  },
  {
    name: 'raw.payments',
    layer: 'raw',
    description: 'Tiền khách đã trả.',
    rows: 7002,
    columns: [column('amount', null, 'Số tiền đã trả.'), column('paid_amount', 'integer', '')],
    checks: [
      { check_name: 'file_loaded', passed: true, observed_value: 1, expected: 'file gửi gần nhất nạp được' },
      { check_name: 'schema_match', passed: false, observed_value: 2, expected: 'cột và kiểu giống lần nạp trước' },
      { check_name: 'row_count_daily', passed: true, observed_value: 249, expected: 'từ 1142 đến 3332 dòng' },
    ],
  },
]
const node = { description: '', failing_checks: [], affected_by: [] }
const lineage = {
  business_date: '2026-10-30',
  nodes: [
    { ...node, name: 'raw.payments', layer: 'raw', sql: null, depends_on: [] },
    { ...node, name: 'mart.agg_daily_revenue', layer: 'mart', sql: 'SELECT 1', depends_on: ['raw.payments'] },
  ],
  edges: [{ source: 'raw.payments', target: 'mart.agg_daily_revenue' }],
}

it('tìm không dấu, chỉ ra cột nào khớp, và giữ chữ đang tìm trên đường dẫn', async () => {
  mockApi({ 'GET /api/tables': { body: tables } })
  renderApp('/tables?q=doanh thu')
  expect(await screen.findByRole('heading', { level: 1, name: '2 bảng, 4 cột dữ liệu' }, timeout)).toBeTruthy()
  const search = screen.getByRole<HTMLInputElement>('searchbox', { name: 'Tìm bảng hoặc cột' })
  expect(search.value).toBe('doanh thu')
  expect(screen.getByRole('status').textContent).toBe('1 bảng khớp với “doanh thu”')

  await userEvent.clear(search)
  await userEvent.type(search, 'so tien')
  const row = screen.getByRole('link', { name: 'raw.payments' }).closest('li')!
  expect(within(row).getAllByRole('term').map((term) => term.textContent)).toEqual(['amount'])
  expect(row.textContent).toContain('7.002 dòng, 2 cột')
  expect(within(row).getByText('1 trong 3 luật không đạt')).toBeTruthy()
  expect(screen.queryByRole('link', { name: 'mart.agg_daily_revenue' })).toBeNull()

  await userEvent.type(search, ' zzz')
  expect(screen.getByRole('status').textContent).toBe('Không bảng hay cột nào khớp với “so tien zzz”')
}, 20_000)

it('một bảng: các cột, luật canh, bảng trước và sau, câu SQL', async () => {
  mockApi({ 'GET /api/tables': { body: tables }, 'GET /api/lineage': { body: lineage } })
  renderApp('/tables/raw.payments')
  expect(await screen.findByRole('heading', { level: 1, name: 'raw.payments' }, timeout)).toBeTruthy()
  expect(await screen.findByText('File nguồn gửi mỗi ngày')).toBeTruthy()

  // Nguồn đổi tên cột amount thành paid_amount: cả hai phía đều phải lộ ra.
  const columns = within(screen.getByRole('region', { name: 'Các cột' }))
  expect(columns.getAllByRole('row').slice(1).map((row) => row.textContent)).toEqual([
    'amountFile mới nhất không có cột nàySố tiền đã trả.',
    'paid_amountsố nguyên integerCột lạ, chưa ai mô tả',
  ])
  const guards = within(screen.getByRole('region', { name: 'Luật đang canh bảng này' }))
  expect(guards.getAllByRole('listitem').map((item) => item.textContent)).toEqual([
    'File gửi gần nhất phải nạp đượcFile gần nhất đã nạpĐạt',
    'Cột và kiểu phải giống lần nạp trước2 cột khác với file trướcKhông đạt',
    'Số dòng phải gần với mọi ngày249 dòng, cần từ 1.142 đến 3.332 dòngĐạt',
  ])

  await userEvent.click(screen.getByRole('link', { name: 'mart.agg_daily_revenue' }))
  expect(await screen.findByRole('heading', { level: 1, name: 'mart.agg_daily_revenue' })).toBeTruthy()
  expect(screen.getByRole('heading', { name: 'Câu SQL tạo ra bảng này' })).toBeTruthy()
  expect(screen.getByText('không trùng, không trống')).toBeTruthy()
  expect(screen.getByText(/Bảng này được tính ra từ các bảng khác/)).toBeTruthy()
  expect(screen.getByText('Người làm báo cáo đọc trực tiếp')).toBeTruthy()
}, 20_000)

it('tên bảng không có thật thì chỉ lối về danh mục', async () => {
  mockApi({ 'GET /api/tables': { body: tables }, 'GET /api/lineage': { body: lineage } })
  renderApp('/tables/raw.khong_co')
  const back = await screen.findByRole('link', { name: 'Xem mọi bảng' }, timeout)
  expect(back.getAttribute('href')).toBe('/tables')
}, 15_000)
