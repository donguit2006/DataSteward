import { cleanup, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { incident, mockApi, renderApp, run, runStep, signedIn, stubBrowserApis } from '../test-utils'

beforeEach(stubBrowserApis)
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

const timeout = { timeout: 10_000 }
const file = (table: string, changes = {}) => ({
  table,
  in_source: true,
  source_rows: 257,
  received: true,
  received_rows: 257,
  same_as_source: true,
  is_loaded: true,
  load_error: null,
  loads: 1,
  ...changes,
})
const short = file('orders', { received_rows: 103, same_as_source: false })
const day = { start_date: '2026-10-16', end_date: '2026-10-16' }
const webRun = { ...run, ...day, run_id: 'r9', source: 'web' }

/** Trang sự cố ngày 16/10, với các câu trả lời đổi được giữa chừng như máy chủ thật. */
function openIncident(files: object[], more: Parameters<typeof mockApi>[0] = {}) {
  const now = { files, incident: incident as object, run: webRun as object }
  const requests = mockApi({
    'GET /api/auth/session': signedIn(),
    'GET /api/incidents/1': () => ({ body: now.incident }),
    'GET /api/files/2026-10-16': () => ({ body: now.files }),
    'GET /api/runs/r9': () => ({ body: now.run }),
    'POST /api/runs': { status: 202, body: { run_id: 'r9' } },
    ...more,
  })
  renderApp('/incidents/1')
  return { now, started: () => requests.filter(({ key }) => key === 'POST /api/runs').map(({ body }) => body), requests }
}

const button = (name: string) => screen.findByRole<HTMLButtonElement>('button', { name }, timeout)

it('lấy lại file ở nguồn, thấy từng bước chạy, rồi sự cố tự đóng', async () => {
  const page = openIncident([file('customers'), short])
  page.now.run = { ...webRun, status: 'running', finished_at: null, steps: [runStep('ingest', {}, 'running')] }
  const refetch = await button('Lấy lại file ở nguồn và chạy lại')
  expect(screen.getByText('Đang dùng 103 dòng, bản ở nguồn có 257 dòng')).toBeTruthy()
  await userEvent.click(refetch)

  expect(await screen.findByText('Đang chạy', {}, timeout)).toBeTruthy()
  expect(page.started()).toEqual([{ ...day, refetch: true }])
  expect(refetch.disabled).toBe(true) // đang chạy thì không cho bấm thêm lần nữa
  expect(screen.getByLabelText<HTMLInputElement>('Tải file khác lên cho đơn hàng').disabled).toBe(true)

  page.now.run = webRun
  page.now.files = [file('customers'), file('orders')]
  page.now.incident = { ...incident, status: 'resolved', resolved_at: '2026-10-17T03:00:00Z' }
  expect(await screen.findByRole('heading', { name: /^Đã đóng lúc/ }, { timeout: 4000 })).toBeTruthy()
  expect(screen.getByText('Cả 22 luật đều đạt')).toBeTruthy() // các bước vẫn còn đó để đọc
  expect(screen.queryByRole('button', { name: /chạy lại|Chạy lại|Đóng/ })).toBeNull()
}, 25_000)

it('tải file khác lên: gửi nguyên nội dung, rồi mời chạy lại bằng file đó', async () => {
  const page = openIncident([short], {
    'PUT /api/files/2026-10-16/orders': () => {
      page.now.files = [{ ...short, received_rows: 2, is_loaded: false, loads: 0 }]
      return { body: { table: 'orders', rows: 2, changed: true } }
    },
  })
  const csv = 'order_id,customer_id\n1,Đặng Hải\n2,An\n'
  const input = await screen.findByLabelText<HTMLInputElement>('Tải file khác lên cho đơn hàng', {}, timeout)
  await userEvent.upload(input, new File([csv], 'orders.csv', { type: 'text/csv' }))
  expect(await screen.findByText('Đã nhận 2 dòng, chạy lại để nạp')).toBeTruthy()
  expect(page.requests.find(({ key }) => key.startsWith('PUT'))!.body).toBe(csv)

  // Lấy lại bản ở nguồn sẽ mất file vừa tải, nên nút đó phải nói rõ và không đứng đầu.
  expect(screen.getByRole('button', { name: 'Bỏ file vừa tải, lấy lại bản ở nguồn' })).toBeTruthy()
  await userEvent.click(await button('Chạy lại ngày này'))
  await vi.waitFor(() => expect(page.started()).toEqual([{ ...day, refetch: false }]))
}, 25_000)

it('file đã nhận mà không nạp được thì nói lý do và mời lấy bản ở nguồn, không mời chạy lại file đó', async () => {
  const refused = { same_as_source: false, is_loaded: false }
  openIncident([
    file('orders', { ...refused, received_rows: null, load_error: 'dòng dữ liệu 1 có 1 ô, cần 2', loads: 1 }),
    file('payments', { ...refused, load_error: 'nội dung giống hệt file ngày 15/10/2026', loads: 0 }),
  ])
  expect((await button('Lấy lại file ở nguồn và chạy lại')).disabled).toBe(false)
  expect(screen.getByText('Không nạp được: dòng dữ liệu 1 có 1 ô, cần 2. Vẫn đang dùng bản cũ')).toBeTruthy()
  expect(screen.getByText('Không nạp được: nội dung giống hệt file ngày 15/10/2026')).toBeTruthy()
  expect(screen.queryByRole('button', { name: /vừa tải|^Chạy lại/ })).toBeNull()
}, 25_000)

it('file không dùng được thì báo ngay cạnh file đó, file giống hệt thì nói là giống', async () => {
  const message = 'File orders thiếu cột total_amount'
  openIncident([file('orders'), file('payments')], {
    'PUT /api/files/2026-10-16/orders': { status: 422, body: { error: { code: 'missing_columns', message } } },
    'PUT /api/files/2026-10-16/payments': { body: { table: 'payments', rows: 257, changed: false } },
  })
  const row = async (name: string) => within((await screen.findByRole('heading', { name }, timeout)).closest('li')!)
  const csv = new File(['a,b\n1,2\n'], 'x.csv', { type: 'text/csv' })
  const orders = await row('Đơn hàng')
  await userEvent.upload(orders.getByLabelText('Tải file khác lên cho đơn hàng'), csv)
  expect((await orders.findByRole('alert')).textContent).toBe(message)
  const payments = await row('Thanh toán')
  await userEvent.upload(payments.getByLabelText('Tải file khác lên cho thanh toán'), csv)
  expect(await payments.findByText('File này giống hệt file đang giữ.')).toBeTruthy()
}, 25_000)

it('chạy xong mà vẫn còn luật không đạt, hoặc pipeline hỏng, thì nói rõ phải xem ở đâu', async () => {
  const page = openIncident([file('orders', { loads: 2 })])
  page.now.run = { ...webRun, steps: [...webRun.steps.slice(0, 2), runStep('check', { passed: 20, failed: 2 })] }
  await userEvent.click(await button('Chạy lại ngày này'))
  expect(await screen.findByText(/vẫn còn 2 luật không đạt/, {}, timeout)).toBeTruthy()
  cleanup()

  const failed = openIncident([file('orders', { loads: 2 })])
  failed.now.run = { ...webRun, status: 'failed', steps: [runStep('ingest', {}, 'failed')] }
  await userEvent.click(await button('Chạy lại ngày này'))
  const link = await screen.findByRole('link', { name: 'Xem lỗi của lần chạy này' }, timeout)
  expect(link.getAttribute('href')).toBe('/runs/r9')
}, 25_000)

it('không bắt đầu được thì nói lý do, còn khi agent đang đọc dữ liệu thì phải đợi', async () => {
  const message = 'Pipeline đang chạy. Đợi xong rồi bấm lại.'
  openIncident([file('orders')], {
    'POST /api/runs': { status: 409, body: { error: { code: 'pipeline_busy', message } } },
  })
  await userEvent.click(await button('Chạy lại ngày này'))
  expect((await screen.findByRole('alert', {}, timeout)).textContent).toBe(`Không chạy được: ${message}`)
  cleanup()

  const busy = openIncident([file('orders')])
  busy.now.incident = { ...incident, status: 'investigating' }
  expect((await button('Chạy lại ngày này')).disabled).toBe(true)
  expect(screen.getByText(/Đợi điều tra xong rồi mới chạy lại/)).toBeTruthy()
}, 25_000)
