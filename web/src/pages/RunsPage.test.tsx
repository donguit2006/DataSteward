import { cleanup, fireEvent, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { mockApi, renderApp, run, runStep, signedIn, stubBrowserApis } from '../test-utils'

beforeEach(stubBrowserApis)
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

const timeout = { timeout: 10_000 }
const broken = {
  ...run,
  run_id: 'r2',
  source: 'web',
  started_by: 'Lê Thu An',
  start_date: '2026-10-24',
  end_date: '2026-10-26',
  status: 'failed',
  steps: [runStep('ingest'), { ...runStep('transform', {}, 'failed'), error: 'Database Error in model fct_payment' }],
}

it('liệt kê các lần chạy: ngày nào, ai bấm, kết quả ra sao', async () => {
  mockApi({ 'GET /api/runs': { body: { items: [broken, run], total: 2 } } })
  renderApp('/runs')
  expect(
    await screen.findByRole('heading', { level: 1, name: 'Lần chạy mới nhất hỏng ở bước dựng bảng' }, timeout),
  ).toBeTruthy()
  const rows = screen.getAllByRole('listitem').filter((item) => item.closest('.run-list'))
  expect(rows).toHaveLength(2)
  const first = within(rows[0]).getByRole('link', { name: /^Dữ liệu 24\/10 đến 26\/10\/2026: ?Hỏng ở bước dựng bảng$/ })
  expect(first.getAttribute('href')).toBe('/runs/r2')
  expect(rows[0].textContent).toContain('Bấm chạy trên web lúc')
  expect(rows[1].textContent).toMatch(/Xong, mọi luật đều đạt.*Chạy theo lịch lúc .*mất 14 giây/)
  expect(screen.queryByRole('navigation', { name: 'Phân trang' })).toBeNull()
  // Chưa đăng nhập thì xem được hết, chỉ không chạy được.
  expect(screen.getByRole('link', { name: 'Đăng nhập để chạy pipeline' }).getAttribute('href')).toBe('/login?next=%2Fruns')
}, 15_000)

it('nhiều hơn một trang thì xem được các lần cũ', async () => {
  const requests = mockApi({ 'GET /api/runs': { body: { items: [run], total: 25 } } })
  renderApp('/runs')
  await userEvent.click(await screen.findByRole('button', { name: 'Cũ hơn' }, timeout))
  expect(await screen.findByText('Trang 2/2, 25 lần chạy')).toBeTruthy()
  expect(screen.getByRole('heading', { level: 1, name: 'Các lần chạy cũ hơn' })).toBeTruthy()
  expect(requests.at(-1)!.url.search).toBe('?limit=20&offset=20')
  expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Cũ hơn' }).disabled).toBe(true)
}, 15_000)

it('chọn khoảng ngày rồi chạy, và thấy từng bước cho tới khi xong', async () => {
  const running = { ...run, run_id: 'r9', source: 'web', started_by: 'Lê Thu An', status: 'running', finished_at: null }
  let detail: object = { ...running, steps: [runStep('ingest', {}, 'running')] }
  const requests = mockApi({
    'GET /api/auth/session': signedIn(),
    'GET /api/runs': { body: { items: [run], total: 1 } },
    'GET /api/runs/r9': () => ({ body: detail }),
    'POST /api/runs': { status: 202, body: { run_id: 'r9' } },
  })
  renderApp('/runs')
  const start = await screen.findByLabelText<HTMLInputElement>('Từ ngày', {}, timeout)
  expect(start.value).toBe('2026-10-28') // sẵn ngày của lần chạy gần nhất
  const pick = (input: HTMLElement, value: string) => fireEvent.change(input, { target: { value } })
  pick(start, '')
  expect(start.value).toBe('') // xóa để gõ lại thì không được tự nhảy về ngày cũ
  expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Chạy' }).disabled).toBe(true)
  pick(start, '2026-10-24')
  pick(screen.getByLabelText('Đến ngày'), '2026-10-26')
  await userEvent.click(screen.getByLabelText('Lấy lại cả file đã nhận nhưng khác bản ở nguồn'))
  await userEvent.click(screen.getByRole('button', { name: 'Chạy' }))

  expect(await screen.findByRole('heading', { level: 1, name: 'Đang chạy' }, timeout)).toBeTruthy()
  expect(requests.find(({ key }) => key === 'POST /api/runs')!.body).toEqual({
    start_date: '2026-10-24',
    end_date: '2026-10-26',
    refetch: true,
  })
  expect(screen.getByText(/người bấm là Lê Thu An/)).toBeTruthy()
  const steps = within(screen.getByRole('list', { name: 'Các bước của lần chạy' })).getAllByRole('listitem')
  expect(steps.map((item) => item.textContent)).toEqual(['Nạp fileĐang chạy', 'Dựng bảngĐợi tới lượt', 'Kiểm traĐợi tới lượt'])
  expect(screen.queryByRole('button', { name: 'Chạy lại' })).toBeNull()

  detail = { ...run, run_id: 'r9' }
  expect(await screen.findByRole('heading', { level: 1, name: 'Xong, mọi luật đều đạt' }, { timeout: 4000 })).toBeTruthy()
  expect(screen.getByRole('button', { name: 'Chạy lại' })).toBeTruthy()
}, 25_000)

it('không chạy được thì nói lý do, còn bản chỉ xem thì không có chỗ bấm chạy', async () => {
  const message = 'Pipeline đang chạy. Đợi xong rồi bấm lại.'
  mockApi({
    'GET /api/auth/session': signedIn(),
    'GET /api/runs': { body: { items: [run], total: 1 } },
    'POST /api/runs': { status: 409, body: { error: { code: 'pipeline_busy', message } } },
  })
  renderApp('/runs')
  await userEvent.click(await screen.findByRole('button', { name: 'Chạy' }, timeout))
  expect((await screen.findByRole('alert')).textContent).toBe(message)
  cleanup()

  mockApi({ 'GET /api/health': { body: { status: 'ok', replay_mode: true } } })
  renderApp('/runs')
  expect(await screen.findByText(/Chưa có lần chạy nào/, {}, timeout)).toBeTruthy()
  expect(await screen.findByText('Bản phát lại, chỉ xem được')).toBeTruthy()
  expect(screen.queryByText('Chạy lại một khoảng ngày')).toBeNull()
}, 25_000)

it('lần chạy hỏng thì hiện nguyên lỗi và bước nào chưa chạy tới', async () => {
  mockApi({ 'GET /api/runs/r2': { body: { ...broken, loads: [] } } })
  renderApp('/runs/r2')
  expect(await screen.findByRole('heading', { level: 1, name: 'Hỏng ở bước dựng bảng' }, timeout)).toBeTruthy()
  expect(screen.getByRole('heading', { name: 'Lỗi ở bước dựng bảng' })).toBeTruthy()
  expect(screen.getByText('Database Error in model fct_payment')).toBeTruthy()
  expect(screen.getByText('Không chạy tới')).toBeTruthy()
  expect(screen.getByText('Lần chạy này không đọc file nào.')).toBeTruthy()
}, 15_000)

it('kể file nào đã nạp, gom các file không đổi, và dẫn tới sự cố', async () => {
  const load = { load_id: 1, source_table: 'raw.orders', business_date: '2026-10-28', status: 'success', row_count: 1257, error: null }
  mockApi({
    'GET /api/runs/r1': {
      body: {
        ...run,
        steps: [
          runStep('ingest', { loaded_files: 1, failed_files: 1, rows: 1257 }),
          runStep('transform', { models: 14 }),
          runStep('check', {
            passed: 20,
            failed: 2,
            open_incidents: [{ incident_id: 4, business_date: '2026-10-28' }],
            resolved_incidents: [{ incident_id: 3, business_date: '2026-10-26' }],
          }),
        ],
        loads: [
          load,
          { ...load, load_id: 2, source_table: 'raw.payments', status: 'failed', row_count: 0, error: 'không tìm thấy file' },
          { ...load, load_id: 3, source_table: 'raw.customers', status: 'skipped' },
        ],
      },
    },
  })
  renderApp('/runs/r1')
  const incidents = within(await screen.findByRole('region', { name: 'Sự cố' }, timeout))
  expect(incidents.getByRole('link', { name: 'Sự cố ngày 28/10/2026' }).getAttribute('href')).toBe('/incidents/4')
  expect(incidents.getByRole('link', { name: 'Sự cố ngày 26/10/2026' }).getAttribute('href')).toBe('/incidents/3')
  const files = screen.getByRole('region', { name: 'Các file của lần chạy này' })
  const [touched, skipped] = within(files).getAllByRole('table')
  expect(within(touched).getAllByRole('row').map((row) => row.textContent)).toEqual([
    'NgàyFileKết quảSố dòng',
    '28/10/2026Đơn hàngĐã nạp1.257',
    '28/10/2026Thanh toánKhông nạp được: không tìm thấy file',
  ])
  expect(within(files).getByText('1 file giống lần trước nên bỏ qua').closest('details')!.contains(skipped)).toBe(true)
}, 15_000)

it('mã lần chạy không có thật thì báo lỗi, không để trang trắng', async () => {
  mockApi({ 'GET /api/runs/xxx': { status: 404, body: { error: { code: 'not_found', message: 'Không có lần chạy này' } } } })
  renderApp('/runs/xxx')
  expect((await screen.findByRole('alert', {}, timeout)).textContent).toContain('Không có lần chạy này')
}, 15_000)
