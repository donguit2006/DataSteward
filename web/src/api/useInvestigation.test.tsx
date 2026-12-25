import { act, cleanup, screen } from '@testing-library/react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import {
  incident,
  investigation,
  investigationSummary,
  mockApi,
  renderApp,
  step,
  stubBrowserApis,
} from '../test-utils'

class FakeEventSource extends EventTarget {
  static CLOSED = 2
  static instances: FakeEventSource[] = []
  readyState = 1
  onerror: (() => void) | null = null
  url: string
  constructor(url: string) {
    super()
    this.url = url
    FakeEventSource.instances.push(this)
  }
  close() {
    this.readyState = 2
  }
  emit(type: string, data: unknown = {}) {
    act(() => void this.dispatchEvent(new MessageEvent(type, { data: JSON.stringify(data) })))
  }
}

beforeEach(stubBrowserApis)
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
  FakeEventSource.instances = []
})

function openRunningIncident() {
  vi.stubGlobal('EventSource', FakeEventSource)
  let detail: object = { ...investigation, status: 'running', root_cause_type: null }
  mockApi({
    'GET /api/incidents/1': {
      body: { ...incident, status: 'investigating', investigations: [{ ...investigationSummary, status: 'running' }] },
    },
    'GET /api/investigations/7': () => ({ body: detail }),
  })
  renderApp('/incidents/1')
  return (next: object) => (detail = next)
}

it('thêm từng bước từ SSE, bỏ bước trùng, rồi hiện kết luận', async () => {
  const setDetail = openRunningIncident()
  expect(await screen.findByText('Agent đang suy nghĩ bước 2')).toBeTruthy()
  const [source] = FakeEventSource.instances
  expect(source.url).toBe('/api/investigations/7/events')

  source.emit('step', step) // server phát lại bước đã có
  const second = { ...step, step_no: 2, hypothesis: 'Kiểm tra lịch sử nạp' }
  source.emit('step', second)
  expect(await screen.findByText(/Kiểm tra lịch sử nạp/)).toBeTruthy()
  const numbers = screen.getAllByRole('link', { name: /Chạy SQL/ }).map((link) => link.querySelector('b')!.textContent)
  expect(numbers).toEqual(['1', '2']) // bước 1 không bị ghi hai lần

  setDetail({ ...investigation, steps: [step, second] })
  source.emit('done')
  expect(await screen.findByRole('heading', { name: 'Nạp trùng' })).toBeTruthy()
  expect(source.readyState).toBe(FakeEventSource.CLOSED)
  expect(FakeEventSource.instances).toHaveLength(1)
})

it('chuyển sang hỏi định kỳ khi mất hẳn SSE', async () => {
  const setDetail = openRunningIncident()
  await screen.findByText('Agent đang suy nghĩ bước 2')
  const [source] = FakeEventSource.instances
  setDetail(investigation)
  source.close()
  act(() => source.onerror!())
  expect(await screen.findByRole('heading', { name: 'Nạp trùng' }, { timeout: 4000 })).toBeTruthy()
})
