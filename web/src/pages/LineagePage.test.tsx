import { cleanup, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeAll, beforeEach, expect, it, vi } from 'vitest'
import { mockApi, renderApp, stubBrowserApis } from '../test-utils'

beforeAll(() => import('./LineagePage'), 120_000)
beforeEach(stubBrowserApis)
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

const table = { description: '', sql: null, depends_on: [], failing_checks: [], affected_by: [] }
const lineage = {
  business_date: '2026-10-16',
  nodes: [
    { ...table, name: 'raw.orders', layer: 'raw' },
    {
      ...table,
      name: 'staging.stg_orders',
      layer: 'staging',
      sql: 'SELECT 1',
      depends_on: ['raw.orders'],
      failing_checks: [{ check_name: 'unique_order_id', table_name: 'staging.stg_orders', incident_id: 4 }],
    },
    {
      ...table,
      name: 'mart.fct_order_line',
      layer: 'mart',
      depends_on: ['staging.stg_orders'],
      affected_by: ['staging.stg_orders'],
    },
  ],
  edges: [
    { source: 'raw.orders', target: 'staging.stg_orders' },
    { source: 'staging.stg_orders', target: 'mart.fct_order_line' },
  ],
}

it('đánh dấu bảng lỗi bằng chữ và mở chi tiết khi bấm', async () => {
  mockApi({ 'GET /api/lineage': { body: lineage } })
  renderApp('/lineage')
  // Tên của nút nói rõ tình trạng bằng chữ, không chỉ bằng màu.
  const block = (name: string) => screen.findByRole('button', { name }, { timeout: 10_000 })
  const failing = await block('staging.stg_orders, 1 luật không đạt')
  expect(screen.getByRole('heading', { name: 'Dấu hiệu lỗi đầu tiên ở staging.stg_orders' })).toBeTruthy()
  expect(screen.getByText(/1 bảng có luật không đạt, kéo theo 1 bảng phía sau/)).toBeTruthy()

  await userEvent.click(failing)
  const detail = within(screen.getByRole('complementary', { name: 'Chi tiết staging.stg_orders' }))
  expect(detail.getByRole('link', { name: 'Sự cố #4' }).getAttribute('href')).toBe('/incidents/4')
  const more = detail.getByRole('link', { name: 'Xem các cột và câu SQL' })
  expect(more.getAttribute('href')).toBe('/tables/staging.stg_orders')

  await userEvent.click(detail.getByRole('link', { name: 'raw.orders' }))
  expect(screen.getByRole('complementary', { name: 'Chi tiết raw.orders' })).toBeTruthy()

  await userEvent.click(await block('mart.fct_order_line, bị ảnh hưởng'))
  const affected = within(screen.getByRole('complementary', { name: 'Chi tiết mart.fct_order_line' }))
  expect(affected.getByText(/lấy dữ liệu từ 1 bảng đang có luật không đạt/)).toBeTruthy()
}, 15_000)
