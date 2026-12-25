import { cleanup, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { mockApi, renderApp, stubBrowserApis } from '../test-utils'
import { filledBlocks, FLOOR } from './rules'

beforeEach(stubBrowserApis)
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

const input = (label: string) => screen.getByLabelText<HTMLInputElement>(label)

it('chỉ báo sai sau khi rời ô, bấm gửi thì đưa tới ô sai đầu tiên', async () => {
  mockApi({})
  renderApp('/signup')
  expect(await screen.findByRole('heading', { level: 1, name: 'Tạo tài khoản' })).toBeTruthy()

  await userEvent.type(input('Email'), 'an@')
  expect(screen.queryByText(/Chưa đúng/)).toBeNull()
  await userEvent.tab()
  expect(screen.getByText('Chưa đúng: cần có dạng ten@mail.com.')).toBeTruthy()
  expect(input('Email').getAttribute('aria-invalid')).toBe('true')

  await userEvent.click(screen.getByRole('button', { name: 'Tạo tài khoản' }))
  expect(document.activeElement).toBe(input('Tên'))
  expect(screen.getAllByText(/Chưa đúng/)).toHaveLength(3)
})

it('nói rõ chưa có tài khoản thật, không gửi và không giữ lại gì', async () => {
  const requests = mockApi({})
  renderApp('/signup')
  await userEvent.type(await screen.findByLabelText('Tên'), 'An')
  await userEvent.type(input('Email'), 'an@example.com')
  await userEvent.type(input('Mật khẩu'), 'mat-khau-thu')
  await userEvent.click(screen.getByRole('button', { name: 'Tạo tài khoản' }))

  const answer = screen.getByRole('heading', { name: 'Đúng hết, nhưng chưa có tài khoản thật' })
  expect(document.activeElement).toBe(answer)
  expect(requests).toEqual([])
  expect(localStorage).toHaveLength(0)
  expect(sessionStorage).toHaveLength(0)

  await userEvent.click(screen.getByRole('button', { name: 'Điền lại' }))
  expect([input('Tên'), input('Email'), input('Mật khẩu')].map((field) => field.value)).toEqual(['', '', ''])
})

it('xem được mật khẩu đang gõ, và đi từ đăng nhập sang đăng ký', async () => {
  mockApi({})
  renderApp('/login')
  const password = await screen.findByLabelText<HTMLInputElement>('Mật khẩu')
  expect(screen.queryByLabelText('Tên')).toBeNull()
  expect([password.type, password.autocomplete]).toEqual(['password', 'current-password'])
  await userEvent.click(screen.getByRole('button', { name: 'Hiện mật khẩu' }))
  expect(password.type).toBe('text')

  await userEvent.click(screen.getAllByRole('link', { name: 'Tạo tài khoản' }).at(-1)!)
  expect(screen.getByRole('heading', { level: 1, name: 'Tạo tài khoản' })).toBeTruthy()
  expect(input('Mật khẩu').autocomplete).toBe('new-password')
})

it('tầng chỉ đủ khối khi ô đúng luật', () => {
  expect(filledBlocks('password', '')).toBe(0)
  expect(filledBlocks('password', '1234567')).toBe(7)
  expect(filledBlocks('password', '12345678')).toBe(FLOOR)
  expect(filledBlocks('email', 'mot-chuoi-rat-dai-nhung-sai')).toBe(FLOOR - 1)
  expect(filledBlocks('name', '   ')).toBe(3)
})
