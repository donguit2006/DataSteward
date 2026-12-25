import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render } from '@testing-library/react'
import { MemoryRouter } from 'react-router'
import { vi } from 'vitest'
import App from './App'

type Reply = { status?: number; body: unknown }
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

/** API giả: khóa dạng "GET /api/incidents". Request không khai báo sẽ làm test lỗi rõ ràng. */
export function mockApi(overrides: Record<string, Handler>) {
  const handlers: Record<string, Handler> = {
    'GET /api/health': { body: { status: 'ok', replay_mode: false } },
    ...overrides,
  }
  const requests: { key: string; url: URL; body: unknown }[] = []
  vi.stubGlobal(
    'fetch',
    vi.fn(async (request: Request) => {
      const url = new URL(request.url)
      const key = `${request.method} ${url.pathname}`
      const text = await request.text()
      requests.push({ key, url, body: text ? JSON.parse(text) : null })
      const handler = handlers[key]
      if (!handler) throw new Error(`Chưa giả lập ${key}`)
      const { status = 200, body } = typeof handler === 'function' ? handler() : handler
      return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })
    }),
  )
  return requests
}

export function renderApp(path: string) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  return render(
    <QueryClientProvider client={client}>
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
