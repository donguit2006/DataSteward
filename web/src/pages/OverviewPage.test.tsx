import { cleanup, screen, within } from '@testing-library/react'
import { afterEach, beforeAll, beforeEach, expect, it, vi } from 'vitest'
import { incident, mockApi, renderApp, run, runStep, stubBrowserApis } from '../test-utils'

// Lần chạy đầu phải biên dịch thư viện đồ thị, không để thời gian đó tính vào thời gian chờ của test.
beforeAll(() => import('./OverviewPage'), 120_000)
beforeEach(stubBrowserApis)
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

const timeout = { timeout: 10_000 }
const day = (business_date: string, failed: number, dayIncident: unknown = null) => ({
  business_date,
  passed: 17 - failed,
  failed,
  tables: [{ table: 'orders', rows: 250 }],
  incident: dayIncident,
})

it('nói rõ ngày mới nhất có tin được không', async () => {
  mockApi({
    'GET /api/overview': {
      body: { days: [day('2026-10-15', 0), day('2026-10-16', 3, incident)], open_incidents: [incident] },
    },
  })
  renderApp('/overview')
  expect(
    await screen.findByRole('heading', { name: 'Dữ liệu ngày 16/10/2026 chưa tin được' }, timeout),
  ).toBeTruthy()
  expect(screen.getByText(/3 trong 17 luật kiểm tra không đạt/)).toBeTruthy()

  // Dải ngày: chỉ ngày còn sự cố mới bấm được, và nhãn nói rõ bằng chữ chứ không chỉ bằng màu.
  const strip = within(screen.getByRole('list', { name: 'Độ tin cậy từng ngày' }))
  expect(strip.getByRole('img', { name: '15/10/2026: Tin được' })).toBeTruthy()
  const suspect = strip.getByRole('link', { name: '16/10/2026: Chưa tin được, 3 luật không đạt' })
  expect(suspect.getAttribute('href')).toBe('/incidents/1')
  expect(screen.getByRole('link', { name: incident.title }).getAttribute('href')).toBe('/incidents/1')
  expect(screen.getAllByText('chưa nạp')).toHaveLength(8) // 4 bảng không có dòng nào, 2 ngày
}, 15_000)

it('tin ngày có số lạ mà người phụ trách đã xem và đóng', async () => {
  const closed = { ...incident, status: 'resolved', resolution_note: 'khuyến mãi' }
  mockApi({ 'GET /api/overview': { body: { days: [day('2026-10-16', 1, closed)], open_incidents: [] } } })
  renderApp('/overview')
  expect(await screen.findByRole('heading', { name: /16\/10\/2026 tin được/ }, timeout)).toBeTruthy()
  expect(screen.getByText(/1 trong 17 luật kiểm tra không đạt/)).toBeTruthy()
  expect(screen.getByRole('link', { name: /Đã xem xét và đóng/ }).getAttribute('href')).toBe('/incidents/1')
}, 15_000)

it('nói lần chạy gần nhất xử lý ngày nào, vì có thể không phải ngày mới nhất', async () => {
  const broken = {
    ...run,
    status: 'failed',
    steps: [runStep('ingest'), runStep('transform', {}, 'failed')],
  }
  const requests = mockApi({
    'GET /api/overview': { body: { days: [day('2026-10-30', 0)], open_incidents: [] } },
    'GET /api/runs': { body: { items: [broken], total: 9 } },
  })
  renderApp('/overview')
  const link = await screen.findByRole('link', { name: 'hỏng ở bước dựng bảng' }, timeout)
  expect(link.getAttribute('href')).toBe('/runs/r1')
  expect(link.parentElement!.textContent).toMatch(/^Lần chạy gần nhất lúc .+ xử lý ngày 28\/10\/2026: hỏng/)
  expect(requests.find(({ key }) => key === 'GET /api/runs')!.url.search).toBe('?limit=1')
}, 15_000)

it('báo rỗng khi chưa kiểm tra lần nào', async () => {
  mockApi({ 'GET /api/overview': { body: { days: [], open_incidents: [] } } })
  renderApp('/overview')
  expect(await screen.findByText(/Chưa có lần kiểm tra nào/, {}, timeout)).toBeTruthy()
}, 15_000)
