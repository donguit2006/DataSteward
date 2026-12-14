import { cleanup, screen, within } from '@testing-library/react'
import { afterEach, beforeAll, beforeEach, expect, it, vi } from 'vitest'
import type { EvalRun } from '../api/client'
import { bestRuns } from '../lib/evaluation'
import { mockApi, renderApp, step, stubBrowserApis } from '../test-utils'

beforeAll(() => import('./EvaluationPage'), 120_000)
beforeEach(stubBrowserApis)
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

const totals = {
  scenarios: 2,
  type_correct: 1,
  table_correct: 1,
  both_correct: 1,
  avg_steps: 4,
  avg_tokens: 1200,
  avg_duration_ms: 2500,
}
const run: EvalRun = {
  ...totals,
  run_id: 1,
  method: 'agent',
  suite: 'main',
  model: 'model-x',
  prompt_version: 'investigate_v1',
  created_at: '2026-10-17T01:00:00Z',
}
const result = {
  scenario_id: 's01',
  is_holdout: false,
  fault_type: 'duplicate_load',
  root_cause_table: 'raw.orders',
  predicted_type: 'duplicate_load',
  predicted_table: 'raw.orders',
  type_correct: true,
  table_correct: true,
  steps: 4,
  tokens: 1200,
  duration_ms: 2500,
  trace: null,
}

it('so sánh theo loại lỗi, nói rõ phương pháp chưa chạy và cho xem lại ca sai', async () => {
  const wrong = {
    ...result,
    scenario_id: 's02',
    is_holdout: true,
    predicted_type: 'missing_data',
    type_correct: false,
    trace: { steps: [step], prediction: { summary: 'Tưởng là thiếu dữ liệu' } },
  }
  mockApi({
    'GET /api/eval/runs': { body: [run] },
    'GET /api/eval/runs/1': {
      body: { ...run, by_fault_type: [{ ...totals, fault_type: 'duplicate_load' }], results: [result, wrong] },
    },
  })
  renderApp('/evaluation')
  const row = await screen.findByRole('row', { name: /^Nạp trùng/ }, { timeout: 10_000 })
  expect(within(row).getByText('1/2')).toBeTruthy()
  expect(screen.getByRole('row', { name: /holdout/ }).textContent).toContain('0/1')
  expect(screen.getByText(/Chưa có kết quả của: LLM gọi một lần, Luật if\/else/)).toBeTruthy()
  expect(screen.getByText(/s02, Agent: đoán Thiếu dữ liệu/)).toBeTruthy()
  expect(screen.getByText('Tưởng là thiếu dữ liệu')).toBeTruthy()
  expect(screen.queryByText(/s01, Agent/)).toBeNull()
}, 15_000)

it('báo cáo bộ khó riêng, kể cả ca không phải lỗi', async () => {
  const hard = { ...run, run_id: 2, suite: 'hard', method: 'rules' }
  const blamed = {
    ...result,
    scenario_id: 'h01',
    fault_type: 'not_an_error',
    root_cause_table: null,
    predicted_type: 'unit_error',
    type_correct: false,
    table_correct: false,
  }
  mockApi({
    'GET /api/eval/runs': { body: [hard, run] },
    'GET /api/eval/runs/1': {
      body: { ...run, by_fault_type: [{ ...totals, fault_type: 'duplicate_load' }], results: [] },
    },
    'GET /api/eval/runs/2': {
      body: { ...hard, by_fault_type: [{ ...totals, fault_type: 'not_an_error' }], results: [blamed] },
    },
  })
  renderApp('/evaluation')
  const row = await screen.findByRole('row', { name: /^Không phải lỗi/ })
  const [main, hardTable] = screen.getAllByRole('table')
  expect(within(main).getByRole('row', { name: /^Nạp trùng/ })).toBeTruthy()
  expect(main.contains(row)).toBe(false)
  expect(hardTable.contains(row)).toBe(true)
  const summary = screen.getByText(/h01, Luật/)
  expect(summary.textContent).toMatch(/đoán Sai đơn vị ở raw.orders, đáp án là Không phải lỗi$/)
})

it('bộ khó chưa chạy thì nói là chưa có kết quả', async () => {
  mockApi({
    'GET /api/eval/runs': { body: [run] },
    'GET /api/eval/runs/1': { body: { ...run, by_fault_type: [], results: [] } },
  })
  renderApp('/evaluation')
  expect(
    await screen.findByText(/Chưa có kết quả của: Agent, LLM gọi một lần, Luật if\/else/),
  ).toBeTruthy()
})

it('chọn lượt nhiều kịch bản nhất, rồi mới đến lượt mới nhất', () => {
  const runs = [
    { ...run, run_id: 4, scenarios: 5 },
    { ...run, run_id: 3, scenarios: 30 },
    { ...run, run_id: 2, scenarios: 30 },
    { ...run, run_id: 1, method: 'rules' as const },
  ]
  expect(bestRuns(runs).map((item) => item.run_id)).toEqual([3, 1])
})
