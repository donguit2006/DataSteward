import { cleanup, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeAll, beforeEach, expect, it, vi } from 'vitest'
import type { EvalRun } from '../api/client'
import { bestRuns, groupCases } from '../lib/evaluation'
import { mockApi, renderApp, step, stubBrowserApis } from '../test-utils'

beforeAll(() => import('./EvaluationPage'), 120_000)
beforeEach(stubBrowserApis)
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

const totals = {
  scenarios: 2,
  attempts: 2,
  type_correct: 1,
  table_correct: 1,
  both_correct: 1,
  avg_steps: 4,
  avg_tokens: 1200,
  avg_cache_read_tokens: 900,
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
const extra = { pairs: [], always_correct: 1, sometimes_correct: 0 }
const result = {
  scenario_id: 's01',
  attempt: 1,
  is_holdout: false,
  fault_type: 'duplicate_load',
  root_cause_table: 'raw.orders',
  story: 'File đơn hàng bị nạp hai lần.' as string | null,
  predicted_type: 'duplicate_load',
  predicted_table: 'raw.orders',
  type_correct: true,
  table_correct: true,
  steps: 4,
  tokens: 1200,
  duration_ms: 2500,
  confidence: null as string | null,
  trace: null,
}

const noReviews = { 'GET /api/reviews/totals': { body: [] } }
const timeout = { timeout: 10_000 }
/** Chữ của ca đang mở. */
const openCase = async () => (await screen.findByRole('article', {}, timeout)).textContent

it('so sánh theo loại lỗi, nói rõ phương pháp chưa chạy và cho xem lại ca sai', async () => {
  const wrong = {
    ...result,
    scenario_id: 's02',
    is_holdout: true,
    predicted_type: 'missing_data',
    type_correct: false,
    trace: { steps: [step], prediction: { reason: 'Tưởng là thiếu dữ liệu' } },
  }
  const single = { ...run, run_id: 2, method: 'llm_single' }
  const right = { ...result, scenario_id: 's02', story: wrong.story }
  mockApi({
    ...noReviews,
    'GET /api/eval/runs': { body: [run, single] },
    'GET /api/eval/runs/1': {
      body: { ...run, ...extra, by_fault_type: [{ ...totals, fault_type: 'duplicate_load' }], results: [result, wrong] },
    },
    'GET /api/eval/runs/2': { body: { ...single, ...extra, by_fault_type: [], results: [result, right] } },
  })
  renderApp('/evaluation')
  const row = await screen.findByRole('row', { name: /^Nạp trùng \d/ }, timeout)
  expect(within(row).getAllByRole('cell').map((cell) => cell.textContent)).toEqual(['1/2 (50%)', '2/2 (100%)'])
  expect(screen.getByRole('row', { name: /holdout/ }).textContent).toContain('0/1 (0%)')
  expect(screen.getByText(/Chưa có kết quả của: Luật if\/else, SQL viết sẵn/)).toBeTruthy()
  expect(screen.getByRole('row', { name: /đọc từ cache/ }).textContent).toContain('900')
  expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('Agent đúng 1 trên 2 ca của bộ chính')

  // Bảng từng ca ghi đúng sai bằng chữ cho trình đọc màn hình.
  const matrix = within(screen.getByRole('table', { name: /Mỗi cột là một ca/ }))
  expect(matrix.getByRole('row', { name: /^Agent/ }).textContent).toBe('Agentđúngsai')
  expect(matrix.getByRole('row', { name: /^LLM gọi một lần/ }).textContent).toBe('LLM gọi một lầnđúngđúng')

  // Mở sẵn ca đầu tiên mà agent sai: đoán gì, vì sao, đã làm những bước nào.
  const wrongCase = await openCase()
  expect(wrongCase).toContain('Ca s02')
  expect(wrongCase).toContain('Đáp án là Nạp trùng, bảng gốc raw.orders')
  expect(wrongCase).toContain('AgentSaiThiếu dữ liệu ở raw.orders')
  expect(wrongCase).toContain('LLM gọi một lầnĐúngNạp trùng ở raw.orders')
  expect(screen.getByText('Tưởng là thiếu dữ liệu')).toBeTruthy()
  expect(screen.getByText('File bị nạp hai lần')).toBeTruthy() // giả thuyết của bước 1

  // Chọn ca khác thì phần bên dưới đổi theo, ca đúng thì không có các bước.
  await userEvent.selectOptions(screen.getByLabelText('Chọn ca để xem'), 's01')
  expect(await openCase()).toContain('AgentĐúngNạp trùng ở raw.orders')
  expect(screen.queryByRole('region', { name: 'Agent đã làm gì' })).toBeNull()
}, 15_000)

it('báo cáo bộ khó riêng, kể cả ca không phải lỗi', async () => {
  const hard = { ...run, run_id: 2, suite: 'hard', method: 'rules' }
  const blamed = {
    ...result,
    scenario_id: 'h01',
    fault_type: 'not_an_error',
    root_cause_table: null,
    story: 'Cửa hàng xả kho, mọi món đều giảm giá rất sâu.',
    predicted_type: 'unit_error',
    type_correct: false,
    table_correct: false,
  }
  mockApi({
    ...noReviews,
    'GET /api/eval/runs': { body: [hard, run] },
    'GET /api/eval/runs/1': {
      body: { ...run, ...extra, by_fault_type: [{ ...totals, fault_type: 'duplicate_load' }], results: [result] },
    },
    'GET /api/eval/runs/2': {
      body: { ...hard, ...extra, by_fault_type: [{ ...totals, fault_type: 'not_an_error' }], results: [blamed] },
    },
  })
  renderApp('/evaluation')
  // Có bộ khó thì mở bộ khó trước. Hai bộ không trộn vào nhau.
  expect((await screen.findByRole('row', { name: /^Không phải lỗi \d/ }, timeout)).textContent).toContain('0/1 (0%)')
  expect(screen.queryByRole('row', { name: /^Nạp trùng/ })).toBeNull()
  expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('Chấm điểm bộ khó') // agent chưa chạy
  const blamedCase = await openCase()
  expect(blamedCase).toContain('Cửa hàng xả kho, mọi món đều giảm giá rất sâu.')
  expect(blamedCase).toMatch(/Đáp án là Không phải lỗi(?!, bảng gốc)/)
  expect(blamedCase).toContain('Luật if/elseSaiSai đơn vị ở raw.orders')

  await userEvent.click(screen.getByRole('link', { name: 'Bộ chính' }))
  expect(await screen.findByRole('row', { name: /^Nạp trùng \d/ })).toBeTruthy()
  expect(screen.queryByRole('row', { name: /^Không phải lỗi/ })).toBeNull()
}, 15_000)

it('bộ khó chưa chạy thì nói là chưa có kết quả', async () => {
  mockApi({
    ...noReviews,
    'GET /api/eval/runs': { body: [run] },
    'GET /api/eval/runs/1': { body: { ...run, ...extra, by_fault_type: [], results: [] } },
  })
  renderApp('/evaluation?suite=hard')
  expect(
    await screen.findByText(/Chưa có kết quả của: Agent, LLM gọi một lần, Luật if\/else, SQL viết sẵn/, {}, timeout),
  ).toBeTruthy()
  expect(screen.queryByText('Đang tải…')).toBeNull()
}, 15_000)

it('nói rõ khi các phương pháp không chạy cùng số ca', async () => {
  const rules = { ...run, run_id: 2, method: 'rules', scenarios: 5, attempts: 5 }
  mockApi({
    ...noReviews,
    'GET /api/eval/runs': { body: [run, rules] },
    'GET /api/eval/runs/1': { body: { ...run, ...extra, by_fault_type: [], results: [result] } },
    'GET /api/eval/runs/2': { body: { ...rules, ...extra, by_fault_type: [], results: [result] } },
  })
  renderApp('/evaluation')
  expect(await screen.findByText(/không chạy cùng số ca, nên chưa so sánh trực tiếp được/, {}, timeout)).toBeTruthy()
}, 15_000)

it('API bản cũ chưa kể được chuyện của ca thì trang vẫn xem được', async () => {
  const { story: _, ...old } = result
  mockApi({
    ...noReviews,
    'GET /api/eval/runs': { body: [run] },
    'GET /api/eval/runs/1': { body: { ...run, ...extra, by_fault_type: [], results: [old] } },
  })
  renderApp('/evaluation')
  expect(await openCase()).toMatch(/^Ca s01Đáp án là Nạp trùng/)
}, 15_000)

it('chấm theo cặp và cho thấy ca lúc đúng lúc sai khi chạy lặp', async () => {
  const pair = { family: 'amount_low', pairs: 3, only_normal_correct: 0, none_correct: 0 }
  const repeated = { ...run, suite: 'hard', scenarios: 4, attempts: 12, both_correct: 9 }
  const right = { ...result, scenario_id: 'h01' }
  const wrong = { ...right, attempt: 2, type_correct: false }
  mockApi({
    ...noReviews,
    'GET /api/eval/runs': { body: [repeated] },
    'GET /api/eval/runs/1': {
      body: {
        ...repeated,
        always_correct: 2,
        sometimes_correct: 1,
        by_fault_type: [{ ...totals, fault_type: 'unit_error', scenarios: 2, attempts: 6, both_correct: 6 }],
        pairs: [
          { ...pair, is_holdout: false, both_correct: 2, only_fault_correct: 1 },
          { ...pair, is_holdout: true, both_correct: 1, only_fault_correct: 2 },
        ],
        results: [right, wrong],
      },
    },
  })
  renderApp('/evaluation')
  const row = (name: RegExp) => screen.getByRole('row', { name, hidden: true }).textContent
  const pairs = within(await screen.findByRole('region', { name: /cùng một cảnh báo/ }, timeout))
  expect(pairs.getByRole('listitem').textContent).toContain('Đúng cả hai: 3 trên 6 cặp')
  expect(row(/^Tiền trung bình giảm/)).toContain('3/6 (50%)')
  expect(row(/^Đúng cả hai ca/)).toContain('3/6 (50%)')
  expect(row(/^Chỉ đúng ca lỗi thật/)).toContain('3/6 (50%)')
  expect(row(/^Riêng nhóm giữ lại .*3/)).toContain('1/3 (33%)')
  expect(row(/^Số lần chạy mỗi ca/)).toContain('3')
  expect(row(/^Ca lúc đúng lúc sai/)).toContain('1/4 (25%)')
  expect(row(/^Agent \d\/\d$/)).toBe('Agent1/2') // ô của ca h01: đúng 1 trong 2 lần
  expect(await openCase()).toContain('Agent, lần 1Đúng')
  expect(await openCase()).toContain('Agent, lần 2Sai')
}, 15_000)

it('cho thấy độ tin cậy agent tự khai có đáng tin không', async () => {
  const said = (attempt: number, confidence: string | null, right: boolean) => ({
    ...result,
    attempt,
    type_correct: right,
    confidence,
    trace: right ? null : { steps: [] }, // API chỉ gửi các bước của ca sai
  })
  const results = [said(1, 'high', true), said(2, 'high', true), said(3, 'high', false), said(4, 'low', false), said(5, null, false)]
  mockApi({
    ...noReviews,
    'GET /api/eval/runs': { body: [run] },
    'GET /api/eval/runs/1': { body: { ...run, ...extra, by_fault_type: [], results } },
  })
  renderApp('/evaluation')
  const section = within(await screen.findByRole('region', { name: 'Agent nói chắc thì có đáng tin không' }, timeout))
  expect(section.getAllByRole('listitem').map((item) => item.textContent)).toEqual([
    'Độ tin cậy caoĐúng 2 trên 3 lần',
    'Độ tin cậy thấpĐúng 0 trên 1 lần', // không lần nào nói "trung bình" thì không có dòng đó
  ])
}, 15_000)

it('đếm số lần người duyệt đồng ý, kể cả khi chưa chạy đánh giá', async () => {
  const row = { prompt_version: 'v1', rejected: 1 }
  mockApi({
    'GET /api/eval/runs': { body: [] },
    'GET /api/reviews/totals': {
      body: [
        { ...row, model: 'model-a', concluded: 6, confirmed: 3 },
        { ...row, model: 'model-b', concluded: 2, confirmed: 0, rejected: 0 },
      ],
    },
  })
  renderApp('/evaluation')
  const first = await screen.findByRole('row', { name: /^model-a/ })
  expect(first.textContent).toBe('model-av1623/4 (75%)')
  expect(screen.getByRole('row', { name: /^model-b/ }).textContent).toContain('chưa ai duyệt')
  // Chỉ người xem lệnh để chạy thì cũng phải nói lệnh đó xóa dữ liệu.
  const empty = screen.getByText(/^Chưa có lượt đánh giá nào/).parentElement!.textContent
  expect(empty).toContain('datasteward eval run')
  expect(empty).toContain('xóa dữ liệu trong raw và ops')
})

it('gộp ca theo đáp án: lỗi thật trước, ngày lạ sau cùng, loại chưa biết vẫn hiện', () => {
  const cases = (answers: Record<string, string>) =>
    Object.entries(answers).map(([scenario_id, fault_type]) => ({ ...result, scenario_id, fault_type }))
  const details = [
    { ...run, ...extra, by_fault_type: [], results: cases({ h03: 'not_an_error', h02: 'unit_error' }) },
    { ...run, ...extra, by_fault_type: [], results: cases({ h02: 'unit_error', h01: 'unit_error', h09: 'loai_moi' }) },
  ]
  expect(groupCases(details).map(({ answer, cases }) => [answer, cases.map((item) => item.scenario_id)])).toEqual([
    ['unit_error', ['h01', 'h02']],
    ['not_an_error', ['h03']],
    ['loai_moi', ['h09']],
  ])
})

it('chọn lượt nhiều kịch bản nhất, rồi nhiều lần lặp nhất, rồi mới nhất', () => {
  const runs = [
    { ...run, run_id: 5, scenarios: 5, attempts: 50 },
    { ...run, run_id: 4, scenarios: 30, attempts: 30 },
    { ...run, run_id: 3, scenarios: 30, attempts: 90 },
    { ...run, run_id: 2, scenarios: 30, attempts: 90 },
    { ...run, run_id: 1, method: 'rules' as const },
  ]
  expect(bestRuns(runs).map((item) => item.run_id)).toEqual([3, 1])
})
