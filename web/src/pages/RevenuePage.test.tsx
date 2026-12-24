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

it('không cộng ngày chưa tin được vào tổng, và dẫn tới sự cố', async () => {
  mockApi({
    'GET /api/revenue': {
      body: {
        days: [
          day('2026-10-14', 'ok', 600_000_000),
          day('2026-10-15', 'unchecked', 50_000_000),
          day('2026-10-16', 'suspect', 1_200_000_000, { incident }),
        ],
      },
    },
  })
  renderApp('/revenue')
  const total = await screen.findByText('Tổng của các ngày tin được', {}, timeout)
  expect(within(total.parentElement!).getByText('600 triệu')).toBeTruthy()
  expect(screen.getByText('1/3')).toBeTruthy()

  // Ngày mới nhất hiện số kèm nhãn, để không ai đọc số mà bỏ qua cảnh báo.
  const latest = screen.getByText('Doanh thu ngày 16/10/2026').parentElement!
  expect(within(latest).getByText('1,2 tỷ')).toBeTruthy()
  expect(within(latest).getByText(/Chưa tin được/)).toBeTruthy()

  const [suspectTable, allDays] = screen.getAllByRole('table', { hidden: true })
  expect(within(suspectTable).getAllByRole('row')).toHaveLength(2) // tiêu đề và một ngày
  expect(within(suspectTable).getByRole('link').getAttribute('href')).toBe('/incidents/1')
  expect(within(allDays).getByText(/Chưa kiểm tra/)).toBeTruthy()
}, 15_000)

it('báo rỗng khi chưa có doanh thu', async () => {
  mockApi({ 'GET /api/revenue': { body: { days: [] } } })
  renderApp('/revenue')
  expect(await screen.findByText(/Chưa có doanh thu/, {}, timeout)).toBeTruthy()
}, 15_000)
