import { cleanup, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, expect, it, vi } from 'vitest'
import { incident, mockApi, renderApp } from '../test-utils'

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

it('hiện danh sách và gửi bộ lọc lên API', async () => {
  const requests = mockApi({ 'GET /api/incidents': { body: { items: [incident], total: 1 } } })
  renderApp('/incidents')
  expect(await screen.findByRole('link', { name: incident.title })).toBeTruthy()
  expect(screen.getByRole('cell', { name: '16/10/2026' })).toBeTruthy()

  await userEvent.selectOptions(screen.getByLabelText('Trạng thái'), 'confirmed')
  await vi.waitFor(() => expect(requests.at(-1)!.url.searchParams.get('status')).toBe('confirmed'))
})

it('phân biệt danh sách rỗng và không khớp bộ lọc', async () => {
  mockApi({ 'GET /api/incidents': { body: { items: [], total: 0 } } })
  renderApp('/incidents')
  expect(await screen.findByText(/Chưa có sự cố nào/)).toBeTruthy()
  cleanup()
  renderApp('/incidents?status=open')
  expect(await screen.findByText(/Không có sự cố nào khớp/)).toBeTruthy()
})

it('báo lỗi và cho thử lại', async () => {
  let broken = true
  mockApi({
    'GET /api/incidents': () =>
      broken
        ? { status: 500, body: { error: { code: 'internal_error', message: 'Lỗi máy chủ' } } }
        : { body: { items: [incident], total: 1 } },
  })
  renderApp('/incidents')
  expect((await screen.findByRole('alert')).textContent).toContain('Lỗi máy chủ')
  broken = false
  await userEvent.click(screen.getByRole('button', { name: 'Thử lại' }))
  expect(await screen.findByText(incident.title)).toBeTruthy()
})
