import { cleanup, screen, within } from '@testing-library/react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { renderApp, stubBrowserApis } from '../test-utils'
import type { components } from './schema'
import { demoFetch } from './demo'

type Schemas = components['schemas']

beforeEach(() => {
  stubBrowserApis()
  vi.stubGlobal('fetch', demoFetch)
})
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

const send = (path: string, method = 'GET') => demoFetch(new Request(`http://localhost${path}`, { method }))
const get = async <T,>(path: string): Promise<T> => {
  const response = await send(path)
  expect(response.status, path).toBe(200)
  return response.json()
}

it('mọi sự cố, lần điều tra và lượt đánh giá được nhắc tới đều có file', async () => {
  const { items } = await get<Schemas['IncidentPage']>('/api/incidents')
  expect(items.length).toBeGreaterThan(0)
  for (const { incident_id } of items) {
    const incident = await get<Schemas['IncidentDetail']>(`/api/incidents/${incident_id}`)
    for (const { investigation_id } of incident.investigations) {
      const investigation = await get<Schemas['InvestigationDetail']>(`/api/investigations/${investigation_id}`)
      expect(investigation.status).not.toBe('running') // bản tĩnh không có máy chủ để chạy tiếp
      expect(investigation.model).not.toBe('scripted-demo') // đừng để người xem tưởng kịch bản là LLM
    }
  }
  for (const run of await get<Schemas['EvalRun'][]>('/api/eval/runs')) await get(`/api/eval/runs/${run.run_id}`)
})

it('lọc và chia trang danh sách sự cố như máy chủ', async () => {
  const all = await get<Schemas['IncidentPage']>('/api/incidents')
  const [first, second] = all.items
  expect((await get<Schemas['IncidentPage']>(`/api/incidents?date=${first.business_date}`)).items).toEqual([first])
  expect(await get('/api/incidents?status=rejected&date=2000-01-01')).toEqual({ items: [], total: 0 })
  expect(await get('/api/incidents?limit=1&offset=1')).toEqual({ items: [second], total: all.total })
})

it('không ghi được gì, và báo rõ khi không có dữ liệu', async () => {
  expect((await send('/api/incidents/1/resolution', 'PUT')).status).toBe(404)
  const missing = await send('/api/incidents/999')
  expect(missing.status).toBe(404)
  expect((await missing.json()).error.message).toContain('Bản demo')
})

it.each([
  ['/overview', 'Dữ liệu ngày 30/10/2026 chưa tin được'],
  ['/revenue', '14,82 tỷ từ 26 ngày tin được'],
  ['/incidents', '4 sự cố chưa xong'],
  ['/lineage', 'Dấu hiệu lỗi đầu tiên ở raw.payments'],
  ['/evaluation', 'Agent đúng 30 trên 38 ca khó'],
  ['/evaluation?suite=main', 'Agent đúng 28 trên 30 ca của bộ chính'],
])('mở được trang %s bằng dữ liệu đã lưu', async (path, title) => {
  renderApp(path)
  expect(await screen.findByRole('heading', { level: 1, name: title }, { timeout: 10_000 })).toBeTruthy()
  expect(await screen.findByText(/chỉ xem được/)).toBeTruthy()
  await vi.waitFor(() => expect(screen.queryByText('Đang tải…')).toBeNull(), 10_000)
  expect(screen.queryByRole('alert')).toBeNull()
}, 25_000)

it('trang sự cố có kết luận của agent và không có nút ghi', async () => {
  renderApp('/incidents/1')
  const conclusion = within(await screen.findByRole('region', { name: 'Kết luận' }, { timeout: 10_000 }))
  expect(conclusion.getByText('Kết luận của agent')).toBeTruthy()
  expect(conclusion.getByText('raw.orders')).toBeTruthy()
  expect(screen.queryByRole('button', { name: /Điều tra/ })).toBeNull()
  expect(screen.queryByRole('button', { name: /Xác nhận/ })).toBeNull()
}, 15_000)
