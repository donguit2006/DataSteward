import { cleanup, screen } from '@testing-library/react'
import { afterEach, beforeAll, beforeEach, expect, it, vi } from 'vitest'
import { incident, mockApi, renderApp, stubBrowserApis } from '../test-utils'

// Lần chạy đầu phải biên dịch thư viện đồ thị, không để thời gian đó tính vào thời gian chờ của test.
beforeAll(() => import('./OverviewPage'), 120_000)
beforeEach(stubBrowserApis)
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

const timeout = { timeout: 10_000 }
const day = (business_date: string, failed: number) => ({
  business_date,
  passed: 17 - failed,
  failed,
  tables: [{ table: 'orders', rows: 250 }],
})

it('nói rõ ngày mới nhất có tin được không', async () => {
  mockApi({
    'GET /api/overview': {
      body: { days: [day('2026-10-15', 0), day('2026-10-16', 3)], open_incidents: [incident] },
    },
  })
  renderApp('/')
  expect(await screen.findByText('Có vấn đề', {}, timeout)).toBeTruthy()
  expect(screen.getByText('14/17')).toBeTruthy()
  expect(screen.getByRole('link', { name: incident.title }).getAttribute('href')).toBe('/incidents/1')
  expect(screen.getAllByText('chưa nạp')).toHaveLength(8) // 4 bảng không có dòng nào, 2 ngày
}, 15_000)

it('báo rỗng khi chưa kiểm tra lần nào', async () => {
  mockApi({ 'GET /api/overview': { body: { days: [], open_incidents: [] } } })
  renderApp('/')
  expect(await screen.findByText(/Chưa có lần kiểm tra nào/, {}, timeout)).toBeTruthy()
}, 15_000)
