import { cleanup, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import {
  incident,
  investigation,
  investigationSummary,
  mockApi,
  renderApp,
  signedIn,
  signedOut,
  step,
  stubBrowserApis,
} from '../test-utils'

beforeEach(stubBrowserApis)
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

it('bấm Điều tra, xem các bước rồi xác nhận kết luận', async () => {
  let current: object = incident
  let detail: object = investigation
  const requests = mockApi({
    'GET /api/auth/session': signedIn(),
    'GET /api/incidents/1': () => ({ body: current }),
    'POST /api/incidents/1/investigations': () => {
      current = { ...incident, status: 'awaiting_review', investigations: [investigationSummary] }
      return { status: 202, body: { investigation_id: 7 } }
    },
    'GET /api/investigations/7': () => ({ body: detail }),
    'PUT /api/investigations/7/review': () => {
      const review = {
        verdict: 'confirmed',
        note: 'đúng rồi',
        reviewed_at: '2026-10-17T02:00:00Z',
        reviewed_by: 'Lê Thu An',
      }
      detail = { ...investigation, review }
      current = { ...current, status: 'confirmed' }
      return { body: review }
    },
  })
  renderApp('/incidents/1')
  expect(await screen.findByText(/Chưa có lần điều tra nào/)).toBeTruthy()
  expect(screen.getByText(/^Đừng dùng số ngày này ở các bảng báo cáo/)).toBeTruthy()

  await userEvent.click(screen.getByRole('button', { name: 'Điều tra' }))
  expect(await screen.findByRole('heading', { name: 'Nạp trùng' })).toBeTruthy()

  // Bấm vào bằng chứng thì mở đúng bước đã sinh ra nó, rồi quay lại kết luận được.
  const evidence = screen.getByRole('link', { name: 'Bước 1' })
  expect(evidence.getAttribute('href')).toBe('/incidents/1#step-1')
  await userEvent.click(evidence)
  expect(screen.getByText(/File bị nạp hai lần/)).toBeTruthy()
  expect(screen.getByRole('cell', { name: '522' })).toBeTruthy()
  await userEvent.click(screen.getByRole('link', { name: /^Kết luận/ }))
  expect(screen.getByRole('heading', { name: 'Nạp trùng' })).toBeTruthy()

  await userEvent.type(screen.getByLabelText(/Ghi chú/), 'đúng rồi')
  await userEvent.click(screen.getByRole('button', { name: 'Xác nhận' }))
  expect(await screen.findByText('đúng rồi')).toBeTruthy()
  expect(screen.getByText(/người duyệt là Lê Thu An/)).toBeTruthy()
  expect(requests.find((r) => r.key.startsWith('PUT'))!.body).toEqual({
    verdict: 'confirmed',
    note: 'đúng rồi',
  })
  // Sự cố đã xác nhận thì không cho điều tra lại.
  await vi.waitFor(() => expect(screen.queryByRole('button', { name: /Điều tra/ })).toBeNull())
})

it('chưa đăng nhập thì xem được hết, còn chỗ các nút ghi là link đăng nhập', async () => {
  mockApi({
    'GET /api/incidents/1': {
      body: { ...incident, status: 'awaiting_review', investigations: [investigationSummary] },
    },
    'GET /api/investigations/7': { body: { ...investigation, started_by: 'Trần Quang Minh' } },
  })
  renderApp('/incidents/1')
  expect(await screen.findByText('Kết luận của agent')).toBeTruthy()
  expect(screen.getByText(/Trần Quang Minh/)).toBeTruthy()
  await userEvent.click(screen.getByText('Dữ liệu đúng, không cần sửa'))
  for (const name of ['Đăng nhập để điều tra', 'Đăng nhập để duyệt', 'Đăng nhập để đóng sự cố']) {
    expect(screen.getByRole('link', { name }).getAttribute('href')).toBe('/login?next=%2Fincidents%2F1')
  }
  expect(screen.queryByRole('button', { name: /Điều tra|Xác nhận|Bác bỏ|Đóng sự cố/ })).toBeNull()
})

it('phiên đăng nhập hết hạn giữa chừng thì báo, rồi đổi nút thành link đăng nhập', async () => {
  let session = signedIn() as { body: unknown }
  mockApi({
    'GET /api/auth/session': () => session,
    'GET /api/incidents/1': { body: incident },
    'POST /api/incidents/1/investigations': () => {
      session = signedOut
      return { status: 401, body: { error: { code: 'sign_in_required', message: 'Hãy đăng nhập để làm việc này' } } }
    },
  })
  renderApp('/incidents/1')
  await userEvent.click(await screen.findByRole('button', { name: 'Điều tra' }))
  expect((await screen.findByRole('alert')).textContent).toContain('Hãy đăng nhập để làm việc này')
  expect(await screen.findByRole('link', { name: 'Đăng nhập để điều tra' })).toBeTruthy()
})

it('hiện lý do khi không bắt đầu được', async () => {
  mockApi({
    'GET /api/auth/session': signedIn(),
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
    'GET /api/auth/session': signedIn(),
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
  expect(screen.getAllByRole('button').map((button) => button.textContent)).toEqual(['Phát lại từng bước', 'Chép báo cáo'])
})

it('đóng bằng tay một sự cố không cần sửa dữ liệu, phải có lý do', async () => {
  let current: object = { ...incident, status: 'rejected' }
  const requests = mockApi({
    'GET /api/auth/session': signedIn(),
    'GET /api/incidents/1': () => ({ body: current }),
    'PUT /api/incidents/1/resolution': () => {
      current = {
        ...incident,
        status: 'resolved',
        resolved_at: '2026-10-17T03:00:00Z',
        resolved_by: 'Lê Thu An',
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

  expect(await screen.findByText('Lê Thu An tự đóng: xả kho')).toBeTruthy()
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
  expect(screen.getByText('unique_order_id')).toBeTruthy()
  expect(screen.getByText(/^Số ngày này đã dùng được ở các bảng báo cáo/)).toBeTruthy()
  expect(screen.queryByText(/Đừng dùng/)).toBeNull()
  const affected = screen.getByRole('link', { name: 'mart.agg_daily_revenue' })
  expect(affected.getAttribute('href')).toBe('/lineage?table=mart.agg_daily_revenue')
  expect(screen.queryByRole('button', { name: /Điều tra|Đóng/ })).toBeNull()
})

it('hiện ngày và số dòng trước, cột lý do chỉ có khi lần nạp bị lỗi', async () => {
  // Thứ tự khóa giống JSONB trả về: tên ngắn trước.
  const load = { error: null as string | null, status: 'success', load_id: 1, row_count: 257, business_date: '2026-10-16' }
  const show = (loads: (typeof load)[]) => {
    mockApi({
      'GET /api/incidents/1': {
        body: { ...incident, status: 'awaiting_review', investigations: [investigationSummary] },
      },
      'GET /api/investigations/7': {
        body: { ...investigation, steps: [{ ...step, tool_name: 'get_load_history', tool_result: { loads } }] },
      },
    })
    renderApp('/incidents/1#step-1')
  }
  show([load])
  expect(await screen.findByText('1 lần nạp')).toBeTruthy()
  const headers = screen.getAllByRole('columnheader').map((header) => header.textContent)
  expect(headers.slice(-4)).toEqual(['business_date', 'load_id', 'row_count', 'status']) // không có error
  cleanup()

  show([load, { ...load, load_id: 2, status: 'failed', error: 'không tìm thấy file' }])
  expect(await screen.findByRole('columnheader', { name: 'error' })).toBeTruthy()
  expect(screen.getByRole('cell', { name: 'không tìm thấy file' })).toBeTruthy()
  // Lần nạp mới nhất nằm trên cùng, vì đó là ngày xảy ra sự cố.
  const newest = screen.getByRole('cell', { name: 'failed' })
  const oldest = screen.getByRole('cell', { name: 'success' })
  expect(newest.compareDocumentPosition(oldest) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
})

it('dễ đọc: số có dấu ngăn, tên cột trong dấu ` là mã, thay đổi cấu trúc là chữ', async () => {
  const changes = {
    added: ['paid_amount'],
    removed: ['amount'],
    type_changed: [{ column: 'method', from: 'text', to: 'integer' }],
  }
  mockApi({
    'GET /api/incidents/1': {
      body: {
        ...incident,
        checks: [{ ...incident.checks[0], expected: 'từ 489462 đến 12236562 VND' }],
        investigations: [investigationSummary],
      },
    },
    'GET /api/investigations/7': {
      body: {
        ...investigation,
        summary: 'Nguồn đổi tên cột `amount`.',
        steps: [{ ...step, tool_name: 'diff_schema', tool_args: {}, tool_result: { ...changes, current: {} } }],
      },
    },
  })
  renderApp('/incidents/1')
  expect(await screen.findByText('từ 489.462 đến 12.236.562 VND')).toBeTruthy()
  const conclusion = await screen.findByRole('region', { name: 'Kết luận' })
  expect(within(conclusion).getByText('amount').tagName).toBe('CODE')
  expect(conclusion.textContent).toContain('Nguồn đổi tên cột amount.')
  await userEvent.click(screen.getByRole('link', { name: 'Bước 1' }))
  expect(screen.getByText('method (text → integer)')).toBeTruthy()
  expect(screen.getByText('paid_amount')).toBeTruthy()
})

it('nhắc lại sự cố trước có cùng cảnh báo, chỉ khi có', async () => {
  const past = {
    incident_id: 4,
    business_date: '2026-10-12',
    root_cause_type: 'duplicate_load',
    root_cause_table: 'raw.orders',
  }
  mockApi({ 'GET /api/incidents/1': { body: { ...incident, similar: [past] } } })
  renderApp('/incidents/1')
  const section = await screen.findByRole('region', { name: 'Cảnh báo giống hệt từng gặp' })
  expect(within(section).getByRole('link', { name: 'Ngày 12/10/2026' }).getAttribute('href')).toBe('/incidents/4')
  expect(section.textContent).toContain('Nạp trùng')
  cleanup()

  mockApi({ 'GET /api/incidents/1': { body: incident } })
  renderApp('/incidents/1')
  await screen.findByText('unique_order_id')
  expect(screen.queryByText('Cảnh báo giống hệt từng gặp')).toBeNull()
})

it('hiện thẳng lý do file không dùng được, không bắt mở số đo gốc', async () => {
  const reason = 'không tìm thấy file'
  const checks = [
    { ...incident.checks[0], details: { sample: [] } },
    { ...incident.checks[0], check_id: 2, check_name: 'file_loaded', details: { reason } },
  ]
  mockApi({ 'GET /api/incidents/1': { body: { ...incident, checks } } })
  renderApp('/incidents/1')
  expect(await screen.findByText(reason)).toBeTruthy()
  expect(screen.getAllByText('Xem số đo gốc')).toHaveLength(1)
})

it('chép báo cáo, hoặc đưa chữ ra để chép tay khi trình duyệt không cho', async () => {
  mockApi({
    'GET /api/incidents/1': { body: { ...incident, investigations: [investigationSummary] } },
    'GET /api/investigations/7': { body: investigation },
  })
  const user = userEvent.setup() // giả lập luôn clipboard
  renderApp('/incidents/1')
  const button = await screen.findByRole('button', { name: 'Chép báo cáo' })
  await user.click(button)
  expect(await screen.findByText(/Đã chép/)).toBeTruthy()
  expect(await navigator.clipboard.readText()).toContain('**Nạp trùng** ở `raw.orders`')

  vi.spyOn(navigator.clipboard, 'writeText').mockRejectedValue(new Error('không được phép'))
  await user.click(button)
  const manual = await screen.findByLabelText<HTMLTextAreaElement>(/Trình duyệt không cho chép/)
  expect(manual.value).toContain('**Nạp trùng** ở `raw.orders`')
})

it('đường link có số bước thì mở đúng bước đó, kể cả bước bị trả lại', async () => {
  const refused = { ...step, step_no: 2, hypothesis: 'Xóa dòng trùng', tool_result: null, error: 'chỉ nhận SELECT' }
  mockApi({
    'GET /api/incidents/1': { body: { ...incident, investigations: [investigationSummary] } },
    'GET /api/investigations/7': { body: { ...investigation, steps: [step, refused] } },
  })
  renderApp('/incidents/1#step-2')
  expect(await screen.findByRole('heading', { name: 'Xóa dòng trùng' })).toBeTruthy()
  expect(screen.getByText('Bị trả lại: chỉ nhận SELECT')).toBeTruthy()
  expect(screen.queryByRole('region', { name: 'Kết luận' })).toBeNull()
})
