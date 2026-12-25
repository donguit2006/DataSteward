import type { EvalResult, EvalRun, EvalRunDetail, Method } from '../api/client'

/** Thứ tự luôn như nhau ở mọi hình và mọi bảng. */
export const METHODS: { key: Method; note: string }[] = [
  { key: 'agent', note: 'Tự chọn từng bước, đọc dữ liệu rồi mới kết luận' },
  { key: 'llm_single', note: 'LLM chỉ đọc cảnh báo rồi trả lời một lần' },
  { key: 'rules', note: 'Nhìn loại cảnh báo rồi đoán theo if/else' },
  { key: 'playbook', note: 'Người viết SQL đã biết trước các kiểu lỗi' },
]

/** Mỗi phương pháp lấy lượt có nhiều kịch bản nhất, rồi nhiều lần lặp nhất, rồi mới nhất. */
export function bestRuns(runs: EvalRun[]): EvalRun[] {
  return METHODS.flatMap(({ key }) =>
    runs
      .filter((run) => run.method === key)
      .toSorted((a, b) => b.scenarios - a.scenarios || b.attempts - a.attempts || b.run_id - a.run_id)
      .slice(0, 1),
  )
}

/** "7/9 (78%)". Kèm phần trăm vì các phương pháp có thể chạy số lần khác nhau. */
export const formatShare = (correct: number, total: number) =>
  total === 0 ? 'chưa chạy' : `${correct}/${total} (${Math.round((100 * correct) / total)}%)`

/** Đúng nghĩa là nêu đúng cả loại lỗi lẫn bảng gốc. */
export const isRight = (result: EvalResult) => result.type_correct && result.table_correct
export const countRight = (results: EvalResult[]) => results.filter(isRight).length

/** Lỗi thật xếp trước, ngày lạ mà dữ liệu vẫn đúng xếp sau cùng. */
const ANSWERS = [
  'duplicate_load',
  'missing_data',
  'schema_change',
  'unit_error',
  'orphan_key',
  'compound',
  'not_an_error',
]

export type Case = Pick<EvalResult, 'scenario_id' | 'fault_type' | 'root_cause_table' | 'story'>

/** Mọi ca có trong các lượt đang so sánh, gộp theo đáp án. */
export function groupCases(details: EvalRunDetail[]): { answer: string; cases: Case[] }[] {
  const byId = new Map<string, Case>(details.flatMap((run) => run.results).map((result) => [result.scenario_id, result]))
  const cases = [...byId.values()].toSorted((a, b) => a.scenario_id.localeCompare(b.scenario_id))
  const answers = new Set([...ANSWERS, ...cases.map((item) => item.fault_type)])
  return [...answers]
    .map((answer) => ({ answer, cases: cases.filter((item) => item.fault_type === answer) }))
    .filter((group) => group.cases.length > 0)
}
