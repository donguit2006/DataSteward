import { render, screen } from '@testing-library/react'
import { expect, it, vi } from 'vitest'
import App from './App'

it('hiện trạng thái API', async () => {
  vi.stubGlobal('fetch', vi.fn(async () => new Response('{"status":"ok"}')))
  render(<App />)
  expect(await screen.findByText('API: ok')).toBeTruthy()
})
