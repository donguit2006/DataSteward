import { QueryClientProvider } from '@tanstack/react-query'
import { render } from '@testing-library/react'
import { MemoryRouter } from 'react-router'
import { vi } from 'vitest'
import type { RunDetail, RunStep } from './api/client'
import { createQueryClient } from './api/queryClient'
import App from './App'

type Reply = { status?: number; body?: unknown }
type Handler = Reply | (() => Reply)

/** jsdom không có các API này, trang thì cần: React Flow, Recharts, hoạt ảnh khi cuộn tới, cuộn tới một bước. */
export function stubBrowserApis() {
  class NoObserver {
    observe() {}
    unobserve() {}
    disconnect() {}
  }
  vi.stubGlobal('ResizeObserver', NoObserver)
  vi.stubGlobal('IntersectionObserver', NoObserver)
  vi.stubGlobal('matchMedia', () => ({ matches: false, addEventListener() {}, removeEventListener() {} }))
  Element.prototype.scrollIntoView = () => {}
}

const account = {
  email: 'an.le@mail.test',
  full_name: 'Lê Thu An',
  phone: '0901234567',
  workplace: 'Đại học Bách khoa',
  job: 'student',
  has_password: true,
  has_google: false,
  alert_email: false,
  created_at: '2026-10-01T01:00:00Z',
}

/** Câu trả lời của GET /api/auth/session khi đã đăng nhập, hoặc khi chưa. */
export const signedIn = (changes = {}) => ({ body: { account: { ...account, ...changes }, google: true, mail: true } })
export const signedOut = { body: { account: null, google: true, mail: true } }

/** API giả: khóa dạng "GET /api/incidents". Request không khai báo sẽ làm test lỗi rõ ràng. */
export function mockApi(overrides: Record<string, Handler>) {
  const handlers: Record<string, Handler> = {
    'GET /api/health': { body: { status: 'ok', replay_mode: false } },
    'GET /api/auth/session': signedOut,
    // Phần phụ của trang Tổng quan và trang sự cố, chỉ vài test cần có dữ liệu.
    'GET /api/runs': { body: { items: [], total: 0 } },
    'GET /api/files/2026-10-16': { body: [] },
    ...overrides,
  }
  const requests: { key: string; url: URL; body: unknown }[] = []
  vi.stubGlobal(
    'fetch',
    vi.fn(async (request: Request) => {
      const url = new URL(request.url)
      const key = `${request.method} ${url.pathname}`
      const text = await request.text()
      const isJson = request.headers.get('Content-Type') === 'application/json'
      requests.push({ key, url, body: isJson && text ? JSON.parse(text) : text || null })
      const handler = handlers[key]
      if (!handler) throw new Error(`Chưa giả lập ${key}`)
      const { status = 200, body } = typeof handler === 'function' ? handler() : handler
      const headers = { 'Content-Type': 'application/json' }
      return new Response(status === 204 ? null : JSON.stringify(body), { status, headers })
    }),
  )
  return requests
}

export function renderApp(path: string) {
  return render(
    <QueryClientProvider client={createQueryClient(0)}>
      <MemoryRouter initialEntries={[path]}>
        <App />
      </MemoryRouter>
    </QueryClientProvider>,
  )
}

export const incident = {
  incident_id: 1,
  business_date: '2026-10-16',
  title: '2 cảnh báo chất lượng ngày 16/10/2026',
  status: 'open',
  created_at: '2026-10-17T01:00:00Z',
  resolved_at: null,
  resolved_by: null,
  resolution_note: null,
  checks: [
    {
      check_id: 1,
      check_name: 'unique_order_id',
      table_name: 'staging.stg_orders',
      observed_value: 261,
      expected: '0 order_id bị trùng',
      details: {},
    },
  ],
  affected_tables: ['mart.agg_daily_revenue'],
  similar: [] as unknown[],
  investigations: [] as unknown[],
}

const noDetails = {
  fetched_files: 0,
  loaded_files: 0,
  unchanged_files: 0,
  failed_files: 0,
  rows: 0,
  replaced_loads: 0,
  models: 0,
  warnings: 0,
  passed: 0,
  failed: 0,
  open_incidents: [] as object[],
  resolved_incidents: [] as object[],
}

/** Một bước của lần chạy pipeline, chỉ cần khai báo phần khác bình thường. */
export const runStep = (
  name: RunStep['step'],
  details: Partial<typeof noDetails> = {},
  status: RunStep['status'] = 'done',
) =>
  ({
    step: name,
    status,
    started_at: '2026-10-29T01:00:00Z',
    finished_at: status === 'running' ? null : '2026-10-29T01:00:07Z',
    details: { ...noDetails, ...details },
    error: null,
  }) as RunStep

export const run: RunDetail = {
  run_id: 'r1',
  source: 'schedule',
  start_date: '2026-10-28',
  end_date: '2026-10-28',
  planned_steps: ['ingest', 'transform', 'check'],
  steps: [
    runStep('ingest', { fetched_files: 5, loaded_files: 5, rows: 1305 }),
    runStep('transform', { models: 14 }),
    runStep('check', { passed: 22 }),
  ],
  status: 'done',
  started_by: null,
  started_at: '2026-10-29T01:00:00Z',
  finished_at: '2026-10-29T01:00:14Z',
  loads: [],
}

export const step = {
  step_no: 1,
  hypothesis: 'File bị nạp hai lần',
  tool_name: 'run_sql',
  tool_args: { query: 'SELECT count(*) FROM raw.orders' },
  tool_result: { columns: ['count'], rows: [[522]], truncated: false },
  error: null,
  duration_ms: 12,
  created_at: '2026-10-17T01:00:01Z',
}

export const investigation = {
  investigation_id: 7,
  incident_id: 1,
  status: 'done',
  model: 'model-x',
  prompt_version: 'investigate_v1',
  root_cause_type: 'duplicate_load',
  root_cause_table: 'raw.orders',
  confidence: 'high',
  summary: 'File được nạp hai lần.',
  evidence: [{ step_no: 1, finding: '522 dòng' }],
  suggested_fix: 'Xóa lần nạp thứ hai.',
  input_tokens: 1000,
  output_tokens: 200,
  cache_read_tokens: 700,
  error: null,
  started_at: '2026-10-17T01:00:00Z',
  started_by: null,
  finished_at: '2026-10-17T01:00:05Z',
  steps: [step],
  review: null as unknown,
}

export const investigationSummary = {
  investigation_id: 7,
  status: 'done',
  model: 'model-x',
  root_cause_type: 'duplicate_load',
  root_cause_table: 'raw.orders',
  verdict: null,
  started_at: '2026-10-17T01:00:00Z',
}
