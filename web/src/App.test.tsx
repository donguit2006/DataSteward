import { cleanup, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { LAYERS } from './about/layers'
import { incident, mockApi, renderApp, stubBrowserApis } from './test-utils'

beforeEach(stubBrowserApis)
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

const timeout = { timeout: 10_000 }

it('đường dẫn sai thì nói rõ và chỉ lối ra', async () => {
  mockApi({})
  renderApp('/khong-co-trang-nay')
  expect(await screen.findByRole('heading', { level: 1, name: 'Không có trang này' }, timeout)).toBeTruthy()
  expect(screen.getByRole('link', { name: 'Mở trang Tổng quan' }).getAttribute('href')).toBe('/overview')
  expect(screen.getByRole('link', { name: 'Về trang đầu' }).getAttribute('href')).toBe('/')
}, 15_000)

it('chuyển trang thì đổi tên trên thẻ trình duyệt và về đầu trang', async () => {
  mockApi({ 'GET /api/incidents': { body: { items: [incident], total: 1 } }, 'GET /api/incidents/1': { body: incident } })
  renderApp('/incidents')
  const link = await screen.findByRole('link', { name: incident.title }, timeout)
  expect(document.title).toBe('Sự cố | DataSteward')
  document.documentElement.scrollTop = 500
  await userEvent.click(link)
  expect(await screen.findByRole('heading', { level: 1, name: incident.title }, timeout)).toBeTruthy()
  expect(document.documentElement.scrollTop).toBe(0)
  const nav = within(screen.getByRole('navigation', { name: 'Điều hướng chính' }))
  expect(nav.getByRole('link', { name: 'Sự cố' }).getAttribute('aria-current')).toBe('page')
}, 15_000)

it('trang giới thiệu kể đủ bảy tầng, đường dẫn tới code đều có thật', async () => {
  mockApi({})
  renderApp('/about')
  expect(await screen.findByRole('heading', { level: 1, name: 'Bên trong DataSteward' }, timeout)).toBeTruthy()
  for (const { title } of LAYERS) expect(screen.getByRole('heading', { name: title })).toBeTruthy()

  const files = Object.keys(
    import.meta.glob(['../../README.md', '../../docs/*.md', '../../src/datasteward/**/*.py', '../../dbt/models/**/*.sql']),
  )
  const linked = screen
    .getAllByRole<HTMLAnchorElement>('link')
    .map((link) => /\/(?:blob|tree)\/main\/(.+)$/.exec(link.href)?.[1])
    .filter((path) => path !== undefined)
  expect(linked.length).toBeGreaterThanOrEqual(LAYERS.length)
  for (const path of linked) expect(files.some((file) => file.startsWith(`../../${path}`)), path).toBe(true)
}, 15_000)

it('trang đầu vẫn đọc được trọn vẹn khi trình duyệt không có WebGL', async () => {
  mockApi({})
  renderApp('/')
  // jsdom không vẽ được 3D, giống một máy không có WebGL.
  expect(await screen.findByRole('heading', { level: 1 }, timeout)).toBeTruthy()
  expect(document.title).toMatch(/^DataSteward: /)
  await vi.waitFor(() => expect(document.querySelector('.story-flat')).toBeTruthy(), 10_000)
  // Dải tháng thay cho cảnh 3D, và hiện thêm một lần ở cuối trang: lần nào cũng dẫn tới đúng sự cố.
  const incidents = { '16/10': 1, '21/10': 2, '26/10': 3, '30/10': 4 }
  for (const [day, id] of Object.entries(incidents)) {
    const links = screen.getAllByRole('link', { name: new RegExp(`^${day}`) })
    expect(links.map((link) => link.getAttribute('href'))).toEqual([`/incidents/${id}`, `/incidents/${id}`])
  }
  // Cảnh "doanh thu về đúng" phải là con số đã bỏ đơn trùng.
  expect(document.querySelector('.story-sum')?.textContent).toBe('595.199.000 đ')
}, 25_000)
