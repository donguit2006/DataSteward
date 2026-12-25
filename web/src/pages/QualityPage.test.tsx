import { cleanup, fireEvent, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeAll, beforeEach, expect, it, vi } from 'vitest'
import { mockApi, renderApp, stubBrowserApis } from '../test-utils'

// Lần chạy đầu phải biên dịch thư viện biểu đồ, không để thời gian đó tính vào thời gian chờ của test.
beforeAll(() => import('./QualityPage'), 120_000)
beforeEach(stubBrowserApis)
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

const timeout = { timeout: 10_000 }
const cell = (state: string, observed_value: number | null, low: number | null = null, high: number | null = null) => ({
  state,
  observed_value,
  low,
  high,
})
const quality = {
  days: ['2026-10-15', '2026-10-16', '2026-10-17'],
  passed_first_time: 1,
  rules: [
    {
      check_name: 'unique_order_id',
      table_name: 'staging.stg_orders',
      expected: '0 order_id bị trùng',
      cells: [cell('passed', 0), cell('fixed', 257), cell('passed', 0)],
    },
    {
      check_name: 'row_count_daily',
      table_name: 'raw.orders',
      expected: 'từ 161 đến 375 dòng',
      cells: [cell('passed', 250), null, cell('failing', 1514, 161, 375)],
    },
  ],
  incidents: [
    { incident_id: 1, business_date: '2026-10-16', status: 'resolved', root_cause_type: 'duplicate_load', minutes_open: 125 },
    { incident_id: 2, business_date: '2026-10-17', status: 'open', root_cause_type: null, minutes_open: null },
  ],
}

it('bức tường: khối hỏng dẫn tới sự cố, kéo thanh ngày thì đọc được ngày đó bằng chữ', async () => {
  mockApi({ 'GET /api/quality': { body: quality } })
  renderApp('/quality')
  expect(await screen.findByRole('heading', { level: 1, name: '1 trên 3 ngày sạch ngay lần đầu' }, timeout)).toBeTruthy()
  const wall = within(screen.getByRole('table', { name: 'Kết quả của từng luật theo ngày' }))
  const broken = wall.getByRole('link', { name: '17/10/2026, Đơn hàng: Số dòng phải gần với mọi ngày. Không đạt, xem sự cố' })
  expect(broken.getAttribute('href')).toBe('/incidents/2')
  // Mỗi khối nói được bằng chữ cho người dùng trình đọc màn hình.
  expect(wall.getAllByRole('row').map((row) => row.textContent)).toEqual([
    '15/101617',
    'Mã đơn không được lặp lại',
    'Đơn hàngĐạtTừng không đạt, dữ liệu đã sửaĐạt',
    'Số dòng phải gần với mọi ngày',
    'Đơn hàngĐạtkhông chạy',
  ])

  const day = within(screen.getByRole('region', { name: 'Ngày đang chọn' })) // mở trang là ngày mới nhất
  expect(day.getByRole('heading', { name: 'Ngày 17/10/2026: 1 trong 2 luật không đạt' })).toBeTruthy()
  expect(day.getByText('Đơn hàng. 1.514 dòng, cho phép từ 161 đến 375')).toBeTruthy()
  expect(day.getByRole('link', { name: 'Xem sự cố của ngày này' }).getAttribute('href')).toBe('/incidents/2')

  fireEvent.change(screen.getByRole('slider', { name: 'Chọn ngày' }), { target: { value: '1' } })
  expect(day.getByRole('heading', { name: 'Ngày 16/10/2026: cả 1 luật đều ổn' })).toBeTruthy()
  expect(day.getByText('Đơn hàng. 257 mã đơn bị lặp lại. Từng không đạt, dữ liệu đã sửa')).toBeTruthy()
  fireEvent.change(screen.getByRole('slider', { name: 'Chọn ngày' }), { target: { value: '0' } })
  expect(day.getByRole('heading', { name: 'Ngày 15/10/2026: cả 2 luật đều ổn' })).toBeTruthy()
  expect(day.queryByRole('link')).toBeNull()
}, 20_000)

it('số đo có dạng bảng, sự cố gom theo nguyên nhân đã xác nhận', async () => {
  mockApi({ 'GET /api/quality': { body: quality } })
  renderApp('/quality')
  const measures = within(await screen.findByRole('region', { name: 'Số đo mỗi ngày so với khoảng cho phép' }, timeout))
  expect(measures.getByRole('heading', { name: 'Số dòng đơn hàng' })).toBeTruthy()
  expect(measures.getByText('1 ngày ra ngoài khoảng cho phép')).toBeTruthy()
  await userEvent.click(measures.getByText('Xem dạng bảng'))
  expect(measures.getAllByRole('row').slice(1).map((row) => row.textContent)).toEqual([
    '17/10/20261.514ngoài khoảng 161 đến 375',
    '16/10/2026không chạy',
    '15/10/2026250',
  ])

  const incidents = within(screen.getByRole('region', { name: '2 sự cố trong 3 ngày này' }))
  expect(incidents.getAllByRole('term').map((term) => term.textContent)).toEqual([
    'Nạp trùng',
    'Chưa xác nhận', // luôn đứng cuối
    'Ngày 16/10/2026',
  ])
  expect(incidents.getByRole('link', { name: 'Sự cố ngày 17/10/2026, đang mở' }).getAttribute('href')).toBe('/incidents/2')
  expect(incidents.getByText('2 giờ 5 phút')).toBeTruthy()
}, 20_000)

it('chưa kiểm tra lần nào thì nói phải làm gì', async () => {
  mockApi({ 'GET /api/quality': { body: { days: [], passed_first_time: 0, rules: [], incidents: [] } } })
  renderApp('/quality')
  expect(await screen.findByText(/Chưa có lần kiểm tra nào/, {}, timeout)).toBeTruthy()
}, 15_000)
