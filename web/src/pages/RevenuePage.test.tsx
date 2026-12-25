import { cleanup, screen, within } from '@testing-library/react'
import { afterEach, beforeAll, beforeEach, expect, it, vi } from 'vitest'
import { incident, mockApi, renderApp, stubBrowserApis } from '../test-utils'

// Lần chạy đầu phải biên dịch thư viện đồ thị, không để thời gian đó tính vào thời gian chờ của test.
beforeAll(() => import('./RevenuePage'), 120_000)
beforeEach(stubBrowserApis)
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

const timeout = { timeout: 10_000 }
const day = (order_date: string, trust: string, revenue: number, extra = {}) => ({
  order_date,
  completed_orders: 200,
  revenue,
  paid_amount: 600_000_000,
  trust,
  incident: null,
  ...extra,
})

const noChanges = { 'GET /api/changes': { body: { prices: [], cities: [] } } }

it('không cộng ngày chưa tin được vào tổng, và dẫn tới sự cố', async () => {
  mockApi({
    'GET /api/revenue': {
      body: {
        days: [
          day('2026-10-14', 'ok', 600_000_000),
          day('2026-10-15', 'unchecked', 50_000_000),
          day('2026-10-16', 'suspect', 1_200_000_000, { incident }),
        ],
        by_city: [],
        by_category: [],
      },
    },
    ...noChanges,
  })
  renderApp('/revenue')
  expect(await screen.findByRole('heading', { name: '600 triệu từ 1 ngày tin được' }, timeout)).toBeTruthy()
  expect(screen.getByText(/bỏ qua 2 trong 3 ngày/)).toBeTruthy()
  // Ngày mới nhất hiện số kèm nhãn, để không ai đọc số mà bỏ qua cảnh báo.
  expect(screen.getByText(/Ngày mới nhất, 16\/10\/2026, ghi 1,2 tỷ, chưa tin được/)).toBeTruthy()

  const suspects = within(screen.getByRole('list', { name: 'Ngày chưa tin được' })).getAllByRole('listitem')
  expect(suspects).toHaveLength(1)
  expect(suspects[0].textContent).toContain('Báo cáo ghi 1,2 tỷ, khách đã trả 600 triệu. Thừa 600 triệu.')
  expect(within(suspects[0]).getByRole('link').getAttribute('href')).toBe('/incidents/1')
  const allDays = screen.getByRole('table', { hidden: true })
  expect(within(allDays).getByText(/Chưa kiểm tra/)).toBeTruthy()
}, 15_000)

it('chia doanh thu theo thành phố, nhóm hàng và liệt kê thay đổi gần đây', async () => {
  mockApi({
    'GET /api/revenue': {
      body: {
        days: [day('2026-10-14', 'ok', 600_000_000)],
        by_city: [
          { name: 'Huế', revenue: 450_000_000 },
          { name: 'Hà Nội', revenue: 150_000_000 },
        ],
        by_category: [{ name: 'Sách', revenue: 600_000_000 }],
      },
    },
    'GET /api/changes': {
      body: {
        prices: [
          { changed_on: '2026-10-14', product_id: 3, product_name: 'Áo 3', old_price: 90_000, new_price: 99_000 },
        ],
        cities: [
          { changed_on: '2026-10-13', customer_id: 8, full_name: 'Lê An', old_city: 'Huế', new_city: 'Hà Nội' },
        ],
      },
    },
  })
  renderApp('/revenue')
  const cities = within(await screen.findByRole('region', { name: 'Theo thành phố' }, timeout))
  expect(cities.getByText('450 triệu')).toBeTruthy()
  expect(cities.getByText('75%')).toBeTruthy()
  expect(within(screen.getByRole('region', { name: 'Theo nhóm hàng' })).getByText('100%')).toBeTruthy()

  const prices = within(await screen.findByRole('region', { name: 'Sản phẩm vừa đổi giá' }, timeout))
  expect(prices.getByRole('row', { name: '14/10/2026 Áo 3 90.000 99.000' })).toBeTruthy()
  const moves = within(screen.getByRole('region', { name: 'Khách vừa chuyển nơi ở' }))
  expect(moves.getByRole('row', { name: '13/10/2026 Lê An Huế Hà Nội' })).toBeTruthy()
}, 15_000)

it('báo rỗng khi chưa có doanh thu', async () => {
  mockApi({ 'GET /api/revenue': { body: { days: [], by_city: [], by_category: [] } } })
  renderApp('/revenue')
  expect(await screen.findByText(/Chưa có doanh thu/, {}, timeout)).toBeTruthy()
}, 15_000)
