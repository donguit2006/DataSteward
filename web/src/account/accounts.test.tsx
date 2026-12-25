import { cleanup, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { mockApi, renderApp, signedIn, signedOut, stubBrowserApis } from '../test-utils'

const timeout = { timeout: 10_000 }
const SENT = { ticket: 'phieu-1', email: 'an.le@mail.test', minutes: 10 }
const overview = { 'GET /api/overview': { status: 503, body: { error: { code: 'x', message: 'chưa cần ở test này' } } } }
const error = (status: number, code: string, message: string) => ({ status, body: { error: { code, message } } })

beforeEach(stubBrowserApis)
afterEach(() => {
  cleanup()
  sessionStorage.clear()
  vi.unstubAllGlobals()
})

/** Máy chủ giả nhớ đã đăng nhập hay chưa, như máy chủ thật nhớ bằng cookie. */
function server(handlers: Parameters<typeof mockApi>[0], start: { body: unknown } = signedOut) {
  let session = start
  const requests = mockApi({ 'GET /api/auth/session': () => session, ...overview, ...handlers })
  const setSession = (value: { body: unknown }) => {
    session = value
    return { status: 204 }
  }
  return { requests, setSession, sent: (key: string) => requests.filter((request) => request.key === key) }
}

async function fillPerson() {
  await userEvent.type(await screen.findByLabelText('Họ và tên', {}, timeout), 'Lê Thu An')
  await userEvent.type(screen.getByLabelText('Nơi làm việc hoặc trường học'), 'Đại học Bách khoa')
  await userEvent.selectOptions(screen.getByLabelText('Công việc'), 'Sinh viên')
  await userEvent.type(screen.getByLabelText('Số điện thoại'), '090 123 4567')
}

async function fillAccess(password = 'biển xanh cá nhảy') {
  await userEvent.type(screen.getByLabelText('Email'), 'an.le@mail.test')
  await userEvent.type(screen.getByLabelText('Mật khẩu'), password)
}

it('đăng ký đủ ba bước rồi quay lại đúng trang đang xem', async () => {
  const api = server({
    'POST /api/auth/signup': { body: SENT },
    'POST /api/auth/signup/confirm': () => api.setSession(signedIn()),
  })
  renderApp('/signup?next=/lineage')

  await fillPerson()
  await userEvent.click(screen.getByRole('button', { name: 'Tiếp tục' }))

  await fillAccess()
  const send = screen.getByRole<HTMLButtonElement>('button', { name: 'Gửi mã xác nhận' })
  expect(send.disabled).toBe(true) // chưa đồng ý cho lưu thông tin thì chưa gửi được
  await userEvent.click(screen.getByRole('checkbox'))
  await userEvent.click(send)

  // Gõ đủ sáu số là gửi luôn, không cần bấm nút.
  await userEvent.type(await screen.findByLabelText('Mã 6 số'), '123456')
  expect(await screen.findByRole('heading', { name: 'Chào Lê Thu An, tài khoản đã sẵn sàng' })).toBeTruthy()
  expect(screen.getByRole('link', { name: 'Quay lại trang đang xem' }).getAttribute('href')).toBe('/lineage')
  expect(api.sent('POST /api/auth/signup')[0].body).toEqual({
    full_name: 'Lê Thu An',
    workplace: 'Đại học Bách khoa',
    job: 'student',
    phone: '090 123 4567',
    email: 'an.le@mail.test',
    password: 'biển xanh cá nhảy',
    agreed: true,
  })
  expect(api.sent('POST /api/auth/signup/confirm').map((request) => request.body)).toEqual([
    { ticket: 'phieu-1', code: '123456' },
  ])
}, 25_000)

it('điền thiếu thì báo rõ từng ô và đưa con trỏ tới ô đầu tiên còn sai', async () => {
  server({})
  renderApp('/signup')
  await userEvent.type(await screen.findByLabelText('Số điện thoại', {}, timeout), '12')
  await userEvent.click(screen.getByRole('button', { name: 'Tiếp tục' }))
  expect(document.activeElement).toBe(screen.getByLabelText('Họ và tên'))
  expect(screen.getByText('Cần 9 tới 15 chữ số.')).toBeTruthy()
  expect(screen.getByLabelText('Số điện thoại').getAttribute('aria-invalid')).toBe('true')
  expect(screen.getByRole('heading', { name: 'Về bạn' })).toBeTruthy()
}, 15_000)

it('mật khẩu dễ đoán thì báo ngay dưới ô mật khẩu, không báo chung chung', async () => {
  server({ 'POST /api/auth/signup': error(422, 'easy_password', 'Mật khẩu này quá dễ đoán') })
  renderApp('/signup')
  await fillPerson()
  await userEvent.click(screen.getByRole('button', { name: 'Tiếp tục' }))
  await fillAccess('12345678')
  await userEvent.click(screen.getByRole('checkbox'))
  await userEvent.click(screen.getByRole('button', { name: 'Gửi mã xác nhận' }))
  expect(await screen.findByText('Mật khẩu này quá dễ đoán')).toBeTruthy()
  expect(screen.getByLabelText('Mật khẩu').getAttribute('aria-invalid')).toBe('true')
  expect(screen.queryByRole('alert')).toBeNull()
}, 20_000)

it('nhập sai mã thì xóa sạch ô, báo còn mấy lần, và mở lại trang vẫn ở bước nhập mã', async () => {
  sessionStorage.setItem('datasteward-signup', JSON.stringify(SENT))
  const api = server({
    'POST /api/auth/signup/confirm': error(422, 'wrong_code', 'Mã chưa đúng. Còn 4 lần thử.'),
  })
  renderApp('/signup')
  const code = await screen.findByLabelText<HTMLInputElement>('Mã 6 số', {}, timeout)
  await userEvent.click(code)
  await userEvent.paste('Mã: 111 222') // dán cả câu cũng chỉ lấy sáu số
  expect(await screen.findByText('Mã chưa đúng. Còn 4 lần thử.')).toBeTruthy()
  expect(api.sent('POST /api/auth/signup/confirm')[0].body).toEqual({ ticket: 'phieu-1', code: '111222' })
  expect(code.value).toBe('')
  await userEvent.type(code, '9')
  expect(screen.queryByText('Mã chưa đúng. Còn 4 lần thử.')).toBeNull()

  await userEvent.click(screen.getByRole('button', { name: 'Dùng email khác' }))
  expect(screen.getByRole('heading', { name: 'Về bạn' })).toBeTruthy()
  expect(sessionStorage.length).toBe(0)
}, 20_000)

it('máy chủ chưa có hộp thư gửi thì nói mã nằm ở đâu', async () => {
  sessionStorage.setItem('datasteward-signup', JSON.stringify(SENT))
  server({}, { body: { account: null, google: false, mail: false } })
  renderApp('/signup')
  expect(await screen.findByText(/nằm trong log của API/, {}, timeout)).toBeTruthy()
  expect(screen.queryByText(/Thư vừa gửi tới/)).toBeNull() // hai câu này trái ngược nhau
}, 15_000)

it('đăng nhập sai thì báo lý do, đúng thì về trang đang xem và hiện tên', async () => {
  let reply = error(401, 'wrong_login', 'Email hoặc mật khẩu chưa đúng') as { status: number }
  const api = server({
    'POST /api/auth/login': () => (reply.status === 204 ? api.setSession(signedIn()) : reply),
    'POST /api/auth/logout': () => api.setSession(signedOut),
  })
  renderApp('/login?next=/overview')
  await userEvent.type(await screen.findByLabelText('Email', {}, timeout), 'an.le@mail.test')
  await userEvent.type(screen.getByLabelText('Mật khẩu'), 'sai mật khẩu{Enter}')
  expect((await screen.findByRole('alert')).textContent).toBe('Email hoặc mật khẩu chưa đúng')

  reply = { status: 204 }
  await userEvent.click(within(screen.getByRole('form')).getByRole('button', { name: 'Đăng nhập' }))
  await screen.findByRole('navigation', { name: 'Điều hướng chính' }, timeout)
  const menu = screen.getByRole('button', { name: /Lê Thu An/ })

  // Menu tài khoản: mở ra, Escape để đóng, rồi đăng xuất.
  await userEvent.click(menu)
  expect(screen.getByRole('link', { name: 'Tài khoản' }).getAttribute('href')).toBe('/account')
  await userEvent.keyboard('{Escape}')
  expect(screen.queryByRole('link', { name: 'Tài khoản' })).toBeNull()
  expect(document.activeElement).toBe(menu)
  await userEvent.click(menu)
  await userEvent.click(screen.getByRole('button', { name: 'Đăng xuất' }))
  const login = await screen.findByRole('link', { name: 'Đăng nhập' })
  expect(login.getAttribute('href')).toBe('/login?next=%2Foverview')
}, 25_000)

it.each([
  ['//web-khac.test', '/overview'],
  ['/\\web-khac.test', '/overview'],
  ['https://web-khac.test', '/overview'],
  ['/incidents/3?tab=1', '/incidents/3?tab=1'],
])('đăng nhập xong không bao giờ bị đưa sang trang khác: %s', async (next, expected) => {
  server({})
  renderApp(`/login?next=${encodeURIComponent(next)}`)
  const google = await screen.findByRole('link', { name: 'Tiếp tục với Google' }, timeout)
  expect(google.getAttribute('href')).toBe(`/api/auth/google/start?next=${encodeURIComponent(expected)}`)
}, 15_000)

it('chưa có khóa Google thì không hiện nút, chỉ nói vì sao', async () => {
  server({}, { body: { account: null, google: false, mail: true } })
  renderApp('/login?problem=google_cancelled')
  expect(await screen.findByText(/Đăng nhập bằng Google chưa bật/, {}, timeout)).toBeTruthy()
  expect(screen.queryByRole('link', { name: 'Tiếp tục với Google' })).toBeNull()
  expect(screen.getByRole('alert').textContent).toContain('Bạn đã dừng ở trang của Google')
}, 15_000)

it('quên mật khẩu: nhận mã, đặt mật khẩu mới, rồi mời đăng nhập lại', async () => {
  let reply = error(422, 'easy_password', 'Mật khẩu này quá dễ đoán') as { status: number }
  const api = server({
    'POST /api/auth/password/forgot': { body: SENT },
    'POST /api/auth/password/reset': () => reply,
  })
  renderApp('/login')
  await userEvent.type(await screen.findByLabelText('Email', {}, timeout), 'an.le@mail.test')
  await userEvent.click(screen.getByRole('link', { name: 'Quên mật khẩu?' }))
  await screen.findByRole('heading', { name: 'Gửi mã tới email của bạn' }, timeout)
  expect(screen.getByLabelText<HTMLInputElement>('Email').value).toBe('an.le@mail.test')
  await userEvent.click(screen.getByRole('button', { name: 'Gửi mã' }))

  const code = await screen.findByLabelText<HTMLInputElement>('Mã 6 số')
  await userEvent.type(code, '123456')
  await userEvent.type(screen.getByLabelText('Mật khẩu mới'), '12345678')
  await userEvent.click(screen.getByRole('button', { name: 'Đổi mật khẩu' }))
  expect(await screen.findByText('Mật khẩu này quá dễ đoán')).toBeTruthy()
  expect(code.value).toBe('123456') // mã vẫn đúng nên không bắt gõ lại

  reply = { status: 204 }
  await userEvent.clear(screen.getByLabelText('Mật khẩu mới'))
  await userEvent.type(screen.getByLabelText('Mật khẩu mới'), 'núi cao gió mát')
  await userEvent.click(screen.getByRole('button', { name: 'Đổi mật khẩu' }))
  expect(await screen.findByRole('heading', { name: 'Đã đổi mật khẩu' })).toBeTruthy()
  expect(api.sent('POST /api/auth/password/reset').at(-1)!.body).toEqual({
    ticket: 'phieu-1',
    code: '123456',
    password: 'núi cao gió mát',
  })
  expect(sessionStorage.length).toBe(0)
}, 25_000)

it('lần đầu vào bằng Google thì hỏi thêm một lần, và có thể để sau', async () => {
  const google = signedIn({ phone: null, workplace: null, job: null, has_password: false, has_google: true })
  const api = server(
    {
      'PATCH /api/auth/me': () => {
        api.setSession(signedIn())
        return { body: signedIn().body.account }
      },
    },
    google,
  )
  renderApp('/welcome?next=/overview')
  const name = await screen.findByLabelText<HTMLInputElement>('Họ và tên', {}, timeout)
  expect(name.value).toBe('Lê Thu An')
  expect(screen.getByRole('link', { name: 'Để sau' }).getAttribute('href')).toBe('/overview')
  await userEvent.clear(name)
  await fillPerson()
  await userEvent.click(screen.getByRole('button', { name: 'Lưu và tiếp tục' }))
  await waitFor(() => expect(document.title).toBe('Tổng quan | DataSteward'), timeout)
  expect(api.sent('PATCH /api/auth/me')[0].body).toMatchObject({ job: 'student', phone: '090 123 4567' })
}, 20_000)

const DEVICES = [
  {
    session_id: 1,
    device: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0 Safari/537.36',
    is_current: true,
    created_at: '2026-10-17T01:00:00Z',
    last_used_at: '2026-10-17T02:00:00Z',
  },
  {
    session_id: 2,
    device: 'Mozilla/5.0 (iPhone; CPU iPhone OS 19_0 like Mac OS X) Version/19.0 Mobile Safari/604.1',
    is_current: false,
    created_at: '2026-10-16T01:00:00Z',
    last_used_at: '2026-10-16T02:00:00Z',
  },
]

it('trang tài khoản: sửa thông tin, đổi mật khẩu, đăng xuất thiết bị khác', async () => {
  let devices = DEVICES
  let password = error(403, 'wrong_password', 'Mật khẩu hiện tại chưa đúng') as { status: number }
  const api = server(
    {
      'GET /api/auth/sessions': () => ({ body: devices }),
      'DELETE /api/auth/sessions/2': () => {
        devices = [DEVICES[0]]
        return { status: 204 }
      },
      'PATCH /api/auth/me': () => {
        api.setSession(signedIn({ workplace: 'Công ty Hoa Sen' }))
        return { body: signedIn().body.account }
      },
      'PUT /api/auth/me/password': () => password,
    },
    signedIn(),
  )
  renderApp('/account')
  const section = async (name: string) => within(await screen.findByRole('region', { name }, timeout))

  const profile = await section('Thông tin của bạn')
  expect(screen.getByText('an.le@mail.test, có tài khoản từ ngày 1/10/2026')).toBeTruthy()
  const save = profile.getByRole<HTMLButtonElement>('button', { name: 'Lưu thay đổi' })
  expect(save.disabled).toBe(true) // chưa sửa gì
  const workplace = profile.getByLabelText('Nơi làm việc hoặc trường học')
  await userEvent.clear(workplace)
  await userEvent.type(workplace, 'Công ty Hoa Sen')
  await userEvent.click(save)
  expect(await profile.findByText('Đã lưu')).toBeTruthy()
  expect(api.sent('PATCH /api/auth/me')[0].body).toMatchObject({ workplace: 'Công ty Hoa Sen', phone: '0901234567' })

  const secret = await section('Mật khẩu')
  await userEvent.type(secret.getByLabelText('Mật khẩu hiện tại'), 'nhớ nhầm rồi')
  await userEvent.type(secret.getByLabelText('Mật khẩu mới'), 'núi cao gió mát')
  await userEvent.click(secret.getByRole('button', { name: 'Đổi mật khẩu' }))
  expect(await secret.findByText('Mật khẩu hiện tại chưa đúng')).toBeTruthy()
  password = { status: 204 }
  await userEvent.click(secret.getByRole('button', { name: 'Đổi mật khẩu' }))
  expect(await secret.findByText('Đã đổi mật khẩu')).toBeTruthy()
  expect(secret.getByLabelText<HTMLInputElement>('Mật khẩu mới').value).toBe('')

  const list = await section('Thiết bị đang đăng nhập')
  expect(await list.findByText('Chrome trên Windows')).toBeTruthy()
  expect(list.getAllByRole('button')).toHaveLength(1) // không tự đăng xuất mình ở đây
  await userEvent.click(list.getByRole('button', { name: 'Đăng xuất Safari trên iPhone' }))
  await waitFor(() => expect(list.queryByText('Safari trên iPhone')).toBeNull())
}, 30_000)

it('bật thư báo sự cố: gạt là lưu ngay, lỗi thì công tắc tự về chỗ cũ', async () => {
  let reply = error(500, 'internal_error', 'Máy chủ gặp lỗi') as { status: number; body?: unknown }
  const api = server(
    { 'GET /api/auth/sessions': { body: DEVICES }, 'PUT /api/auth/me/alert-email': () => reply },
    signedIn(),
  )
  renderApp('/account')
  const section = within(await screen.findByRole('region', { name: 'Thư báo sự cố' }, timeout))
  const toggle = section.getByRole<HTMLInputElement>('switch', { name: 'Gửi thư tới an.le@mail.test khi có sự cố mới' })
  expect(toggle.checked).toBe(false)
  await userEvent.click(toggle)
  expect((await section.findByRole('alert')).textContent).toBe('Máy chủ gặp lỗi')
  expect(toggle.checked).toBe(false)

  reply = { status: 204 }
  api.setSession({ body: { ...signedIn({ alert_email: true }).body, mail: false } })
  await userEvent.click(toggle)
  await waitFor(() => expect(toggle.checked).toBe(true))
  expect(api.sent('PUT /api/auth/me/alert-email').at(-1)!.body).toEqual({ enabled: true })
  // Máy chủ chưa có hộp thư thì nói thẳng, đừng để người dùng ngồi chờ thư.
  expect(await section.findByText(/chưa được nối với hộp thư nào/)).toBeTruthy()
}, 20_000)

it('xóa tài khoản: nói rõ mất gì, bắt xác nhận, xong thì về trang đăng nhập', async () => {
  let reply = error(403, 'wrong_password', 'Mật khẩu chưa đúng') as { status: number }
  const api = server(
    {
      'GET /api/auth/sessions': { body: DEVICES },
      'POST /api/auth/me/delete': () => (reply.status === 204 ? api.setSession(signedOut) : reply),
    },
    signedIn(),
  )
  renderApp('/account')
  await userEvent.click(await screen.findByText('Tôi muốn xóa tài khoản', {}, timeout))
  const button = screen.getByRole<HTMLButtonElement>('button', { name: 'Xóa hẳn tài khoản' })
  expect(button.disabled).toBe(true)
  await userEvent.type(screen.getByLabelText('Gõ mật khẩu để xác nhận'), 'nhầm')
  await userEvent.click(button)
  expect((await screen.findByRole('alert')).textContent).toBe('Mật khẩu chưa đúng')
  reply = { status: 204 }
  await userEvent.click(button)
  expect(await screen.findByRole('heading', { level: 1, name: 'Đăng nhập' }, timeout)).toBeTruthy()
}, 20_000)

it('tài khoản chỉ dùng Google thì xóa bằng cách gõ lại email, và đặt được mật khẩu qua email', async () => {
  const api = server(
    {
      'GET /api/auth/sessions': { body: DEVICES },
      'POST /api/auth/password/forgot': { body: SENT },
      'POST /api/auth/password/reset': () => api.setSession(signedOut), // đổi mật khẩu thì mọi nơi bị đăng xuất
    },
    signedIn({ has_password: false, has_google: true }),
  )
  renderApp('/account')
  await userEvent.click(await screen.findByText('Tôi muốn xóa tài khoản', {}, timeout))
  expect(screen.getByLabelText('Gõ lại an.le@mail.test để xác nhận')).toBeTruthy()

  await userEvent.click(screen.getByRole('link', { name: 'Đặt mật khẩu' }))
  expect(await screen.findByRole('heading', { level: 1, name: 'Đặt mật khẩu' }, timeout)).toBeTruthy()
  expect(screen.getByLabelText<HTMLInputElement>('Email').value).toBe('an.le@mail.test')
  await userEvent.click(screen.getByRole('button', { name: 'Gửi mã' }))
  await userEvent.type(await screen.findByLabelText('Mã 6 số'), '123456')
  await userEvent.type(screen.getByLabelText('Mật khẩu mới'), 'núi cao gió mát')
  await userEvent.click(screen.getByRole('button', { name: 'Đổi mật khẩu' }))
  const done = await screen.findByRole('heading', { name: 'Đã đổi mật khẩu' })
  await userEvent.click(within(done.parentElement!).getByRole('link', { name: 'Đăng nhập' }))
  expect(await screen.findByLabelText('Mật khẩu', {}, timeout)).toBeTruthy()
}, 25_000)

it.each(['/login', '/signup', '/forgot', '/welcome', '/account'])(
  'bản demo online không có tài khoản, trang %s nói rõ điều đó',
  async (path) => {
    server({ 'GET /api/health': { body: { status: 'ok', replay_mode: true } } })
    renderApp(path)
    expect(await screen.findByRole('heading', { name: 'Bản này không có tài khoản' }, timeout)).toBeTruthy()
    expect(screen.queryByRole('form')).toBeNull()
    expect(screen.queryByRole('link', { name: 'Đăng nhập' })).toBeNull()
  },
  15_000,
)
