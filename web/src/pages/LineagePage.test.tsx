import { cleanup, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { mockApi, renderApp } from '../test-utils'

beforeEach(() => {
  // jsdom không có hai API này, React Flow thì cần.
  vi.stubGlobal('ResizeObserver', class { observe() {} unobserve() {} disconnect() {} })
  vi.stubGlobal('matchMedia', () => ({ matches: false, addEventListener() {}, removeEventListener() {} }))
})
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

const table = { description: '', sql: null, depends_on: [], failing_checks: [] }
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
  ],
  edges: [{ source: 'raw.orders', target: 'staging.stg_orders' }],
}

it('đánh dấu bảng lỗi bằng chữ và mở chi tiết khi bấm', async () => {
  mockApi({ 'GET /api/lineage': { body: lineage } })
  renderApp('/lineage')
  const failing = await screen.findByText('✕ 1 luật không đạt', {}, { timeout: 10_000 })
  expect(screen.getByText(/1 bảng có luật không đạt/)).toBeTruthy()

  await userEvent.click(failing)
  const detail = within(screen.getByRole('complementary', { name: 'Chi tiết staging.stg_orders' }))
  expect(detail.getByRole('link', { name: 'Sự cố #4' }).getAttribute('href')).toBe('/incidents/4')

  await userEvent.click(detail.getByRole('link', { name: 'raw.orders' }))
  expect(screen.getByRole('complementary', { name: 'Chi tiết raw.orders' })).toBeTruthy()
}, 15_000)
