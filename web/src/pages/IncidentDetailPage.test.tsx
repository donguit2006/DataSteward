import { cleanup, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, expect, it, vi } from 'vitest'
import { incident, investigation, investigationSummary, mockApi, renderApp } from '../test-utils'

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

it('bấm Điều tra, xem các bước rồi xác nhận kết luận', async () => {
  let current: object = incident
  let detail: object = investigation
  const requests = mockApi({
    'GET /api/incidents/1': () => ({ body: current }),
    'POST /api/incidents/1/investigations': () => {
      current = { ...incident, status: 'awaiting_review', investigations: [investigationSummary] }
      return { status: 202, body: { investigation_id: 7 } }
    },
    'GET /api/investigations/7': () => ({ body: detail }),
    'PUT /api/investigations/7/review': () => {
      const review = { verdict: 'confirmed', note: 'đúng rồi', reviewed_at: '2026-10-17T02:00:00Z' }
      detail = { ...investigation, review }
      current = { ...current, status: 'confirmed' }
      return { body: review }
    },
  })
  renderApp('/incidents/1')
  expect(await screen.findByText(/Chưa có lần điều tra nào/)).toBeTruthy()

  await userEvent.click(screen.getByRole('button', { name: 'Điều tra' }))
  expect(await screen.findByRole('heading', { name: 'Nạp trùng' })).toBeTruthy()
  expect(screen.getByText(/File bị nạp hai lần/)).toBeTruthy()
  expect(screen.getByRole('link', { name: 'Bước 1' }).getAttribute('href')).toBe('#step-1')
  expect(screen.getByRole('cell', { name: '522' })).toBeTruthy()

  await userEvent.type(screen.getByLabelText(/Ghi chú/), 'đúng rồi')
  await userEvent.click(screen.getByRole('button', { name: 'Xác nhận' }))
  expect(await screen.findByText('đúng rồi')).toBeTruthy()
  expect(requests.find((r) => r.key.startsWith('PUT'))!.body).toEqual({
    verdict: 'confirmed',
    note: 'đúng rồi',
  })
  // Sự cố đã xác nhận thì không cho điều tra lại.
  await vi.waitFor(() => expect(screen.queryByRole('button', { name: /Điều tra/ })).toBeNull())
})

it('hiện lý do khi không bắt đầu được', async () => {
  mockApi({
    'GET /api/incidents/1': { body: incident },
    'POST /api/incidents/1/investigations': {
      status: 503,
      body: { error: { code: 'llm_not_configured', message: 'Chưa khai báo LLM_API_KEY' } },
    },
  })
  renderApp('/incidents/1')
  await userEvent.click(await screen.findByRole('button', { name: 'Điều tra' }))
  expect((await screen.findByRole('alert')).textContent).toContain('Chưa khai báo LLM_API_KEY')
})

it('lần điều tra thất bại vẫn giữ các bước và cho chạy lại', async () => {
  mockApi({
    'GET /api/incidents/1': {
      body: { ...incident, investigations: [{ ...investigationSummary, status: 'failed' }] },
    },
    'GET /api/investigations/7': {
      body: { ...investigation, status: 'failed', error: 'hết quota', root_cause_type: null },
    },
  })
  renderApp('/incidents/1')
  expect((await screen.findByRole('alert')).textContent).toContain('hết quota')
  expect(screen.getByText(/File bị nạp hai lần/)).toBeTruthy()
  expect(screen.getByRole('button', { name: 'Điều tra lại' })).toBeTruthy()
  expect(screen.queryByText('Kết luận của agent')).toBeNull()
})

it('phát lại từng bước của lần điều tra đã xong', async () => {
  mockApi({
    'GET /api/incidents/1': { body: { ...incident, investigations: [investigationSummary] } },
    'GET /api/investigations/7': { body: investigation },
  })
  renderApp('/incidents/1')
  await userEvent.click(await screen.findByRole('button', { name: 'Phát lại từng bước' }))
  expect(screen.queryByText(/File bị nạp hai lần/)).toBeNull()
  expect(screen.queryByText('Kết luận của agent')).toBeNull()
  expect(await screen.findByText(/File bị nạp hai lần/, {}, { timeout: 3000 })).toBeTruthy()
  expect(await screen.findByText('Kết luận của agent', {}, { timeout: 3000 })).toBeTruthy()
}, 10_000)

it('bản demo chỉ đọc thì không hiện nút ghi nào', async () => {
  mockApi({
    'GET /api/health': { body: { status: 'ok', replay_mode: true } },
    'GET /api/incidents/1': { body: { ...incident, investigations: [investigationSummary] } },
    'GET /api/investigations/7': { body: investigation },
  })
  renderApp('/incidents/1')
  expect(await screen.findByText('Kết luận của agent')).toBeTruthy()
  expect(await screen.findByText('Bản phát lại, chỉ xem được')).toBeTruthy()
  expect(screen.getAllByRole('button').map((button) => button.textContent)).toEqual(['Phát lại từng bước'])
})

it('đóng bằng tay một sự cố không cần sửa dữ liệu, phải có lý do', async () => {
  let current: object = { ...incident, status: 'rejected' }
  const requests = mockApi({
    'GET /api/incidents/1': () => ({ body: current }),
    'PUT /api/incidents/1/resolution': () => {
      current = {
        ...incident,
        status: 'resolved',
        resolved_at: '2026-10-17T03:00:00Z',
        resolution_note: 'xả kho',
      }
      return { body: current }
    },
  })
  renderApp('/incidents/1')
  await userEvent.click(await screen.findByText('Dữ liệu đúng, không cần sửa'))
  const button = screen.getByRole<HTMLButtonElement>('button', { name: 'Đóng sự cố' })
  await userEvent.type(screen.getByLabelText('Lý do đóng'), '   ')
  expect(button.disabled).toBe(true)
  await userEvent.type(screen.getByLabelText('Lý do đóng'), 'xả kho ')
  await userEvent.click(button)

  expect(await screen.findByText('Người dùng tự đóng: xả kho')).toBeTruthy()
  expect(requests.find((r) => r.key.startsWith('PUT'))!.body).toEqual({ note: 'xả kho' })
  expect(screen.getByText('Đã xử lý')).toBeTruthy()
  expect(screen.queryByRole('button', { name: /Điều tra|Đóng/ })).toBeNull()
})

it('sự cố tự đóng thì nói rõ vì mọi luật đã đạt', async () => {
  mockApi({
    'GET /api/incidents/1': {
      body: { ...incident, status: 'resolved', resolved_at: '2026-10-17T03:00:00Z' },
    },
  })
  renderApp('/incidents/1')
  expect(await screen.findByText(/mọi luật đều đạt/)).toBeTruthy()
  expect(screen.getByRole('cell', { name: 'unique_order_id' })).toBeTruthy()
  expect(screen.queryByRole('button', { name: /Điều tra|Đóng/ })).toBeNull()
})
